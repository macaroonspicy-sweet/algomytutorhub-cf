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

const normalizeName = (name) =>
  (name || '')
    .toLowerCase()
    .replace(/\b(binti|bin|md|mohd|muhammad)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();

const makeSlugTutorId = (name) =>
  (name || 'tutor')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);

const calcPct = (retained, active) => {
  const r = Number(retained) || 0;
  const a = Number(active) || 0;
  if (a <= 0) return 0;
  return Number(((r / a) * 100).toFixed(1));
};

const getRateBadgeClass = (pct) => {
  const val = Number(pct) || 0;
  if (val >= 85) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (val >= 70) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
};

export default function RetentionRate() {
  const now = useMemo(() => new Date(), []);
  const [selectedMonth, setSelectedMonth] = useState(String(now.getMonth() + 1));
  const [selectedYear, setSelectedYear] = useState(String(now.getFullYear()));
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
    active_students: '',
    retained_students: '',
    notes: '',
  });

  // Modal Paste Bulk
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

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

      const { data: tData } = await supabase
        .from('Tutor')
        .select('id, name, full_name, tutor_name')
        .limit(500);
      if (Array.isArray(tData)) setTutorsMaster(tData);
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

  const resolveTutorId = (rawName, explicitId = '') => {
    if (explicitId && explicitId.trim()) return explicitId.trim();
    const normInput = normalizeName(rawName);
    const matched = tutorsMaster.find((t) => {
      const candidate = t.tutor_name || t.full_name || t.name || '';
      const normCand = normalizeName(candidate);
      return (
        normCand &&
        normInput &&
        (normCand === normInput ||
          normCand.includes(normInput) ||
          normInput.includes(normCand))
      );
    });
    return matched?.id ? String(matched.id) : makeSlugTutorId(rawName);
  };

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        String(r.tutor_name || '').toLowerCase().includes(q) ||
        String(r.tutor_id || '').toLowerCase().includes(q) ||
        String(r.notes || '').toLowerCase().includes(q)
    );
  }, [records, search]);

  const summary = useMemo(() => {
    const totalTutors = filteredRecords.length;
    const totalActive = filteredRecords.reduce(
      (s, r) => s + (Number(r.active_students) || 0),
      0
    );
    const totalRetained = filteredRecords.reduce(
      (s, r) => s + (Number(r.retained_students) || 0),
      0
    );
    const totalChurn = filteredRecords.reduce(
      (s, r) => s + (Number(r.churn_students) || 0),
      0
    );
    const overallPct = calcPct(totalRetained, totalActive);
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
      totalActive,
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
      active_students: '',
      retained_students: '',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (row) => {
    setEditingRow(row);
    setFormData({
      tutor_id: row.tutor_id || '',
      tutor_name: row.tutor_name || '',
      active_students: String(row.active_students ?? ''),
      retained_students: String(row.retained_students ?? ''),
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

    const active = Number(formData.active_students) || 0;
    const retained = Number(formData.retained_students) || 0;
    const churn = Math.max(0, active - retained);
    const pct = calcPct(retained, active);
    const tutorId = resolveTutorId(cleanName, formData.tutor_id);

    const payload = {
      tutor_id: tutorId,
      tutor_name: cleanName,
      period_year: Number(selectedYear),
      period_month: Number(selectedMonth),
      active_students: active,
      retained_students: retained,
      churn_students: churn,
      retention_pct: pct,
      notes: formData.notes.trim() || null,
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
        toast.success(`Updated ${cleanName} (${pct}%)`);
      } else {
        const { error } = await supabase
          .from('TutorRetentionRate')
          .upsert([payload], {
            onConflict: 'tutor_id,period_year,period_month',
          });
        if (error) throw error;
        toast.success(`Saved ${cleanName} (${pct}%)`);
      }

      setFormOpen(false);
      await loadData(selectedYear, selectedMonth);
    } catch (err) {
      toast.error('Failed to save record', { description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    if (!window.confirm(`Delete retention rate record for ${row.tutor_name}?`)) {
      return;
    }
    try {
      const { error } = await supabase
        .from('TutorRetentionRate')
        .delete()
        .eq('id', row.id);
      if (error) throw error;
      toast.success(`Deleted ${row.tutor_name}`);
      setRecords((prev) => prev.filter((item) => item.id !== row.id));
    } catch (err) {
      toast.error('Failed to delete record', { description: err.message });
    }
  };

  // Parse teks paste: Nama Tutor <tab/spasi banyak> Active <tab> Retained
  const parseBulkLines = (text) => {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    for (const line of lines) {
      if (/^teacher\s*name/i.test(line) || /^tutor\s*name/i.test(line)) continue;

      const cols = line.includes('\t')
        ? line.split('\t').map((c) => c.trim()).filter(Boolean)
        : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);

      if (cols.length < 3) continue;

      const tutorName = cols[0].replace(/^\+?\s*/, '').trim();
      const active = Number(cols[1].replace(/[^\d.]/g, '')) || 0;
      const retained = Number(cols[2].replace(/[^\d.]/g, '')) || 0;
      const churn = Math.max(0, active - retained);
      const pct = calcPct(retained, active);

      if (!tutorName) continue;
      parsed.push({
        tutor_id: resolveTutorId(tutorName),
        tutor_name: tutorName,
        period_year: Number(selectedYear),
        period_month: Number(selectedMonth),
        active_students: active,
        retained_students: retained,
        churn_students: churn,
        retention_pct: pct,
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
        description: 'Use format: Tutor Name [Tab] Active [Tab] Retained',
      });
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('TutorRetentionRate')
        .upsert(rows, { onConflict: 'tutor_id,period_year,period_month' });
      if (error) throw error;

      toast.success(`Imported ${rows.length} tutor retention records`);
      setBulkOpen(false);
      setBulkText('');
      await loadData(selectedYear, selectedMonth);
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
        'Teacher Name': r.tutor_name,
        Year: r.period_year,
        Month: r.period_month,
        'Active Students': r.active_students ?? 0,
        'Retained Students': r.retained_students ?? 0,
        'Churn Students': r.churn_students ?? 0,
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

  const previewPct = calcPct(
    formData.retained_students,
    formData.active_students
  );
  const previewChurn = Math.max(
    0,
    (Number(formData.active_students) || 0) -
      (Number(formData.retained_students) || 0)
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
            Monthly student retention rate per tutor (contributes 15% to overall KPI score).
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
      <div className="bg-card border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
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
            <Users className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">
              {summary.totalActive}
            </div>
            <div className="text-xs font-semibold text-muted-foreground">
              Active Students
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
                <th className="py-3 font-semibold text-center">Active</th>
                <th className="py-3 font-semibold text-center">Retained</th>
                <th className="py-3 font-semibold text-center">Churn</th>
                <th className="py-3 font-semibold text-center">
                  Retention Rate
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
                      {row.tutor_name}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      ID: {row.tutor_id}
                    </div>
                  </td>
                  <td className="py-3 text-center font-medium text-foreground">
                    {row.active_students ?? 0}
                  </td>
                  <td className="py-3 text-center font-medium text-emerald-700">
                    {row.retained_students ?? 0}
                  </td>
                  <td className="py-3 text-center font-medium text-rose-600">
                    {row.churn_students ?? 0}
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
                  Active Students
                </label>
                <Input
                  type="number"
                  min="0"
                  value={formData.active_students}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      active_students: e.target.value,
                    }))
                  }
                  placeholder="0"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Retained Students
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
                  placeholder="0"
                  required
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
            <p className="text-xs text-muted-foreground">
              Paste rows copied from Excel / Google Sheets for{' '}
              <strong>
                {MONTHS.find((m) => m.value === selectedMonth)?.label}{' '}
                {selectedYear}
              </strong>
              . Format per line:{' '}
              <code>Teacher Name [Tab] Active [Tab] Retained</code>
            </p>

            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={8}
              placeholder={`Ashley Michelle\t20\t18\nDaffa Nopriliano\t15\t14\nHarris Salsabila Tasya\t12\t10`}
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