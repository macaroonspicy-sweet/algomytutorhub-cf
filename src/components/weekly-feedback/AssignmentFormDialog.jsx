import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { triggerTelegramNotification } from '@/lib/telegramNotifier';

const calcMonthFromLesson = (val) => {
  const num = parseInt(String(val || '').replace(/\D/g, ''), 10);
  if (!num || num <= 0) return '';
  return `Month ${Math.ceil(num / 4)}`;
};

const generateRowId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `wfa_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'rescheduled', label: 'Rescheduled' },
];

export default function AssignmentFormDialog({ open, onOpenChange, editing, tutors = [], courses = [], onSaved }) {
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    class_name: '',
    course_name: '',
    tutor_id: '',
    tutor_name: '',
    student_count: 1,
    lesson_number: '',
    month: '',
    week_start_date: new Date().toISOString().slice(0, 10),
    week_end_date: new Date().toISOString().slice(0, 10),
    status: 'pending',
    notes: ''
  });

  useEffect(() => {
    if (editing) {
      const existingLesson = editing.lesson_number || '';
      const existingMonth = editing.month || calcMonthFromLesson(existingLesson || editing.notes);
      setFormData({
        class_name: editing.class_name || '',
        course_name: editing.course_name || '',
        tutor_id: editing.tutor_id ? String(editing.tutor_id) : '',
        tutor_name: editing.tutor_name || '',
        student_count: Math.max(Number(editing.student_count) || 1, 1),
        lesson_number: existingLesson,
        month: existingMonth,
        week_start_date: editing.week_start_date?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        week_end_date: editing.week_end_date?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        status: (editing.status || 'pending').toLowerCase(),
        notes: editing.notes || ''
      });
    } else {
      setFormData({
        class_name: '',
        course_name: '',
        tutor_id: '',
        tutor_name: '',
        student_count: 1,
        lesson_number: '',
        month: '',
        week_start_date: new Date().toISOString().slice(0, 10),
        week_end_date: new Date().toISOString().slice(0, 10),
        status: 'pending',
        notes: ''
      });
    }
  }, [editing, open]);

  const handleLessonChange = (rawVal) => {
    const cleanDigits = rawVal.replace(/\D/g, '');
    const autoMonth = calcMonthFromLesson(cleanDigits);
    setFormData((prev) => ({
      ...prev,
      lesson_number: cleanDigits,
      month: autoMonth,
    }));
  };

  const applyEditFilter = (query) => {
    if (editing?.id) {
      return query.eq('id', editing.id);
    }
    let q = query;
    if (editing?.class_name) q = q.eq('class_name', editing.class_name);
    if (editing?.tutor_id) q = q.eq('tutor_id', editing.tutor_id);
    else if (editing?.tutor_name) q = q.eq('tutor_name', editing.tutor_name);
    if (editing?.week_start_date) {
      q = q.like('week_start_date', `${String(editing.week_start_date).slice(0, 10)}%`);
    }
    return q;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const parsedLesson = formData.lesson_number ? parseInt(formData.lesson_number, 10) : null;
      const computedMonth = formData.month || calcMonthFromLesson(parsedLesson);
      const autoNotes =
        formData.notes?.trim() ||
        (parsedLesson ? `Lesson ${parsedLesson} (${computedMonth})` : '');

      const normalizedStatus = (formData.status || 'pending').toLowerCase();
      const isCompleted = normalizedStatus === 'completed';
      const parsedStudentCount = Math.max(parseInt(formData.student_count, 10) || 1, 1);
      const nowIso = new Date().toISOString();

      const payload = {
        id: editing?.id || generateRowId(),
        class_name: formData.class_name,
        course_name: formData.course_name,
        tutor_id: formData.tutor_id,
        tutor_name: formData.tutor_name,
        student_count: parsedStudentCount,
        lesson_number: parsedLesson,
        month: computedMonth || null,
        week_start_date: formData.week_start_date,
        week_end_date: formData.week_end_date,
        status: normalizedStatus,
        is_done: isCompleted ? 1 : 0,
        ...(isCompleted
          ? {
              completed_count: parsedStudentCount,
              completed_at: editing?.completed_at || nowIso,
              completed_date: editing?.completed_date || nowIso,
            }
          : {
              ...(normalizedStatus === 'pending' ? { completed_count: 0 } : {}),
              completed_at: null,
              completed_date: null,
              completed_by_name: null,
            }),
        notes: autoNotes,
        updated_date: nowIso,
      };

      if (editing) {
        if (!editing.id && !editing.class_name && !editing.week_start_date) {
          throw new Error('Cannot safely identify row to update (missing row ID).');
        }

        let { data: updatedRows, error } = await applyEditFilter(
          supabase.from('WeeklyFeedbackAssignment').update(payload)
        ).select();

        if (error && /lesson_number|month/i.test(error.message)) {
          const { lesson_number, month, ...fallbackPayload } = payload;
          ({ data: updatedRows, error } = await applyEditFilter(
            supabase.from('WeeklyFeedbackAssignment').update(fallbackPayload)
          ).select());
        }
        if (error) throw error;

        // Fallback jika baris lama tidak cocok karena perbedaan format week_start_date
        if (!updatedRows || updatedRows.length === 0) {
          let fallbackQuery = supabase.from('WeeklyFeedbackAssignment').update(payload);
          if (editing.class_name) fallbackQuery = fallbackQuery.eq('class_name', editing.class_name);
          if (editing.tutor_id) fallbackQuery = fallbackQuery.eq('tutor_id', editing.tutor_id);
          const { error: fbErr } = await fallbackQuery;
          if (fbErr) throw fbErr;
        }

        toast.success(`Assignment updated (${parsedStudentCount} ${parsedStudentCount > 1 ? 'kids' : 'kid'})`);
      } else {
        payload.created_date = nowIso;
        let { error } = await supabase.from('WeeklyFeedbackAssignment').insert([payload]);
        if (error && /lesson_number|month/i.test(error.message)) {
          const { lesson_number, month, ...fallbackPayload } = payload;
          ({ error } = await supabase.from('WeeklyFeedbackAssignment').insert([fallbackPayload]));
        }
        if (error) throw error;

        triggerTelegramNotification('monthly_feedback_assigned', [payload]);
        toast.success('Assignment created');
      }

      onOpenChange(false);
      if (onSaved) onSaved();
    } catch (err) {
      toast.error('Failed to save assignment', { description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const DEFAULT_COURSES = [
    'Visual Programming',
    'Python Start',
    'Python Pro',
    'Graphic Design',
    'Graphic Design Junior',
    'AI & Data Science',
    'Web Development',
    'Roblox Game Design'
  ];

  const courseOptions = [...new Set([...courses, ...DEFAULT_COURSES])];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Assignment' : 'Add Monthly Feedback Assignment'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label>Class Name</Label>
            <Input
              required
              placeholder="e.g. MY 1-1 VP 020"
              value={formData.class_name}
              onChange={(e) => setFormData({ ...formData, class_name: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Course Name</Label>
            <Select
              value={formData.course_name}
              onValueChange={(val) => setFormData({ ...formData, course_name: val })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select course" />
              </SelectTrigger>
              <SelectContent>
                {courseOptions.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Lesson Number</Label>
              <Input
                type="number"
                min={1}
                placeholder="e.g. 4, 8, 12"
                value={formData.lesson_number}
                onChange={(e) => handleLessonChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Auto Month</Label>
              <Input
                readOnly
                value={formData.month || 'Auto from lesson'}
                className="bg-secondary/50 text-muted-foreground font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tutor</Label>
              <Select
                value={formData.tutor_id ? String(formData.tutor_id) : ''}
                onValueChange={(val) => {
                  const sel = tutors.find((t) => String(t.id) === String(val));
                  setFormData({
                    ...formData,
                    tutor_id: String(val),
                    tutor_name: sel?.full_name || sel?.name || ''
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select tutor" />
                </SelectTrigger>
                <SelectContent>
                  {tutors.map((t) => (
                    <SelectItem key={String(t.id)} value={String(t.id)}>
                      {t.full_name || t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Student Count</Label>
              <Input
                type="number"
                min={1}
                value={formData.student_count}
                onChange={(e) => setFormData({ ...formData, student_count: parseInt(e.target.value, 10) || 1 })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Period Start</Label>
              <Input
                type="date"
                value={formData.week_start_date}
                onChange={(e) => setFormData({ ...formData, week_start_date: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Period End</Label>
              <Input
                type="date"
                value={formData.week_end_date}
                onChange={(e) => setFormData({ ...formData, week_end_date: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select
              value={formData.status}
              onValueChange={(val) => setFormData({ ...formData, status: val })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              {editing ? 'Save Changes' : 'Create Assignment'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}