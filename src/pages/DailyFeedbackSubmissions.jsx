import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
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
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  Search,
  Send,
  Square,
  Trash2,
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

const getMonthLabel = (m) =>
  MONTHS.find((x) => Number(x.value) === Number(m))?.label || String(m);

const normalizeStatus = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'evaluated') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'submitted') return 'submitted';
  return 'pending';
};

const STATUS_BADGE = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  submitted: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

const STATUS_LABEL = {
  approved: 'Approved',
  submitted: 'Submitted',
  pending: 'Pending',
  rejected: 'Rejected',
};

export default function DailyFeedbackSubmissions() {
  const { currentUser } = useAppAuth();
  const now = useMemo(() => new Date(), []);
  const defaultPeriod = now.getDate() <= 15 ? 'Period 1' : 'Period 2';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [records, setRecords] = useState([]);

  // Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMonth, setFilterMonth] = useState('all');
  const [filterPeriod, setFilterPeriod] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  // Form submit (Tutor)
  const [docUrl, setDocUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [formPeriod, setFormPeriod] = useState(defaultPeriod);
  const [formMonth, setFormMonth] = useState(String(now.getMonth() + 1));
  const [formYear, setFormYear] = useState(String(now.getFullYear()));

  // Edit modal state
  const [editingRow, setEditingRow] = useState(null);
  const [editNotes, setEditNotes] = useState('');
  const [editStatus, setEditStatus] = useState('submitted');

  const userRole = String(currentUser?.role || '').toLowerCase();
  const isAdmin = ['admin', 'head of tutor', 'team leader', 'qc team', 'qc'].includes(userRole);
  const tutorName = currentUser?.full_name || currentUser?.username || '';
  const tutorId = currentUser?.id || null;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('TutorDailyFeedback')
        .select('*')
        .order('id', { ascending: false });

      if (error) throw error;
      const rows = data || [];
      setRecords(
        isAdmin || !tutorName
          ? rows
          : rows.filter(
              (r) =>
                (tutorId && String(r.tutor_id) === String(tutorId)) ||
                String(r.tutor_name || '').toLowerCase() === tutorName.toLowerCase()
            )
      );
    } catch (err) {
      toast.error('Failed to load Daily Feedback Submissions', {
        description: err.message,
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, tutorId, tutorName]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return records.filter((r) => {
      const st = normalizeStatus(r.status);
      if (filterMonth !== 'all' && String(r.period_month) !== filterMonth) {
        return false;
      }
      if (
        filterPeriod !== 'all' &&
        !String(r.period || '').toLowerCase().includes(filterPeriod.toLowerCase())
      ) {
        return false;
      }
      if (filterStatus !== 'all' && st !== filterStatus) {
        return false;
      }
      if (q) {
        const matchName = String(r.tutor_name || '').toLowerCase().includes(q);
        const matchNotes = String(r.notes || '').toLowerCase().includes(q);
        const matchReviewer = String(r.reviewer_notes || '').toLowerCase().includes(q);
        if (!matchName && !matchNotes && !matchReviewer) return false;
      }
      return true;
    });
  }, [records, searchTerm, filterMonth, filterPeriod, filterStatus]);

  const stats = useMemo(() => {
    const total = records.length;
    let approved = 0;
    let submitted = 0;
    let pending = 0;
    records.forEach((r) => {
      const st = normalizeStatus(r.status);
      if (st === 'approved') approved += 1;
      else if (st === 'submitted') submitted += 1;
      else pending += 1;
    });
    return { total, approved, submitted, pending };
  }, [records]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanUrl = docUrl.trim();
    if (!cleanUrl) {
      toast.warning('Google Docs link is required');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tutor_id: tutorId ? String(tutorId) : null,
        tutor_name: tutorName || 'Unknown Tutor',
        period: formPeriod,
        period_month: Number(formMonth),
        period_year: Number(formYear),
        doc_url: cleanUrl,
        notes: notes.trim() || null,
        status: 'submitted',
      };

      const { error } = await supabase.from('TutorDailyFeedback').insert([payload]);
      if (error) throw error;

      toast.success('Daily Feedback submitted');
      setDocUrl('');
      setNotes('');
      await loadData();
    } catch (err) {
      toast.error('Submission failed', { description: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleApproval = async (row) => {
    if (!isAdmin) return;
    const current = normalizeStatus(row.status);
    const nextStatus = current === 'approved' ? 'submitted' : 'approved';
    setUpdatingId(row.id);
    try {
      const { error } = await supabase
        .from('TutorDailyFeedback')
        .update({
          status: nextStatus,
          reviewed_by: tutorName || 'Admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', row.id);
      if (error) throw error;
      toast.success(`Status updated to ${STATUS_LABEL[nextStatus]}`);
      await loadData();
    } catch (err) {
      toast.error('Failed to update status', { description: err.message });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRow) return;
    setUpdatingId(editingRow.id);
    try {
      const { error } = await supabase
        .from('TutorDailyFeedback')
        .update({
          status: editStatus,
          reviewer_notes: editNotes.trim() || null,
          reviewed_by: tutorName || 'Admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', editingRow.id);
      if (error) throw error;
      toast.success('Submission updated');
      setEditingRow(null);
      await loadData();
    } catch (err) {
      toast.error('Update failed', { description: err.message });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this submission?')) return;
    setUpdatingId(id);
    try {
      const { error } = await supabase.from('TutorDailyFeedback').delete().eq('id', id);
      if (error) throw error;
      toast.success('Submission deleted');
      await loadData();
    } catch (err) {
      toast.error('Delete failed', { description: err.message });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleExportCsv = () => {
    if (!filteredRecords.length) {
      toast.warning('No data to export');
      return;
    }
    const headers = [
      'Tutor',
      'Month',
      'Year',
      'Period',
      'Status',
      'Docs Link',
      'Notes',
      'Reviewer Notes',
    ];
    const rows = filteredRecords.map((r) => [
      `"${String(r.tutor_name || '').replace(/"/g, '""')}"`,
      `"${getMonthLabel(r.period_month)}"`,
      r.period_year || '',
      `"${String(r.period || '').replace(/"/g, '""')}"`,
      `"${STATUS_LABEL[normalizeStatus(r.status)]}"`,
      `"${String(r.doc_url || '').replace(/"/g, '""')}"`,
      `"${String(r.notes || '').replace(/"/g, '""')}"`,
      `"${String(r.reviewer_notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'daily-feedback-submissions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Daily Feedback Submissions
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            List of Google Docs links containing screenshot proofs of reminders &amp; feedback sent to parents.
          </p>
        </div>
        <Button
          onClick={handleExportCsv}
          className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 self-start sm:self-auto"
        >
          <Download className="w-4 h-4" />
          Export Excel
        </Button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{stats.total}</div>
            <div className="text-xs text-muted-foreground">Total Submissions</div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center">
            <CheckSquare className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{stats.approved}</div>
            <div className="text-xs text-muted-foreground">Approved</div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{stats.submitted}</div>
            <div className="text-xs text-muted-foreground">Submitted</div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{stats.pending}</div>
            <div className="text-xs text-muted-foreground">Pending (Not Sent)</div>
          </div>
        </div>
      </div>

      {/* Form Submit (ditampilkan untuk Tutor) */}
      {!isAdmin && (
        <form
          onSubmit={handleSubmit}
          className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-foreground">Submit Daily Feedback Proof</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={formPeriod} onValueChange={setFormPeriod}>
                <SelectTrigger className="w-32 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Period 1">Period 1</SelectItem>
                  <SelectItem value="Period 2">Period 2</SelectItem>
                </SelectContent>
              </Select>
              <Select value={formMonth} onValueChange={setFormMonth}>
                <SelectTrigger className="w-32 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={formYear} onValueChange={setFormYear}>
                <SelectTrigger className="w-24 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2026">2026</SelectItem>
                  <SelectItem value="2025">2025</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Input
            type="url"
            required
            value={docUrl}
            onChange={(e) => setDocUrl(e.target.value)}
            placeholder="https://docs.google.com/document/d/... (screenshot proof of reminder & feedback to parents)"
          />
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20"
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={submitting} className="gap-2">
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Submit Daily Feedback
            </Button>
          </div>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-2">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search tutor name or notes..."
              className="pl-9"
            />
          </div>
          <Select value={filterMonth} onValueChange={setFilterMonth}>
            <SelectTrigger className="w-full md:w-36">
              <SelectValue placeholder="All Months" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Months</SelectItem>
              {MONTHS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterPeriod} onValueChange={setFilterPeriod}>
            <SelectTrigger className="w-full md:w-36">
              <SelectValue placeholder="All Periods" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Periods</SelectItem>
              <SelectItem value="Period 1">Period 1</SelectItem>
              <SelectItem value="Period 2">Period 2</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="w-full md:w-36">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="submitted">Submitted</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="text-xs text-muted-foreground">
          Showing {filteredRecords.length} records
        </div>
      </div>

      {/* Table List */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-4">
        <h2 className="text-sm font-bold text-foreground">Submission Links List</h2>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : filteredRecords.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">
            No daily feedback submissions found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="border-b border-border text-muted-foreground">
                <tr className="text-left">
                  <th className="py-2.5 pr-2 font-semibold w-24">Approval Status</th>
                  <th className="py-2.5 px-2 font-semibold">Tutor</th>
                  <th className="py-2.5 px-2 font-semibold">Month &amp; Period</th>
                  <th className="py-2.5 px-2 font-semibold">Notes / Details</th>
                  <th className="py-2.5 px-2 font-semibold">Status</th>
                  <th className="py-2.5 px-2 font-semibold">Docs Link</th>
                  {isAdmin && (
                    <th className="py-2.5 pl-2 font-semibold text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRecords.map((row) => {
                  const st = normalizeStatus(row.status);
                  const isApproved = st === 'approved';
                  return (
                    <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 pr-2">
                        <button
                          type="button"
                          disabled={!isAdmin || updatingId === row.id}
                          onClick={() => handleToggleApproval(row)}
                          className="text-muted-foreground hover:text-emerald-600 disabled:opacity-50"
                          title={isApproved ? 'Mark as Submitted' : 'Approve'}
                        >
                          {isApproved ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-2 font-medium text-foreground whitespace-nowrap">
                        {row.tutor_name}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <div className="font-medium text-foreground">
                          {getMonthLabel(row.period_month)} {row.period_year}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {row.period || '-'}
                        </div>
                      </td>
                      <td
                        className="py-3 px-2 text-muted-foreground max-w-xs truncate"
                        title={row.notes || ''}
                      >
                        {row.notes || '-'}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                            STATUS_BADGE[st] || STATUS_BADGE.pending
                          }`}
                        >
                          {STATUS_LABEL[st]}
                        </span>
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <a
                          href={row.doc_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Open Link
                        </a>
                      </td>
                      {isAdmin && (
                        <td className="py-3 pl-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRow(row);
                                setEditNotes(row.reviewer_notes || '');
                                setEditStatus(normalizeStatus(row.status));
                              }}
                              className="text-muted-foreground hover:text-primary"
                              title="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(row.id)}
                              className="text-muted-foreground hover:text-rose-600"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-5 w-full max-w-md space-y-4 shadow-lg">
            <h3 className="text-sm font-bold text-foreground">
              Update Submission — {editingRow.tutor_name}
            </h3>
            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Status</label>
              <Select value={editStatus} onValueChange={setEditStatus}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="submitted">Submitted</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Reviewer Notes</label>
              <textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Add reviewer notes..."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditingRow(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSaveEdit}
                disabled={updatingId === editingRow.id}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}