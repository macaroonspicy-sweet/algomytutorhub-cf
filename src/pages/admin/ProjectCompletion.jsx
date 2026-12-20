import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  FolderKanban,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

const MONTHS = [
  { value: '1', label: 'January' },
  { value: '2', label: 'February' },
  { value: '3', label: 'March' },
  { value: '4', label: 'April' },
  { value: '5', label: 'May' },
  { value: '6', label: 'June' },
  { value: '7', label: 'July' },
  { value: '8', label: 'August' },
  { value: '9', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

const WEEKS = [
  { value: '1', label: 'Week 1' },
  { value: '2', label: 'Week 2' },
  { value: '3', label: 'Week 3' },
  { value: '4', label: 'Week 4' },
  { value: '5', label: 'Week 5' },
];

// Sort token kata agar kebal terhadap nama depan-belakang yang terbalik
const normalizeTokens = (name) =>
  (name || '')
    .toLowerCase()
    .replace(/\b(binti|bin|md|mohd|muhammad)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join('');

const makeSlugTutorId = (name) =>
  (name || 'tutor')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);

const calcPct = (completed, total) => {
  const c = Number(completed) || 0;
  const t = Number(total) || 0;
  if (t <= 0) return 0;
  return Number(((c / t) * 100).toFixed(1));
};

const getRateBadgeClass = (pct) => {
  const val = Number(pct) || 0;
  if (val >= 80) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (val >= 50) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
};

export default function ProjectCompletion() {
  const now = useMemo(() => new Date(), []);
  const [selectedMonth, setSelectedMonth] = useState(String(now.getMonth() + 1));
  const [selectedYear, setSelectedYear] = useState(String(now.getFullYear()));
  const [selectedWeek, setSelectedWeek] = useState('1');
  const [search, setSearch] = useState('');

  const [records, setRecords] = useState([]);
  const [tutorsMaster, setTutorsMaster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Modal Tambah / Edit Manual
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [formData, setFormData] = useState({
    tutor_id: '',
    tutor_name: '',
    total_projects: '',
    completed_projects: '',
    notes: '',
  });

  // Modal Paste Bulk (dari Excel / Google Sheets)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const loadData = async (
    yearStr = selectedYear,
    monthStr = selectedMonth,
    weekStr = selectedWeek
  ) => {
    setLoading(true);
    try {
      const { data: recData, error: recErr } = await supabase
        .from('TutorProjectCompletion')
        .select('*')
        .eq('period_year', Number(yearStr))
        .eq('period_month', Number(monthStr))
        .eq('period_week', Number(weekStr))
        .order('tutor_name', { ascending: true });

      if (recErr) throw recErr;
      setRecords(recData || []);

      // Ambil daftar master tutor dari tabel CustomUser
      const { data: tData, error: tErr } = await supabase
        .from('CustomUser')
        .select('id, full_name, username, role, is_active')
        .in('role', ['Tutor', 'Team Leader'])
        .limit(500);

      if (tErr) {
        toast.error('Failed to load master Tutor list', {
          description: tErr.message,
        });
      } else if (Array.isArray(tData)) {
        setTutorsMaster(tData.filter((u) => u.is_active !== false));
      }
    } catch (err) {
      toast.error('Failed to load Project Completion data', {
        description: err.message,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedYear, selectedMonth, selectedWeek);
  }, [selectedYear, selectedMonth, selectedWeek]);

  // Peta master Tutor berdasarkan ID
  const tutorById = useMemo(() => {
    const map = new Map();
    tutorsMaster.forEach((t) => {
      map.set(String(t.id), t);
    });
    return map;
  }, [tutorsMaster]);

  // Ambil nama asli dari tabel CustomUser berdasarkan tutor_id
  const getDisplayTutorName = (row) => {
    const master = tutorById.get(String(row.tutor_id));
    if (master) {
      return master.full_name || master.username || row.tutor_name;
    }
    return row.tutor_name;
  };

  // Kembalikan tutor_id & tutor_name asli dari tabel CustomUser jika cocok
  const resolveTutor = (rawName, explicitId = '') => {
    const normInput = normalizeTokens(rawName);
    const matched = tutorsMaster.find((t) => {
      const candidate = t.full_name || t.username || '';
      const normCand = normalizeTokens(candidate);
      return (
        normCand &&
        normInput &&
        (normCand === normInput ||
          normCand.includes(normInput) ||
          normInput.includes(normCand))
      );
    });

    if (matched) {
      return {
        tutor_id:
          explicitId && explicitId.trim()
            ? explicitId.trim()
            : String(matched.id),
        tutor_name: matched.full_name || matched.username || rawName,
      };
    }

    return {
      tutor_id:
        explicitId && explicitId.trim()
          ? explicitId.trim()
          : makeSlugTutorId(rawName),
      tutor_name: rawName,
    };
  };

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => {
      const displayName = getDisplayTutorName(r);
      return (
        String(displayName || '').toLowerCase().includes(q) ||
        String(r.tutor_id || '').toLowerCase().includes(q) ||
        String(r.notes || '').toLowerCase().includes(q)
      );
    });
  }, [records, search, tutorById]);

  const summary = useMemo(() => {
    const totalTutors = filteredRecords.length;
    const totalAssigned = filteredRecords.reduce(
      (s, r) => s + (Number(r.total_projects) || 0),
      0
    );
    const totalCompleted = filteredRecords.reduce(
      (s, r) => s + (Number(r.completed_projects) || 0),
      0
    );
    const overallPct = calcPct(totalCompleted, totalAssigned);
    const avgTutorPct =
      totalTutors > 0
        ? Number(
            (
              filteredRecords.reduce(
                (s, r) => s + (Number(r.completion_pct) || 0),
                0
              ) / totalTutors
            ).toFixed(1)
          )
        : 0;
    return { totalTutors, totalAssigned, totalCompleted, overallPct, avgTutorPct };
  }, [filteredRecords]);

  const openAddModal = () => {
    setEditingRow(null);
    setFormData({
      tutor_id: '',
      tutor_name: '',
      total_projects: '',
      completed_projects: '',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (row) => {
    setEditingRow(row);
    setFormData({
      tutor_id: row.tutor_id || '',
      tutor_name: getDisplayTutorName(row) || '',
      total_projects: String(row.total_projects ?? ''),
      completed_projects: String(row.completed_projects ?? ''),
      notes: row.notes || '',
    });
    setFormOpen(true);
  };

  const handleSaveManual = async (e) => {
    e.preventDefault();
    const cleanName = formData.tutor_name.trim();
    if (!cleanName) {
      toast.warning('Tutor name is required');
      return;
    }

    const total = Number(formData.total_projects) || 0;
    const completed = Number(formData.completed_projects) || 0;
    const pct = calcPct(completed, total);
    const resolved = resolveTutor(cleanName, formData.tutor_id);

    const payload = {
      tutor_id: resolved.tutor_id,
      tutor_name: resolved.tutor_name,
      period_year: Number(selectedYear),
      period_month: Number(selectedMonth),
      period_week: Number(selectedWeek),
      total_projects: total,
      completed_projects: completed,
      completion_pct: pct,
      notes: formData.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      if (editingRow?.id) {
        const { error } = await supabase
          .from('TutorProjectCompletion')
          .update(payload)
          .eq('id', editingRow.id);
        if (error) throw error;
        toast.success(`Updated ${resolved.tutor_name} (${pct}%)`);
      } else {
        const existing = records.find(
          (r) =>
            String(r.tutor_id) === String(resolved.tutor_id) ||
            normalizeTokens(r.tutor_name) === normalizeTokens(resolved.tutor_name)
        );
        if (existing?.id) {
          const { error } = await supabase
            .from('TutorProjectCompletion')
            .update(payload)
            .eq('id', existing.id);
          if (error) throw error;
          toast.success(`Updated ${resolved.tutor_name} (${pct}%)`);
        } else {
          const { error } = await supabase
            .from('TutorProjectCompletion')
            .insert([payload]);
          if (error) throw error;
          toast.success(`Saved ${resolved.tutor_name} (${pct}%)`);
        }
      }

      setFormOpen(false);
      await loadData(selectedYear, selectedMonth, selectedWeek);
    } catch (err) {
      toast.error('Failed to save record', { description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    const displayName = getDisplayTutorName(row);
    if (
      !window.confirm(`Delete project completion record for ${displayName}?`)
    ) {
      return;
    }
    try {
      const { error } = await supabase
        .from('TutorProjectCompletion')
        .delete()
        .eq('id', row.id);
      if (error) throw error;
      toast.success(`Deleted ${displayName}`);
      setRecords((prev) => prev.filter((item) => item.id !== row.id));
    } catch (err) {
      toast.error('Failed to delete record', { description: err.message });
    }
  };

  // Parse teks paste format: Nama Tutor <tab/spasi banyak> Assigned <tab> Completed <tab> Rate%
  const parseBulkLines = (text) => {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    for (const line of lines) {
      if (
        /^teacher\s*name/i.test(line) ||
        /^tutor\s*name/i.test(line) ||
        /^project\s*completeness/i.test(line)
      ) {
        continue;
      }

      const cols = line.includes('\t')
        ? line.split('\t').map((c) => c.trim()).filter(Boolean)
        : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);

      if (cols.length < 3) continue;

      const rawTutorName = cols[0].replace(/^\+?\s*/, '').trim();
      const total = Number(cols[1].replace(/[^\d.]/g, '')) || 0;
      const completed = Number(cols[2].replace(/[^\d.]/g, '')) || 0;
      const pct = calcPct(completed, total);

      if (!rawTutorName) continue;
      const resolved = resolveTutor(rawTutorName);

      parsed.push({
        tutor_id: resolved.tutor_id,
        tutor_name: resolved.tutor_name,
        period_year: Number(selectedYear),
        period_month: Number(selectedMonth),
        period_week: Number(selectedWeek),
        total_projects: total,
        completed_projects: completed,
        completion_pct: pct,
        notes: null,
        updated_at: new Date().toISOString(),
      });
    }
    return parsed;
  };

  const handleBulkSave = async () => {
    const rows = parseBulkLines(bulkText);
    if (rows.length === 0) {
      toast.warning('No valid rows detected', {
        description: 'Use format: Tutor Name [Tab] Assigned [Tab] Completed',
      });
      return;
    }

    const unmatched = rows.filter((r) => !tutorById.has(String(r.tutor_id)));
    if (unmatched.length > 0) {
      toast.warning(
        `${unmatched.length} name(s) did not match master Tutor DB`,
        {
          description: unmatched.map((u) => u.tutor_name).join(', '),
        }
      );
    }

    setSaving(true);
    try {
      const existingById = new Map();
      const existingByTokens = new Map();
      records.forEach((r) => {
        if (r.tutor_id) existingById.set(String(r.tutor_id), r);
        existingByTokens.set(normalizeTokens(r.tutor_name), r);
      });

      for (const row of rows) {
        const existing =
          existingById.get(String(row.tutor_id)) ||
          existingByTokens.get(normalizeTokens(row.tutor_name));

        if (existing?.id) {
          const { error } = await supabase
            .from('TutorProjectCompletion')
            .update(row)
            .eq('id', existing.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('TutorProjectCompletion')
            .insert([row]);
          if (error) throw error;
        }
      }

      toast.success(
        `Imported ${rows.length} tutor project completion records (Week ${selectedWeek})`
      );
      setBulkOpen(false);
      setBulkText('');
      await loadData(selectedYear, selectedMonth, selectedWeek);
    } catch (err) {
      toast.error('Bulk import failed', { description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const exportRows = filteredRecords.map((r) => ({
        'Tutor ID': r.tutor_id,
        'Teacher Name': getDisplayTutorName(r),
        Year: r.period_year,
        Month: r.period_month,
        Week: `Week ${r.period_week || selectedWeek}`,
        'Projects Assigned': r.total_projects ?? 0,
        'Projects Completed': r.completed_projects ?? 0,
        'Completeness Rate (%)': r.completion_pct ?? 0,
        Notes: r.notes || '',
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(exportRows),
        'Project Completion'
      );
      XLSX.writeFile(
        wb,
        `Tutor_Project_Completion_${selectedMonth}_${selectedYear}_W${selectedWeek}.xlsx`
      );
      toast.success('Excel file downloaded');
    } catch (err) {
      toast.error('Export failed', { description: err.message });
    }
  };

  const previewPct = calcPct(
    formData.completed_projects,
    formData.total_projects
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-2.5">
            <FolderKanban className="w-7 h-7 text-primary" />
            Project Completion
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Weekly student project completion rate per tutor (contributes 25% to Discipline KPI).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleExportExcel} className="gap-2">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </Button>
          <Button
            variant="outline"
            onClick={() => setBulkOpen(true)}
            className="gap-2"
          >
            <ClipboardPaste className="w-4 h-4" /> Paste / Bulk Import
          </Button>
          <Button onClick={openAddModal} className="gap-2">
            <Plus className="w-4 h-4" /> Add Tutor
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-3">
        <Select value={selectedMonth} onValueChange={setSelectedMonth}>
          <SelectTrigger>
            <SelectValue placeholder="Month" />
          </SelectTrigger>
          <SelectContent>
            {MONTHS.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={selectedYear} onValueChange={setSelectedYear}>
          <SelectTrigger>
            <SelectValue placeholder="Year" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2026">2026</SelectItem>
            <SelectItem value="2025">2025</SelectItem>
          </SelectContent>
        </Select>

        <Select value={selectedWeek} onValueChange={setSelectedWeek}>
          <SelectTrigger>
            <SelectValue placeholder="Week" />
          </SelectTrigger>
          <SelectContent>
            {WEEKS.map((w) => (
              <SelectItem key={w.value} value={w.value}>
                {w.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative sm:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tutor name or ID..."
            className="pl-9"
          />
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-600 flex items-center justify-center flex-shrink-0">
            <Users className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalTutors}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Tutors Recorded
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-600 flex items-center justify-center flex-shrink-0">
            <FolderKanban className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalAssigned}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Projects Assigned
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 flex items-center justify-center flex-shrink-0">
            <CheckCircle2 className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalCompleted}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Projects Completed
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-violet-600 flex items-center justify-center flex-shrink-0">
            <span className="text-white font-bold text-sm">%</span>
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.overallPct}%
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Overall Rate (Avg Tutor: {summary.avgTutorPct}%)
            </div>
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-card border border-border rounded-2xl p-5 overflow-x-auto">
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-7 h-7 animate-spin text-primary" />
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="text-center py-12 text-sm text-muted-foreground">
            No project completion records for Week {selectedWeek} yet. Click{' '}
            <strong>Add Tutor</strong> or <strong>Paste / Bulk Import</strong>.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr className="text-left">
                <th className="py-3 font-semibold">Teacher Name</th>
                <th className="py-3 font-semibold text-center">
                  Projects Assigned
                </th>
                <th className="py-3 font-semibold text-center">
                  Projects Completed
                </th>
                <th className="py-3 font-semibold text-center">
                  Completeness Rate
                </th>
                <th className="py-3 font-semibold">Notes</th>
                <th className="py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRecords.map((row) => (
                <tr key={row.id} className="hover:bg-secondary/30">
                  <td className="py-3">
                    <div className="font-semibold text-foreground">
                      {getDisplayTutorName(row)}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      ID: {row.tutor_id}
                    </div>
                  </td>
                  <td className="py-3 text-center font-medium text-foreground">
                    {row.total_projects ?? 0}
                  </td>
                  <td className="py-3 text-center font-medium text-foreground">
                    {row.completed_projects ?? 0}
                  </td>
                  <td className="py-3 text-center">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getRateBadgeClass(
                        row.completion_pct
                      )}`}
                    >
                      {Number(row.completion_pct ?? 0).toFixed(1)}%
                    </span>
                  </td>
                  <td className="py-3 text-muted-foreground max-w-xs truncate">
                    {row.notes || '-'}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => openEditModal(row)}
                        className="h-8 w-8"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDelete(row)}
                        className="h-8 w-8 text-rose-600 hover:text-rose-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal Add / Edit Manual */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingRow ? 'Edit Project Completion' : 'Add Project Completion'} (Week {selectedWeek})
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveManual} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Teacher Name *
              </label>
              <Input
                value={formData.tutor_name}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, tutor_name: e.target.value }))
                }
                placeholder="e.g. Ashley Michelle"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Tutor ID (optional — auto-matched if empty)
              </label>
              <Input
                value={formData.tutor_id}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, tutor_id: e.target.value }))
                }
                placeholder="Auto-generated from master tutor"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Projects Assigned
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.total_projects}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      total_projects: e.target.value,
                    }))
                  }
                  placeholder="0"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Projects Completed
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.completed_projects}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      completed_projects: e.target.value,
                    }))
                  }
                  placeholder="0"
                  required
                />
              </div>
            </div>

            <div className="rounded-xl bg-secondary/50 border border-border p-3 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">
                Auto-calculated Completeness Rate
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full font-bold border ${getRateBadgeClass(
                  previewPct
                )}`}
              >
                {previewPct.toFixed(1)}%
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Notes (optional)
              </label>
              <Input
                value={formData.notes}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, notes: e.target.value }))
                }
                placeholder="Additional remarks..."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="gap-2">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Bulk Paste */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardPaste className="w-5 h-5 text-primary" />
              Paste / Bulk Import Project Completion
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 pt-1">
            <p className="text-xs text-muted-foreground">
              Paste rows copied from Excel / Google Sheets for{' '}
              <strong>
                {MONTHS.find((m) => m.value === selectedMonth)?.label}{' '}
                {selectedYear} — Week {selectedWeek}
              </strong>
              . Format per line:{' '}
              <code>Teacher Name [Tab] Assigned [Tab] Completed</code>
            </p>

            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={8}
              placeholder={`Ashley Michelle\t10\t7\nDaffa Nopriliano\t1\t1\nHarris Salsabila Tasya\t8\t4`}
              className="w-full rounded-xl border border-border bg-background p-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
            />

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Detected valid rows:{' '}
                <strong className="text-foreground">
                  {parseBulkLines(bulkText).length}
                </strong>
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBulkOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={saving}
                  onClick={handleBulkSave}
                  className="gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Import Now
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}