import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';

const DAILY_FEEDBACK_TEMPLATE_URL =
  'https://docs.google.com/document/d/14CGyrts5KJe-65lEE9oA-RYpoI65lJiygeEfTufSH4E/edit?usp=sharing';

export default function DailyFeedbackSubmissionPanel() {
  const { currentUser } = useAppAuth();
  const [docUrl, setDocUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(true);
  const [existing, setExisting] = useState(null);

  const now = useMemo(() => new Date(), []);
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const monthName = now.toLocaleString('en-US', { month: 'long' });

  const loadExisting = async () => {
    if (!currentUser?.id) {
      setChecking(false);
      return;
    }
    setChecking(true);
    try {
      const { data } = await supabase
        .from('TutorDailyFeedback')
        .select('id, doc_url, notes, status, created_date')
        .eq('tutor_id', String(currentUser.id))
        .eq('period_month', currentMonth)
        .eq('period_year', currentYear)
        .order('created_date', { ascending: false })
        .limit(1);

      setExisting(Array.isArray(data) && data.length > 0 ? data[0] : null);
    } catch (err) {
      console.error('Error checking monthly daily feedback:', err);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    loadExisting();
  }, [currentUser?.id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanUrl = docUrl.trim();
    if (!cleanUrl) {
      toast.warning('Google Docs URL is required');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tutor_id: currentUser?.id ? String(currentUser.id) : null,
        tutor_name: currentUser?.full_name || currentUser?.username || 'Unknown Tutor',
        period: 'Monthly',
        period_month: currentMonth,
        period_year: currentYear,
        doc_url: cleanUrl,
        notes: notes.trim() || null,
        status: 'submitted',
      };

      const { error } = await supabase.from('TutorDailyFeedback').insert([payload]);
      if (error) throw error;

      toast.success('Daily Feedback submitted!');
      setDocUrl('');
      setNotes('');
      await loadExisting();
    } catch (err) {
      toast.error('Failed to submit Daily Feedback', {
        description: err.message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-6 space-y-4 flex flex-col justify-between">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-foreground text-base flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            Daily Feedback Submission
          </h2>
          <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-secondary text-muted-foreground font-medium">
            <Calendar className="w-3.5 h-3.5" />
            1× per month · {String(currentMonth).padStart(2, '0')}/{currentYear}
          </span>
        </div>

        {/* Info & Template Daily Feedback */}
        <div className="rounded-xl bg-primary/5 border border-primary/20 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-foreground">
            Please submit <strong>once a month</strong> using this official template.
          </span>
          <a
            href={DAILY_FEEDBACK_TEMPLATE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline whitespace-nowrap"
          >
            Open Template <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {checking ? (
          <div className="flex items-center justify-center py-6 text-xs text-muted-foreground gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking submission status...
          </div>
        ) : existing ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Sudah submit untuk {monthName} {currentYear} ({existing.status || 'submitted'})
            </div>
            {existing.doc_url && (
              <a
                href={existing.doc_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-700 hover:underline break-all"
              >
                {existing.doc_url} <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            )}
            {existing.notes && (
              <p className="text-emerald-700/90">Notes: {existing.notes}</p>
            )}
          </div>
        ) : (
          <form id="daily-feedback-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-muted-foreground" />
                Google Docs Proof URL *
              </label>
              <Input
                type="url"
                required
                value={docUrl}
                onChange={(e) => setDocUrl(e.target.value)}
                placeholder="https://docs.google.com/document/d/... (screenshot proof of reminder & feedback)"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Notes (optional)</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add any context or notes for the QC / Admin reviewer..."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="flex justify-end pt-1">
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
        )}
      </div>
    </div>
  );
}