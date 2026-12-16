import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Users, User, CheckCircle2, Sparkles, ArrowRight, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import StarPointInput from './StarPointInput';
import PerformancePointPicker from './PerformancePointPicker';
import { useAppAuth } from '@/lib/AppAuthContext';

const TODAY = new Date().toISOString().split('T')[0];
const MAX_NOTE_WORDS = 200;

const EMPTY_FORM = {
  student_name: '',
  course_category_id: '',
  course_name: '',
  month: '',
  class_code: '',
  tutor_id: '',
  tutor_name: '',
  tutor_photo: '',
  tutor_telegram: '',
  point: 0,
  project_link: '',
  module_topic: '',
  key_result: '',
  new_skills: '',
  presence: '',
  involvement_difficulty: '',
  task_completion: '',
  tutor_note: '',
  record_date: TODAY,
  record_month: new Date().getMonth() + 1,
  record_year: new Date().getFullYear(),
};

function isValidProjectUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes('.')
    );
  } catch {
    return false;
  }
}

const resolveTaskStudentCount = (task) => {
  const count = Number(task?.student_count ?? task?.students_count ?? 1);
  return Number.isFinite(count) && count > 1 ? Math.floor(count) : 1;
};

export default function FeedbackFormDialog({ open, onOpenChange, editing, processTask, onSaved }) {
  const { currentUser } = useAppAuth();
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const initializedRef = useRef(false);

  // Master data
  const [tutors, setTutors] = useState([]);
  const [courses, setCourses] = useState([]);
  const [modules, setModules] = useState([]);
  const [perfCategories, setPerfCategories] = useState([]);
  const [classHistoryRecords, setClassHistoryRecords] = useState([]);

  // Group progress & Smart Roster state
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const [evaluatedNamesInSession, setEvaluatedNamesInSession] = useState([]);

  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      savingRef.current = false;
      return;
    }
    Promise.all([
      supabase.from('CustomUser').select('id, full_name, role, photo_url, telegram_account, is_active').in('role', ['Tutor', 'Team Leader']),
      supabase.from('CourseCategory').select('id, name, is_active'),
      supabase.from('ModuleCategory').select('id, course_name, month, module_topic, key_result, new_skills'),
      supabase.from('StudentPerformanceCategory').select('id, aspect_title, max_point, point_1_description, point_2_description, point_3_description, point_4_description, point_5_description, is_active, order_index').order('order_index', { ascending: true }),
    ]).then(([usersRes, catsRes, modsRes, perfsRes]) => {
      setTutors((usersRes.data || []).filter(u => u.is_active !== false));
      setCourses((catsRes.data || []).filter(c => c.is_active !== false));
      setModules(modsRes.data || []);
      setPerfCategories((perfsRes.data || []).filter(p => p.is_active !== false));
    });
  }, [open]);

  // Tarik riwayat kelas HANYA untuk class_code yang sedang aktif
  useEffect(() => {
    const code = (form.class_code || processTask?.class_code || processTask?.class_name || '').trim();
    if (!open || !code) {
      setClassHistoryRecords([]);
      return;
    }
    supabase
      .from('FeedbackRecord')
      .select('student_name, class_code, month, task_id, record_date')
      .ilike('class_code', code)
      .limit(50)
      .then(({ data }) => {
        const list = data || [];
        setClassHistoryRecords(list);

        if (processTask?.id) {
          const uniqueDoneStudents = new Set(
            list
              .filter((r) => r.task_id && String(r.task_id) === String(processTask.id) && r.student_name)
              .map((r) => r.student_name.trim().toLowerCase())
          );
          const dbCompleted = Number(processTask.completed_count) || 0;
          setSessionDoneCount((prev) => Math.max(prev, dbCompleted, uniqueDoneStudents.size));
        }
      })
      .catch(() => setClassHistoryRecords([]));
  }, [open, form.class_code, processTask?.id, processTask?.class_code, processTask?.class_name, processTask?.completed_count]);

  const resolveMatchedCourse = (rawCourseName, classCodeStr) => {
    const cleanRaw = (rawCourseName || '').trim();
    if (!courses.length) return cleanRaw;

    const target = cleanRaw.toLowerCase();
    if (target) {
      const exact = courses.find(c => c.name?.toLowerCase().trim() === target);
      if (exact) return exact.name;
      const partial = courses.find(
        c => target.includes(c.name?.toLowerCase().trim()) || c.name?.toLowerCase().trim().includes(target)
      );
      if (partial) return partial.name;
      return cleanRaw;
    }

    const code = (classCodeStr || '').toUpperCase();
    if (/\bVP\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('visual'))?.name || '';
    if (/\bPS\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('python start'))?.name || '';
    if (/\bPP\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('python pro'))?.name || '';
    if (/\bGDJ\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('graphic design junior'))?.name || '';
    if (/\bGD\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('graphic'))?.name || '';
    if (/\bWD\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('web'))?.name || '';
    if (/\bRB\b/.test(code)) return courses.find(c => c.name?.toLowerCase().includes('roblox'))?.name || '';
    return '';
  };

  const resolveMonthNumber = (task, classCodeStr) => {
    if (!task) return '';

    if (task.month !== undefined && task.month !== null && String(task.month).trim() !== '') {
      const parsedMonth = parseInt(String(task.month).replace(/\D/g, ''), 10);
      if (!isNaN(parsedMonth) && parsedMonth > 0) return parsedMonth;
    }

    const directLesson = Number(task.lesson_number);
    if (!isNaN(directLesson) && directLesson > 0) {
      return Math.ceil(directLesson / 4);
    }

    const textToScan = `${task.notes || ''} ${task.class_name || ''}`;
    const match = textToScan.match(/lesson\s*#?\s*(\d+)/i);
    if (match) {
      const lessonNum = parseInt(match[1], 10);
      if (!isNaN(lessonNum) && lessonNum > 0) {
        return Math.ceil(lessonNum / 4);
      }
    }

    const code = (classCodeStr || '').toLowerCase().trim();
    if (code && classHistoryRecords.length > 0) {
      const pastMonths = new Set(
        classHistoryRecords
          .filter(r => (r.class_code || '').toLowerCase().trim() === code && Number(r.month) > 0)
          .map(r => Number(r.month))
      );
      return pastMonths.size + 1;
    }

    return 1;
  };

  // Inisialisasi form 1x saat modal dibuka
  useEffect(() => {
    if (!open || initializedRef.current) return;
    initializedRef.current = true;

    if (editing) {
      const norm = { ...EMPTY_FORM, ...editing };
      if (norm.course_name && norm.course_category_id !== norm.course_name) {
        norm.course_category_id = norm.course_name;
      }
      setForm(norm);
      setSessionDoneCount(0);
      setEvaluatedNamesInSession([]);
    } else if (processTask) {
      const resolvedClassCode = String(processTask.class_code || processTask.class_name || '').trim();
      const matchedCourse = resolveMatchedCourse(processTask.course_name, resolvedClassCode);
      const resolvedMonth = resolveMonthNumber(processTask, resolvedClassCode);

      setForm({
        ...EMPTY_FORM,
        student_name: '',
        class_code: resolvedClassCode,
        course_category_id: matchedCourse,
        course_name: matchedCourse,
        month: resolvedMonth || '',
        tutor_id: currentUser?.id || processTask.tutor_id || '',
        tutor_name: currentUser?.full_name || processTask.tutor_name || '',
        tutor_photo: currentUser?.photo_url || '',
        tutor_telegram: currentUser?.telegram_account || '',
      });
      setSessionDoneCount(Number(processTask.completed_count) || 0);
      setEvaluatedNamesInSession([]);
    } else {
      setForm({
        ...EMPTY_FORM,
        tutor_id: currentUser?.id || '',
        tutor_name: currentUser?.full_name || '',
        tutor_photo: currentUser?.photo_url || '',
        tutor_telegram: currentUser?.telegram_account || '',
      });
      setSessionDoneCount(0);
      setEvaluatedNamesInSession([]);
    }
  }, [open, editing, processTask, currentUser]);

  // Sinkronkan course & module topic otomatis begitu master data selesai di-load tanpa mereset student_name
  useEffect(() => {
    if (!open || editing || !processTask || courses.length === 0) return;

    const resolvedClassCode = String(processTask.class_code || processTask.class_name || '').trim();
    const matchedCourse = resolveMatchedCourse(processTask.course_name, resolvedClassCode);
    const resolvedMonth = resolveMonthNumber(processTask, resolvedClassCode);

    setForm((prev) => {
      const activeCourse = prev.course_category_id || matchedCourse;
      const activeMonth = prev.month || resolvedMonth || '';
      const mod = modules.find(
        (m) =>
          m.course_name?.toLowerCase().trim() === String(activeCourse).toLowerCase().trim() &&
          Number(m.month) === Number(activeMonth)
      );

      return {
        ...prev,
        course_category_id: activeCourse,
        course_name: activeCourse,
        month: activeMonth,
        module_topic: prev.module_topic || mod?.module_topic || '',
        key_result: prev.key_result || mod?.key_result || '',
        new_skills: prev.new_skills || mod?.new_skills || '',
      };
    });
  }, [open, editing, processTask, courses, modules]);

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }));

  const handleCourseChange = (courseName) => {
    setForm(f => ({
      ...f,
      course_category_id: courseName,
      course_name: courseName,
      month: '',
      module_topic: '',
      key_result: '',
      new_skills: '',
    }));
  };

  const handleTutorChange = (id) => {
    const t = tutors.find(u => u.id === id);
    if (t) setForm(f => ({ ...f, tutor_id: id, tutor_name: t.full_name, tutor_photo: t.photo_url || '', tutor_telegram: t.telegram_account || '' }));
  };

  const displayedCourses = useMemo(() => {
    const list = [...courses];
    if (
      form.course_category_id &&
      !list.some(c => c.name?.toLowerCase().trim() === form.course_category_id.toLowerCase().trim())
    ) {
      list.unshift({ id: 'prefilled-course', name: form.course_category_id });
    }
    return list;
  }, [courses, form.course_category_id]);

  const courseModules = modules.filter(
    m => m.course_name?.toLowerCase().trim() === (form.course_category_id || '').toLowerCase().trim()
  );

  const availableMonths = useMemo(() => {
    const monthSet = new Set(courseModules.map(m => Number(m.month)).filter(Boolean));
    if (form.month && Number(form.month) > 0) {
      monthSet.add(Number(form.month));
    }
    return [...monthSet].sort((a, b) => a - b);
  }, [courseModules, form.month]);

  const moduleTopics = [...new Set(courseModules.map(m => m.module_topic).filter(Boolean))];
  const keyResults = [...new Set(courseModules.map(m => m.key_result).filter(Boolean))];
  const newSkillsList = [...new Set(courseModules.map(m => m.new_skills).filter(Boolean))];

  const handleMonthChange = (monthNum) => {
    const mod = courseModules.find(m => Number(m.month) === Number(monthNum));
    setForm(f => ({
      ...f,
      month: monthNum,
      module_topic: mod?.module_topic || '',
      key_result: mod?.key_result || '',
      new_skills: mod?.new_skills || '',
    }));
  };

  const smartRoster = useMemo(() => {
    const code = (form.class_code || '').toLowerCase().trim();
    if (!code) return [];

    const matchingRecords = classHistoryRecords.filter(
      r => (r.class_code || '').toLowerCase().trim() === code && r.student_name?.trim()
    );

    const uniqueMap = new Map();
    matchingRecords.forEach((r) => {
      const rawName = r.student_name.trim();
      const key = rawName.toLowerCase();
      const isDoneForThisTask =
        (processTask?.id && String(r.task_id) === String(processTask.id)) ||
        evaluatedNamesInSession.includes(key) ||
        (Number(form.month) > 0 && Number(r.month) === Number(form.month));

      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, { name: rawName, done: isDoneForThisTask });
      } else if (isDoneForThisTask) {
        uniqueMap.get(key).done = true;
      }
    });

    evaluatedNamesInSession.forEach((key) => {
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, {
          name: key.replace(/\b\w/g, (l) => l.toUpperCase()),
          done: true,
        });
      }
    });

    return Array.from(uniqueMap.values());
  }, [classHistoryRecords, form.class_code, form.month, processTask?.id, evaluatedNamesInSession]);

  // Cegah nama murid yang sama disubmit 2x untuk kelas & bulan yang sama
  const isDuplicateStudentInSession = useMemo(() => {
    if (editing) return false;
    const candidate = (form.student_name || '').trim().toLowerCase();
    if (!candidate) return false;
    if (evaluatedNamesInSession.includes(candidate)) return true;

    const code = (form.class_code || '').trim().toLowerCase();
    const targetMonth = Number(form.month);
    if (!code || !targetMonth) return false;

    return classHistoryRecords.some(
      (r) =>
        (r.class_code || '').trim().toLowerCase() === code &&
        Number(r.month) === targetMonth &&
        (r.student_name || '').trim().toLowerCase() === candidate
    );
  }, [editing, form.student_name, form.class_code, form.month, evaluatedNamesInSession, classHistoryRecords]);

  const courseSelected = !!form.course_category_id;
  const projectLinkTrimmed = (form.project_link || '').trim();
  const projectUrlValid = isValidProjectUrl(projectLinkTrimmed);
  const showProjectUrlWarning = projectLinkTrimmed.length > 0 && !projectUrlValid;

  const requiredComplete =
    !!form.student_name?.trim() &&
    !isDuplicateStudentInSession &&
    !!form.course_category_id &&
    !!form.month &&
    !!form.class_code?.trim() &&
    !!form.tutor_id &&
    Number(form.point) > 0 &&
    projectUrlValid &&
    !!form.presence &&
    !!form.involvement_difficulty &&
    !!form.task_completion;

  const totalTargetStudents = processTask ? resolveTaskStudentCount(processTask) : 1;
  const remainingStudentsAfterThis = processTask
    ? Math.max(totalTargetStudents - (sessionDoneCount + 1), 0)
    : 0;

  const noteWordCount = useMemo(() => {
    if (!form.tutor_note || form.tutor_note.trim() === '') return 0;
    return form.tutor_note.trim().split(/\s+/).length;
  }, [form.tutor_note]);

  const handleTutorNoteChange = (e) => {
    const val = e.target.value;
    const trimmed = val.trim();
    if (!trimmed) {
      set('tutor_note', val);
      return;
    }
    const words = trimmed.split(/\s+/);
    if (words.length <= MAX_NOTE_WORDS) {
      set('tutor_note', val);
    } else {
      const capped = words.slice(0, MAX_NOTE_WORDS).join(' ');
      set('tutor_note', capped);
      toast.warning(`Maximum ${MAX_NOTE_WORDS} words allowed for Tutor's Note`);
    }
  };

  const syncAssignmentProgress = async (targetTask, nextDoneCount, targetTotal, actionAt, actionBy) => {
    const isAllDone = nextDoneCount >= targetTotal;
    const updateFields = {
      completed_count: nextDoneCount,
      status: isAllDone ? 'completed' : 'in_progress',
      is_done: isAllDone ? 1 : 0,
      completed_by_name: isAllDone ? actionBy : null,
      completed_at: isAllDone ? actionAt : null,
      completed_date: isAllDone ? actionAt : null,
      updated_date: actionAt,
    };

    let updateQuery = supabase.from('WeeklyFeedbackAssignment').update(updateFields);
    if (targetTask.id) {
      updateQuery = updateQuery.eq('id', targetTask.id);
    } else {
      if (targetTask.class_name) updateQuery = updateQuery.eq('class_name', targetTask.class_name);
      if (targetTask.tutor_id) updateQuery = updateQuery.eq('tutor_id', targetTask.tutor_id);
      if (targetTask.week_start_date) {
        updateQuery = updateQuery.like('week_start_date', `${String(targetTask.week_start_date).slice(0, 10)}%`);
      }
    }

    const { error } = await updateQuery;
    if (error) {
      console.error('Failed to update WeeklyFeedbackAssignment progress:', error.message);
    }
    return isAllDone;
  };

  const handleSave = async (keepOpenForNext = false) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);

    const dateParts = (form.record_date || TODAY).split('-');
    const studentName = form.student_name.trim() || 'Student';
    const actionAt = new Date().toISOString();
    const actionBy = currentUser?.full_name || currentUser?.name || 'Tutor';

    const bakePerf = (val) => {
      if (!val || !val.includes('::')) return val;
      const parts = val.split('::');
      const aspectKey = parts[0];
      const pointNum = parseInt(parts[1]);
      const aspect = perfCategories.find(a => a.aspect_title === aspectKey || a.id === aspectKey);
      const template = aspect?.[`point_${pointNum}_description`];
      if (!template) return val;
      const baked = template.replace(/\(Student Name\)/gi, studentName).replace(/\[Student Name\]/gi, studentName);
      return `${aspect.aspect_title}::${pointNum}::${baked}`;
    };

    const saveForm = {
      ...form,
      student_name: studentName,
      project_link: projectLinkTrimmed,
      presence: bakePerf(form.presence),
      involvement_difficulty: bakePerf(form.involvement_difficulty),
      task_completion: bakePerf(form.task_completion),
      record_month: dateParts[1] ? parseInt(dateParts[1]) : new Date().getMonth() + 1,
      record_year: dateParts[0] ? parseInt(dateParts[0]) : new Date().getFullYear(),
      ...(processTask?.id ? { task_id: String(processTask.id) } : {}),
      ...(editing ? {} : {
        created_by_name: currentUser?.full_name || '',
        created_by_role: currentUser?.role || '',
      }),
    };

    try {
      if (editing) {
        if (!editing.id || String(editing.id).trim() === '') {
          throw new Error('Record ID is missing; cannot update safely without overwriting other records.');
        }
        const { id: _ignoreId, created_date: _ignoreCreated, ...updatePayload } = saveForm;
        const { error } = await supabase
          .from('FeedbackRecord')
          .update({
            ...updatePayload,
            updated_date: actionAt,
          })
          .eq('id', editing.id);
        if (error) throw error;
        savingRef.current = false;
        setSaving(false);
        onSaved();
        return;
      }

      const { id: _newIgnoreId, ...insertPayload } = saveForm;
      const { error } = await supabase.from('FeedbackRecord').insert([{
        ...insertPayload,
        created_date: actionAt,
        updated_date: actionAt,
      }]);
      if (error) throw error;

      // Update WeeklyFeedbackAssignment progress (x/n)
      if (processTask) {
        const newDoneCount = Math.min(sessionDoneCount + 1, totalTargetStudents);
        const isAllDone = await syncAssignmentProgress(
          processTask,
          newDoneCount,
          totalTargetStudents,
          actionAt,
          actionBy
        );

        if (keepOpenForNext && !isAllDone) {
          setSessionDoneCount(newDoneCount);
          setEvaluatedNamesInSession((prev) => [...new Set([...prev, studentName.toLowerCase()])]);
          setClassHistoryRecords((prev) => [saveForm, ...prev]);

          setForm((prev) => ({
            ...prev,
            student_name: '',
            point: 0,
            project_link: '',
            presence: '',
            involvement_difficulty: '',
            task_completion: '',
            tutor_note: '',
          }));

          toast.success(`Saved ${studentName}! (${newDoneCount}/${totalTargetStudents} done)`, {
            description: 'Course & module kept. Enter the next student below.',
          });
          savingRef.current = false;
          setSaving(false);
          return;
        }
      } else if (saveForm.class_code && saveForm.tutor_id) {
        const { data: activeTasks } = await supabase
          .from('WeeklyFeedbackAssignment')
          .select('*')
          .eq('tutor_id', saveForm.tutor_id)
          .ilike('class_name', saveForm.class_code)
          .neq('status', 'completed')
          .neq('status', 'rescheduled')
          .limit(1);

        if (activeTasks && activeTasks.length > 0) {
          const matchedTask = activeTasks[0];
          const taskTotal = resolveTaskStudentCount(matchedTask);
          const nextCount = Math.min((Number(matchedTask.completed_count) || 0) + 1, taskTotal);
          await syncAssignmentProgress(matchedTask, nextCount, taskTotal, actionAt, actionBy);
        }
      }

      savingRef.current = false;
      setSaving(false);
      onSaved();
    } catch (err) {
      console.error('Error saving feedback:', err);
      toast.error('Failed to save feedback: ' + (err.message || 'An unexpected error occurred'));
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSubmitClick = (e, keepOpenForNext = false) => {
    e.preventDefault();
    if (savingRef.current || saving) return;

    if (isDuplicateStudentInSession) {
      toast.error('Duplicate Student Name', {
        description: `Feedback for "${form.student_name.trim()}" in ${form.class_code} (Month ${form.month}) has already been submitted. Please enter a different student name.`,
      });
      return;
    }
    if (!projectUrlValid) {
      toast.error('Invalid Project URL', {
        description: 'Project Link must be a valid URL starting with https:// or http:// (cannot be "-" or plain text).',
      });
      return;
    }
    if (!requiredComplete) {
      toast.error('Incomplete Form', {
        description: 'Please ensure Student Name, Course, Month, Class Code, Rating Star, Project Link (valid URL), Presence, Involvement, & Task Completion are filled in.',
      });
      return;
    }
    handleSave(keepOpenForNext);
  };

  const isTutorRole = ['Tutor', 'Team Leader'].includes(currentUser?.role);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? 'Edit Feedback' : processTask ? 'Process Monthly Student Feedback' : 'Add Student Feedback'}
          </DialogTitle>
        </DialogHeader>

        {processTask && (
          <div className="bg-primary/10 border border-primary/25 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                {totalTargetStudents > 1 ? (
                  <Users className="w-4 h-4 text-primary" />
                ) : (
                  <User className="w-4 h-4 text-primary" />
                )}
                <span>{processTask.class_name || processTask.class_code}</span>
                <span className="px-2 py-0.5 rounded-full bg-background/80 border border-border text-[10px]">
                  {totalTargetStudents > 1 ? `Group (${totalTargetStudents} Kids)` : 'Private (1 Kid)'}
                </span>
              </div>
              {processTask.notes && (
                <div className="text-muted-foreground">{processTask.notes}</div>
              )}
            </div>
            <div className="text-right">
              <span className="px-2.5 py-1 rounded-lg bg-primary text-primary-foreground font-semibold">
                Progress: {sessionDoneCount} / {totalTargetStudents}
              </span>
            </div>
          </div>
        )}

        <div className="space-y-4 pt-2">
          <Field label="Record Date">
            <Input
              type="date"
              value={form.record_date || TODAY}
              onChange={e => set('record_date', e.target.value)}
              className="bg-muted border-border"
            />
          </Field>

          <Field label="Student Name *">
            <Input 
              value={form.student_name} 
              onChange={e => set('student_name', e.target.value)} 
              placeholder="Enter student name or pick from class roster below..." 
              className={`bg-muted ${isDuplicateStudentInSession ? 'border-destructive focus-visible:ring-destructive' : 'border-border'}`}
            />
            {isDuplicateStudentInSession && (
              <p className="text-xs text-destructive flex items-center gap-1.5 mt-1 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  "{form.student_name.trim()}" already has feedback for {form.class_code} (Month {form.month}). Please enter the next student's name.
                </span>
              </p>
            )}
            {smartRoster.length > 0 && (
              <div className="pt-1.5 space-y-1.5">
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-chart-3" />
                  <span>Smart Roster ({form.class_code}) — click an unselected student:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {smartRoster.map((st) => {
                    const isSelected = form.student_name.trim().toLowerCase() === st.name.toLowerCase();
                    return (
                      <button
                        key={st.name}
                        type="button"
                        disabled={st.done}
                        onClick={() => !st.done && set('student_name', st.name)}
                        title={st.done ? 'Already submitted for this month' : `Select ${st.name}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-all ${
                          st.done
                            ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30 opacity-70 cursor-not-allowed'
                            : isSelected
                            ? 'bg-primary text-primary-foreground border-primary font-medium'
                            : 'bg-secondary/60 text-foreground border-border hover:bg-secondary cursor-pointer'
                        }`}
                      >
                        {st.done && <CheckCircle2 className="w-3 h-3 text-emerald-500" />}
                        <span>{st.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Field>

          <Field label="Course Name *">
            <Select value={form.course_category_id} onValueChange={handleCourseChange}>
              <SelectTrigger className="bg-muted border-border"><SelectValue placeholder="Select course..." /></SelectTrigger>
              <SelectContent className="bg-card border-border">
                {displayedCourses.map(c => <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Month *">
            <Select value={form.month ? String(form.month) : ''} onValueChange={v => handleMonthChange(Number(v))} disabled={!courseSelected}>
              <SelectTrigger className="bg-muted border-border disabled:opacity-50"><SelectValue placeholder={courseSelected ? 'Select month...' : 'Select course first'} /></SelectTrigger>
              <SelectContent className="bg-card border-border">
                {availableMonths.map(m => <SelectItem key={m} value={String(m)}>Month {m}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Class Code *">
            <Input 
              value={form.class_code} 
              onChange={e => set('class_code', e.target.value)} 
              placeholder="Enter class code..." 
              className="bg-muted border-border" 
            />
          </Field>

          <Field label="Tutor Name *">
            {isTutorRole ? (
              <Input
                value={form.tutor_name || currentUser?.full_name || ''}
                disabled
                className="bg-muted/60 border-border font-medium text-foreground cursor-not-allowed opacity-80"
              />
            ) : (
              <Select value={form.tutor_id} onValueChange={handleTutorChange}>
                <SelectTrigger className="bg-muted border-border"><SelectValue placeholder="Select tutor..." /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {tutors.map(t => <SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </Field>

          <Field label="Point (0 – 5) *">
            <StarPointInput key={`point-${sessionDoneCount}`} value={form.point} onChange={v => set('point', v)} />
          </Field>

          <Field label="Project (Link) *">
            <Input
              type="url"
              value={form.project_link}
              onChange={e => set('project_link', e.target.value)}
              placeholder="https://scratch.mit.edu/projects/..."
              required
              className={`bg-muted ${showProjectUrlWarning ? 'border-destructive focus-visible:ring-destructive' : 'border-border'}`}
            />
            {showProjectUrlWarning && (
              <p className="text-xs text-destructive flex items-center gap-1.5 mt-1 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Project must be a valid URL starting with https:// or http:// (cannot be "-" or plain text).</span>
              </p>
            )}
          </Field>

          <Field label="Module Topic">
            {!courseSelected ? (
              <div className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-muted-foreground opacity-50">Select course first</div>
            ) : (
              <div className="space-y-1.5">
                {moduleTopics.length === 0 ? (
                  <div className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-muted-foreground italic">No module topics available</div>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2">
                    {moduleTopics.map((t, i) => (
                      <label key={i} className={`flex items-start gap-3 rounded-lg px-3 py-2 cursor-pointer transition-all ${form.module_topic === t ? 'bg-primary/10 border border-primary/30' : 'hover:bg-muted'}`}>
                        <input type="radio" name="module_topic" checked={form.module_topic === t} onChange={() => set('module_topic', t)} className="hidden" />
                        <div className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 mt-0.5 ${form.module_topic === t ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                        <span className="text-sm text-foreground leading-relaxed">{t}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Field>

          <Field label="Key Result">
            {!courseSelected ? (
              <div className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-muted-foreground opacity-50">Select course first</div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2">
                {keyResults.length === 0 ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground italic">No key results available</div>
                ) : keyResults.map((r, i) => (
                  <label key={i} className={`flex items-start gap-3 rounded-lg px-3 py-2 cursor-pointer transition-all ${form.key_result === r ? 'bg-primary/10 border border-primary/30' : 'hover:bg-muted'}`}>
                    <input type="radio" name="key_result" checked={form.key_result === r} onChange={() => set('key_result', r)} className="hidden" />
                    <div className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 mt-0.5 ${form.key_result === r ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                    <span className="text-sm text-foreground leading-relaxed">{r}</span>
                  </label>
                ))}
              </div>
            )}
          </Field>

          <Field label="Abilities / Skills Acquired">
            {!courseSelected ? (
              <div className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-muted-foreground opacity-50">Select course first</div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2">
                {newSkillsList.length === 0 ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground italic">No skills available</div>
                ) : newSkillsList.map((s, i) => (
                  <label key={i} className={`flex items-start gap-3 rounded-lg px-3 py-2 cursor-pointer transition-all ${form.new_skills === s ? 'bg-primary/10 border border-primary/30' : 'hover:bg-muted'}`}>
                    <input type="radio" name="new_skills" checked={form.new_skills === s} onChange={() => set('new_skills', s)} className="hidden" />
                    <div className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 mt-0.5 ${form.new_skills === s ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                    <span className="text-sm text-foreground leading-relaxed">{s}</span>
                  </label>
                ))}
              </div>
            )}
          </Field>

          <PerformancePointPicker
            key={`presence-${sessionDoneCount}`}
            label="Presence *"
            aspect={perfCategories.find(p => p.aspect_title?.toLowerCase().includes('presence'))}
            value={form.presence}
            onChange={v => set('presence', v)}
          />

          <PerformancePointPicker
            key={`involvement-${sessionDoneCount}`}
            label="Involvement and Difficulty *"
            aspect={perfCategories.find(p => p.aspect_title?.toLowerCase().includes('involvement'))}
            value={form.involvement_difficulty}
            onChange={v => set('involvement_difficulty', v)}
          />

          <PerformancePointPicker
            key={`task-${sessionDoneCount}`}
            label="Task Completion *"
            aspect={perfCategories.find(p => p.aspect_title?.toLowerCase().includes('task'))}
            value={form.task_completion}
            onChange={v => set('task_completion', v)}
          />

          <Field label={`Tutor's Note (Max ${MAX_NOTE_WORDS} words)`}>
            <textarea
              value={form.tutor_note || ''}
              onChange={handleTutorNoteChange}
              placeholder={`Write tutor's notes here (maximum ${MAX_NOTE_WORDS} words)...`}
              className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground resize-none"
              style={{ minHeight: '80px', height: 'auto' }}
              onInput={e => { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }}
              rows={3}
            />
            <div className="flex justify-between items-center mt-1">
              <p className="text-xs text-muted-foreground">
                Maximum {MAX_NOTE_WORDS} words (recommended 300–500 characters so it fits neatly on Page 2 of the PDF).
              </p>
              <p className={`text-xs font-medium ${
                noteWordCount >= MAX_NOTE_WORDS
                  ? 'text-destructive font-semibold'
                  : noteWordCount >= 180
                  ? 'text-amber-500'
                  : 'text-muted-foreground'
              }`}>
                {noteWordCount} / {MAX_NOTE_WORDS} words
              </p>
            </div>
          </Field>

          <div className="flex flex-col items-end gap-2 pt-2 pb-4">
            {!requiredComplete && !isDuplicateStudentInSession && (
              <p className="text-xs text-amber-600 text-right font-medium">
                ⚠️ Please complete all required fields (*) including Student Name, Course, Month, Class Code, Rating Star, Project Link (valid URL), Presence, Involvement, & Task.
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2.5 w-full sm:w-auto">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)} 
                className="border-border flex-1 sm:flex-initial"
              >
                Cancel
              </Button>

              {processTask && !editing && remainingStudentsAfterThis > 0 && (
                <Button
                  type="button"
                  onClick={(e) => handleSubmitClick(e, true)}
                  disabled={saving || isDuplicateStudentInSession}
                  className={`flex-1 sm:flex-initial font-semibold gap-1.5 transition-all ${
                    requiredComplete
                      ? 'bg-chart-3 hover:bg-chart-3/90 text-white'
                      : 'bg-muted-foreground/30 text-muted-foreground cursor-pointer'
                  }`}
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                  Save & Next Student ({remainingStudentsAfterThis} left)
                </Button>
              )}

              <Button 
                type="button"
                onClick={(e) => handleSubmitClick(e, false)} 
                disabled={saving || isDuplicateStudentInSession} 
                className={`flex-1 sm:flex-initial font-semibold transition-all ${
                  requiredComplete ? 'bg-primary hover:bg-primary/90 text-white' : 'bg-muted-foreground/30 text-muted-foreground cursor-pointer'
                }`}
              >
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {editing
                  ? 'Update'
                  : processTask
                  ? remainingStudentsAfterThis === 0
                    ? 'Save & Complete Class'
                    : 'Save & Close'
                  : 'Create'}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm text-foreground/80">{label}</Label>
      {children}
    </div>
  );
}