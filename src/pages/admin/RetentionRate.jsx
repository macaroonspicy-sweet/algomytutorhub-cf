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
  CalendarRange,
  ClipboardPaste,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  UserCheck,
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

const calcPct = (retained, total) => {
  const r = Number(retained) || 0;
  const t = Number(total) || 0;
  if (t <= 0) return 0;
  return Number(((r / t) * 100).toFixed(1));
};

const getRateBadgeClass = (pct) => {
  const val = Number(pct) || 0;
  if (val >= 85) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (val >= 70) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
};

const formatDateShort = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const getPeriodLabel = (row) => {
  if (row.period_start && row.period_end) {
    return `${formatDateShort(row.period_start)} – ${formatDateShort(row.period_end)}`;
  }
  const mLabel = MONTHS.find((m) => Number(m.value) === Number(row.period_month))?.label || '';
  return `${mLabel} ${row.period_year || ''}`.trim();
};

export default function RetentionRate() {
  const now = useMemo(() => new Date(), []);
  const defaultEnd = useMemo(() => now.toISOString().slice(0, 10), [now]);
  const defaultStart = useMemo(() => {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  }, [now]);

  const [selectedMonth, setSelectedMonth] = useState(String(now.getMonth() + 1));
  const [selectedYear, setSelectedYear] = useState(String(now.getFullYear()));
  const [periodStart, setPeriodStart] = useState(defaultStart);
  const [periodEnd, setPeriodEnd] = useState(defaultEnd);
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
    total_students: '',
    prolong_students: '',
    upgrade_students: '',
    retained_students: '',
    period_start: defaultStart,
    period_end: defaultEnd,
    notes: '',
  });

  // Modal Paste Bulk
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkStart, setBulkStart] = useState(defaultStart);
  const [bulkEnd, setBulkEnd] = useState(defaultEnd);

  const loadData = async (yearStr = selectedYear, monthStr = selectedMonth) => {
    setLoading(true);
    try {
      const { data: recData, error: recErr } = await supabase
        .from('TutorRetentionRate')
        .select('*')
        .eq('period_year', Number(yearStr))
        .eq('period_month', Number(monthStr))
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
      toast.error('Failed to load Retention Rate data', {
        description: err.message,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth]);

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

  const getYearMonthFromDate = (dateStr) => {
    if (dateStr) {
      const d = new Date(`${dateStr}T00:00:00`);
      if (!Number.isNaN(d.getTime())) {
        return { year: d.getFullYear(), month: d.getMonth() + 1 };
      }
    }
    return { year: Number(selectedYear), month: Number(selectedMonth) };
  };

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => {
      const displayName = getDisplayTutorName(r);
      return (
        String(displayName || '').toLowerCase().includes(q) ||
        String(r.tutor_id || '').toLowerCase().includes(q) ||
        String(r.notes || '').toLowerCase().includes(q) ||
        getPeriodLabel(r).toLowerCase().includes(q)
      );
    });
  }, [records, search, tutorById]);

  const summary = useMemo(() => {
    const totalTutors = filteredRecords.length;
    const totalStudents = filteredRecords.reduce(
      (s, r) => s + (Number(r.total_students) || 0),
      0
    );
    const totalRetained = filteredRecords.reduce(
      (s, r) => s + (Number(r.retained_students) || 0),
      0
    );
    const totalChurn = filteredRecords.reduce(
      (s, r) =>
        s +
        (r.churn_students !== undefined && r.churn_students !== null
          ? Number(r.churn_students)
          : Math.max(0, (Number(r.total_students) || 0) - (Number(r.retained_students) || 0))),
      0
    );
    const overallPct = calcPct(totalRetained, totalStudents);
    const avgTutorPct =
      totalTutors > 0
        ? Number(
            (
              filteredRecords.reduce(
                (s, r) => s + (Number(r.retention_pct) || 0),
                0
              ) / totalTutors
            ).toFixed(1)
          )
        : 0;
    return {
      totalTutors,
      totalStudents,
      totalRetained,
      totalChurn,
      overallPct,
      avgTutorPct,
    };
  }, [filteredRecords]);

  const openAddModal = () => {
    setEditingRow(null);
    setFormData({
      tutor_id: '',
      tutor_name: '',
      total_students: '',
      prolong_students: '',
      upgrade_students: '',
      retained_students: '',
      period_start: periodStart,
      period_end: periodEnd,
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (row) => {
    setEditingRow(row);
    setFormData({
      tutor_id: row.tutor_id || '',
      tutor_name: getDisplayTutorName(row) || '',
      total_students: String(row.total_students ?? ''),
      prolong_students: String(row.prolong_students ?? ''),
      upgrade_students: String(row.upgrade_students ?? ''),
      retained_students: String(row.retained_students ?? ''),
      period_start: row.period_start || periodStart,
      period_end: row.period_end || periodEnd,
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

    const total = Number(formData.total_students) || 0;
    const prolong = Number(formData.prolong_students) || 0;
    const upgrade = Number(formData.upgrade_students) || 0;
    const retainedInput = formData.retained_students;
    const retained =
      retainedInput !== '' && retainedInput !== null && retainedInput !== undefined
        ? Number(retainedInput) || 0
        : prolong + upgrade;
    const churn = Math.max(0, total - retained);
    const pct = calcPct(retained, total);
    const resolved = resolveTutor(cleanName, formData.tutor_id);
    const ym = getYearMonthFromDate(formData.period_end || formData.period_start);

    const payload = {
      tutor_id: resolved.tutor_id,
      tutor_name: resolved.tutor_name,
      period_year: ym.year,
      period_month: ym.month,
      period_start: formData.period_start || null,
      period_end: formData.period_end || null,
      total_students: total,
      prolong_students: prolong,
      upgrade_students: upgrade,
      retained_students: retained,
      churn_students: churn,
      retention_pct: pct,
      notes: formData.notes.trim() || `Prolong: ${prolong}, Upgrade: ${upgrade}`,
      updated_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      if (editingRow?.id) {
        const { error } = await supabase
          .from('TutorRetentionRate')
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
            .from('TutorRetentionRate')
            .update(payload)
            .eq('id', existing.id);
          if (error) throw error;
          toast.success(`Updated ${resolved.tutor_name} (${pct}%)`);
        } else {
          const { error } = await supabase
            .from('TutorRetentionRate')
            .insert([payload]);
          if (error) throw error;
          toast.success(`Saved ${resolved.tutor_name} (${pct}%)`);
        }
      }

      setFormOpen(false);
      setSelectedYear(String(ym.year));
      setSelectedMonth(String(ym.month));
      await loadData(String(ym.year), String(ym.month));
    } catch (err) {
      toast.error('Failed to save record', { description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    const displayName = getDisplayTutorName(row);
    if (!window.confirm(`Delete retention rate record for ${displayName}?`)) {
      return;
    }
    try {
      const { error } = await supabase
        .from('TutorRetentionRate')
        .delete()
        .eq('id', row.id);
      if (error) throw error;
      toast.success(`Deleted ${displayName}`);
      setRecords((prev) => prev.filter((item) => item.id !== row.id));
    } catch (err) {
      toast.error('Failed to delete record', { description: err.message });
    }
  };

  // Mendukung 2 format paste:
  // 1) Secondary Sales Overview (6 kolom): Tutor | Total | Prolong | Upgrade | Prolong+Upgrade | Retention%
  // 2) Format sederhana (3 kolom): Tutor | Total | Retained
  const parseBulkLines = (text, startDate = bulkStart, endDate = bulkEnd) => {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const ym = getYearMonthFromDate(endDate || startDate);
    const parsed = [];

    for (const line of lines) {
      if (
        /^teacher\s*name/i.test(line) ||
        /^tutor\b/i.test(line) ||
        /^all\s*weeks/i.test(line)
      ) {
        continue;
      }

      const cols = line.includes('\t')
        ? line.split('\t').map((c) => c.trim()).filter(Boolean)
        : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);

      if (cols.length < 3) continue;

      const rawTutorName = cols[0].replace(/^\+?\s*/, '').trim();
      if (!rawTutorName) continue;

      let total = 0;
      let prolong = 0;
      let upgrade = 0;
      let retained = 0;
      let notes = null;

      if (cols.length >= 5) {
        // Format Secondary Sales: Tutor | Total | Prolong | Upgrade | Prolong+Upgrade | Retention%
        total = Number(cols[1].replace(/[^\d.]/g, '')) || 0;
        prolong = Number(cols[2].replace(/[^\d.]/g, '')) || 0;
        upgrade = Number(cols[3].replace(/[^\d.]/g, '')) || 0;
        const prolongPlusUpgrade = Number(cols[4].replace(/[^\d.]/g, ''));
        retained = Number.isNaN(prolongPlusUpgrade)
          ? prolong + upgrade
          : prolongPlusUpgrade;
        notes = `Prolong: ${prolong}, Upgrade: ${upgrade}`;
      } else {
        // Format sederhana: Tutor | Total | Retained
        total = Number(cols[1].replace(/[^\d.]/g, '')) || 0;
        retained = Number(cols[2].replace(/[^\d.]/g, '')) || 0;
      }

      const churn = Math.max(0, total - retained);
      const pct = calcPct(retained, total);
      const resolved = resolveTutor(rawTutorName);

      parsed.push({
        tutor_id: resolved.tutor_id,
        tutor_name: resolved.tutor_name,
        period_year: ym.year,
        period_month: ym.month,
        period_start: startDate || null,
        period_end: endDate || null,
        total_students: total,
        prolong_students: prolong,
        upgrade_students: upgrade,
        retained_students: retained,
        churn_students: churn,
        retention_pct: pct,
        notes,
        updated_at: new Date().toISOString(),
      });
    }
    return parsed;
  };

  const handleBulkSave = async () => {
    const rows = parseBulkLines(bulkText, bulkStart, bulkEnd);
    if (rows.length === 0) {
      toast.warning('No valid rows detected', {
        description:
          'Copy 6 columns from Secondary Sales (Tutor, Total, Prolong, Upgrade, Prolong+Upgrade, Retention) or 3 columns (Tutor, Total, Retained)',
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
            .from('TutorRetentionRate')
            .update(row)
            .eq('id', existing.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('TutorRetentionRate')
            .insert([row]);
          if (error) throw error;
        }
      }

      const rangeText =
        bulkStart && bulkEnd
          ? `${formatDateShort(bulkStart)} – ${formatDateShort(bulkEnd)}`
          : '';
      toast.success(
        `Imported ${rows.length} tutor retention records${rangeText ? ` (${rangeText})` : ''}`
      );
      setBulkOpen(false);
      setBulkText('');
      const ym = getYearMonthFromDate(bulkEnd || bulkStart);
      setSelectedYear(String(ym.year));
      setSelectedMonth(String(ym.month));
      await loadData(String(ym.year), String(ym.month));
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
        Period: getPeriodLabel(r),
        Year: r.period_year,
        Month: r.period_month,
        Total: r.total_students ?? 0,
        Prolong: r.prolong_students ?? 0,
        Upgrade: r.upgrade_students ?? 0,
        'Prolong + Upgrade': r.retained_students ?? 0,
        Churn:
          r.churn_students ??
          Math.max(0, (Number(r.total_students) || 0) - (Number(r.retained_students) || 0)),
        'Retention Rate (%)': r.retention_pct ?? 0,
        Notes: r.notes || '',
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(exportRows),
        'Retention Rate'
      );
      XLSX.writeFile(
        wb,
        `Tutor_Retention_Rate_${selectedMonth}_${selectedYear}.xlsx`
      );
      toast.success('Excel file downloaded');
    } catch (err) {
      toast.error('Export failed', { description: err.message });
    }
  };

  const previewRetained =
    formData.retained_students !== ''
      ? Number(formData.retained_students) || 0
      : (Number(formData.prolong_students) || 0) + (Number(formData.upgrade_students) || 0);
  const previewPct = calcPct(previewRetained, formData.total_students);
  const previewChurn = Math.max(
    0,
    (Number(formData.total_students) || 0) - previewRetained
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-2.5">
            <TrendingUp className="w-7 h-7 text-primary" />
            Retention Rate
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Student retention rate per tutor by date range (contributes 15% to overall KPI score).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleExportExcel} className="gap-2">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setBulkStart(periodStart);
              setBulkEnd(periodEnd);
              setBulkOpen(true);
            }}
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
      <div className="bg-card border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-3">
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

        <Input
          type="date"
          value={periodStart}
          onChange={(e) => setPeriodStart(e.target.value)}
          title="Default Period Start"
        />
        <Input
          type="date"
          value={periodEnd}
          onChange={(e) => setPeriodEnd(e.target.value)}
          title="Default Period End"
        />

        <div className="relative sm:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tutor name, ID, or period..."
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
            <Users className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalStudents}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Total Students
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 flex items-center justify-center flex-shrink-0">
            <UserCheck className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalRetained}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Retained (Churn: {summary.totalChurn})
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-teal-600 flex items-center justify-center flex-shrink-0">
            <TrendingUp className="w-5 h-5 text-white" />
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
            No retention rate records for this period yet. Click{' '}
            <strong>Add Tutor</strong> or <strong>Paste / Bulk Import</strong>.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr className="text-left">
                <th className="py-3 font-semibold">Teacher Name</th>
                <th className="py-3 font-semibold">Period</th>
                <th className="py-3 font-semibold text-center">Total</th>
                <th className="py-3 font-semibold text-center">Prolong</th>
                <th className="py-3 font-semibold text-center">Upgrade</th>
                <th className="py-3 font-semibold text-center">Retained</th>
                <th className="py-3 font-semibold text-center">Churn</th>
                <th className="py-3 font-semibold text-center">Retention</th>
                <th className="py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRecords.map((row) => {
                const churnVal =
                  row.churn_students !== undefined && row.churn_students !== null
                    ? row.churn_students
                    : Math.max(
                        0,
                        (Number(row.total_students) || 0) -
                          (Number(row.retained_students) || 0)
                      );
                return (
                  <tr key={row.id} className="hover:bg-secondary/30">
                    <td className="py-3">
                      <div className="font-semibold text-foreground">
                        {getDisplayTutorName(row)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        ID: {row.tutor_id}
                      </div>
                    </td>
                    <td className="py-3 text-muted-foreground whitespace-nowrap">
                      {getPeriodLabel(row)}
                    </td>
                    <td className="py-3 text-center font-medium text-foreground">
                      {row.total_students ?? 0}
                    </td>
                    <td className="py-3 text-center text-foreground">
                      {row.prolong_students ?? 0}
                    </td>
                    <td className="py-3 text-center text-foreground">
                      {row.upgrade_students ?? 0}
                    </td>
                    <td className="py-3 text-center font-medium text-emerald-700">
                      {row.retained_students ?? 0}
                    </td>
                    <td className="py-3 text-center font-medium text-rose-600">
                      {churnVal}
                    </td>
                    <td className="py-3 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getRateBadgeClass(
                          row.retention_pct
                        )}`}
                      >
                        {Number(row.retention_pct ?? 0).toFixed(1)}%
                      </span>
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
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal Add / Edit Manual */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingRow ? 'Edit Retention Rate' : 'Add Retention Rate'}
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
                placeholder="e.g. Evelyn Aneira"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Tutor ID (optional — auto-matched from CustomUser)
              </label>
              <Input
                value={formData.tutor_id}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, tutor_id: e.target.value }))
                }
                placeholder="Auto-matched from master tutor"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Period Start
                </label>
                <Input
                  type="date"
                  value={formData.period_start}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, period_start: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Period End
                </label>
                <Input
                  type="date"
                  value={formData.period_end}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, period_end: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Total Students
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.total_students}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      total_students: e.target.value,
                    }))
                  }
                  placeholder="0"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Prolong
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.prolong_students}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      prolong_students: e.target.value,
                    }))
                  }
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Upgrade
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.upgrade_students}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      upgrade_students: e.target.value,
                    }))
                  }
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Retained (Prolong + Upgrade)
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.retained_students}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      retained_students: e.target.value,
                    }))
                  }
                  placeholder={String(
                    (Number(formData.prolong_students) || 0) +
                      (Number(formData.upgrade_students) || 0)
                  )}
                />
              </div>
            </div>

            <div className="rounded-xl bg-secondary/50 border border-border p-3 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">
                Retention Rate · Churn: {previewChurn}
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
              Paste / Bulk Import Retention Rate
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 gap-3 bg-secondary/40 border border-border rounded-xl p-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-foreground flex items-center gap-1">
                  <CalendarRange className="w-3.5 h-3.5 text-primary" /> Period Start
                </label>
                <Input
                  type="date"
                  value={bulkStart}
                  onChange={(e) => setBulkStart(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-foreground flex items-center gap-1">
                  <CalendarRange className="w-3.5 h-3.5 text-primary" /> Period End
                </label>
                <Input
                  type="date"
                  value={bulkEnd}
                  onChange={(e) => setBulkEnd(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Copy kolom <strong>Tutor s/d Retention</strong> dari tab{' '}
              <code>Overview</code> spreadsheet Secondary Sales (6 kolom:
              <code>Tutor [Tab] Total [Tab] Prolong [Tab] Upgrade [Tab] Prolong+Upgrade [Tab] Retention</code>
              ) atau format 3 kolom (<code>Tutor [Tab] Total [Tab] Retained</code>).
            </p>

            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={8}
              placeholder={`Evelyn Aneira\t1\t1\t0\t1\t100.0%\nOkta Agnes Ladyagatha Manik\t2\t1\t0\t1\t50.0%\nDea Nabila Putri\t6\t1\t1\t2\t33.3%`}
              className="w-full rounded-xl border border-border bg-background p-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
            />

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Detected valid rows:{' '}
                <strong className="text-foreground">
                  {parseBulkLines(bulkText, bulkStart, bulkEnd).length}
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