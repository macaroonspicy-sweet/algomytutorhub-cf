import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Send,
  XCircle,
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

const STATUS_BADGE = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function DailyFeedbackSubmissions({ currentUser }) {
  const now = useMemo(() => new Date(), []);
  const defaultPeriod = now.getDate() <= 15 ? 'Period 1 (1–15)' : 'Period 2 (16–31)';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [records, setRecords] = useState([]);

  // Form state
  const [docUrl, setDocUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [formPeriod, setFormPeriod] = useState(defaultPeriod);
  const [formMonth, setFormMonth] = useState(String(now.getMonth() + 1));
  const [formYear, setFormYear] = useState(String(now.getFullYear()));

  // Filter state
  const [filterMonth, setFilterMonth] = useState(String(now.getMonth() + 1));
  const [filterYear, setFilterYear] = useState(String(now.getFullYear()));
  const [filterStatus, setFilterStatus] = useState('all');

  // Reviewer notes per row
  const [reviewerNotesMap, setReviewerNotesMap] = useState({});

  const userRole = String(currentUser?.role || '').toLowerCase();
  const isReviewer = ['admin', 'qc', 'team leader'].includes(userRole);
  const tutorName = currentUser?.full_name || currentUser?.username || '';
  const tutorId = currentUser?.id || null;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase
        .from('TutorDailyFeedback')
        .select('*')
        .order('id', { ascending: false });

      if (filterYear !== 'all') {
        query = query.eq('period_year', Number(filterYear));
      }
      if (filterMonth !== 'all') {
        query = query.eq('period_month', Number(filterMonth));
      }
      if (filterStatus !== 'all') {
        query = query.eq('status', filterStatus);
      }

      const { data, error } = await query;
      if (error) throw error;

      const rows = data || [];
      setRecords(
        isReviewer || !tutorName
          ? rows
          : rows.filter(
              (r) =>
                (tutorId && r.tutor_id === tutorId) ||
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
  }, [filterYear, filterMonth, filterStatus, isReviewer, tutorId, tutorName]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
        status: 'pending',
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

  const handleReview = async (row, nextStatus) => {
    setUpdatingId(row.id);
    try {
      const reviewNote =
        reviewerNotesMap[row.id] !== undefined
          ? reviewerNotesMap[row.id]
          : row.reviewer_notes || null;

      const { error } = await supabase
        .from('TutorDailyFeedback')
        .update({
          status: nextStatus,
          reviewer_notes: reviewNote ? String(reviewNote).trim() : null,
          reviewed_by: tutorName || 'Reviewer',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', row.id);

      if (error) throw error;

      toast.success(
        `Submission ${nextStatus === 'approved' ? 'approved' : 'rejected'}`
      );
      await loadData();
    } catch (err) {
      toast.error('Failed to update status', { description: err.message });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
          <FileText className="w-7 h-7 text-primary" />
          Daily Feedback Submission
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Submit Google Docs link containing screenshot proof of reminders &amp; feedback sent to parents.
        </p>
      </div>

      {/* Form Submit */}
      <form
        onSubmit={handleSubmit}
        className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-foreground">Submit Daily Feedback Proof</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={formPeriod} onValueChange={setFormPeriod}>
              <SelectTrigger className="w-40 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Period 1 (1–15)">Period 1 (1–15)</SelectItem>
                <SelectItem value="Period 2 (16–31)">Period 2 (16–31)</SelectItem>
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

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-foreground">
            Google Docs Proof URL *
          </label>
          <Input
            type="url"
            required
            value={docUrl}
            onChange={(e) => setDocUrl(e.target.value)}
            placeholder="https://docs.google.com/document/d/... (screenshot proof of reminder & feedback to parents)"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-foreground">
            Notes (optional)
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add any context or notes for the QC / Admin reviewer..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={submitting} className="gap-2">
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            {submitting ? 'Submitting...' : 'Submit Daily Feedback'}
          </Button>
        </div>
      </form>

      {/* Filter & List */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-foreground">
            {isReviewer ? 'All Submissions & Approval' : 'My Submissions'}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={filterMonth} onValueChange={setFilterMonth}>
              <SelectTrigger className="w-32 h-8 text-xs">
                <SelectValue />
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
            <Select value={filterYear} onValueChange={setFilterYear}>
              <SelectTrigger className="w-24 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Years</SelectItem>
                <SelectItem value="2026">2026</SelectItem>
                <SelectItem value="2025">2025</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-28 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : records.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">
            No daily feedback submissions found for this filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="border-b border-border text-muted-foreground">
                <tr className="text-left">
                  <th className="py-2.5 pr-3 font-semibold">Tutor</th>
                  <th className="py-2.5 px-2 font-semibold">Period</th>
                  <th className="py-2.5 px-2 font-semibold">Document</th>
                  <th className="py-2.5 px-2 font-semibold">Notes</th>
                  <th className="py-2.5 px-2 font-semibold">Status</th>
                  {isReviewer && (
                    <th className="py-2.5 pl-2 font-semibold text-right">Approval</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {records.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="py-3 pr-3 font-medium text-foreground whitespace-nowrap">
                      {row.tutor_name}
                    </td>
                    <td className="py-3 px-2 text-muted-foreground whitespace-nowrap">
                      {row.period || '-'} • {row.period_month}/{row.period_year}
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <a
                        href={row.doc_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                      >
                        Open Docs <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-3 px-2 text-muted-foreground max-w-xs">
                      <div>{row.notes || '-'}</div>
                      {row.reviewer_notes && (
                        <div className="text-[11px] text-foreground mt-1">
                          <strong>Reviewer:</strong> {row.reviewer_notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border capitalize ${
                          STATUS_BADGE[row.status] || STATUS_BADGE.pending
                        }`}
                      >
                        {row.status || 'pending'}
                      </span>
                    </td>
                    {isReviewer && (
                      <td className="py-3 pl-2 text-right space-y-1.5 min-w-[200px]">
                        <Input
                          value={
                            reviewerNotesMap[row.id] !== undefined
                              ? reviewerNotesMap[row.id]
                              : row.reviewer_notes || ''
                          }
                          onChange={(e) =>
                            setReviewerNotesMap((prev) => ({
                              ...prev,
                              [row.id]: e.target.value,
                            }))
                          }
                          placeholder="Reviewer note..."
                          className="h-7 text-[11px]"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={updatingId === row.id}
                            onClick={() => handleReview(row, 'approved')}
                            className="h-7 px-2 text-[11px] gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={updatingId === row.id}
                            onClick={() => handleReview(row, 'rejected')}
                            className="h-7 px-2 text-[11px] gap-1 text-rose-700 border-rose-200 hover:bg-rose-50"
                          >
                            <XCircle className="w-3 h-3" /> Reject
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}