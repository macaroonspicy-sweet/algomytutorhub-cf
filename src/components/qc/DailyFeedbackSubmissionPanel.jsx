import React, { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Calendar, FileText, Link2, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';

export default function DailyFeedbackSubmissionPanel() {
  const { currentUser } = useAppAuth();
  const [docUrl, setDocUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const now = useMemo(() => new Date(), []);
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const currentPeriod = now.getDate() <= 15 ? 'Period 1 (1–15)' : 'Period 2 (16–31)';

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
        period: now.getDate() <= 15 ? 'Period 1' : 'Period 2',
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
    } catch (err) {
      toast.error('Failed to submit Daily Feedback', {
        description: err.message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-card border border-border rounded-2xl p-6 space-y-4 flex flex-col justify-between"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-foreground text-base flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            Daily Feedback Submission
          </h2>
          <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-secondary text-muted-foreground font-medium">
            <Calendar className="w-3.5 h-3.5" />
            Assigned period: {currentPeriod} · {String(currentMonth).padStart(2, '0')}/{currentYear}
          </span>
        </div>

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
      </div>

      <div className="flex justify-end pt-1">
        <Button type="submit" disabled={submitting} className="gap-2">
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          {submitting ? 'Submitting...' : 'Submit Daily Feedback'}
        </Button>
      </div>
    </form>
  );
}