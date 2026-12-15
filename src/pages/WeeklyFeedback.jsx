import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Plus,
  Search,
  Download,
  Upload,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Trash2,
  Check,
  RotateCcw,
  Filter,
  CheckCircle2,
  CalendarClock,
  AlertTriangle,
  Calendar,
} from 'lucide-react';
import { toast } from 'sonner';

import AssignmentFormDialog from '@/components/weekly-feedback/AssignmentFormDialog';
import ImportWeeklyFeedbackDialog from '@/components/weekly-feedback/ImportWeeklyFeedbackDialog';
import WeeklyFeedbackStats from '@/components/weekly-feedback/WeeklyFeedbackStats';
import ExportDialog from '@/components/export/ExportDialog';
import DeleteConfirmDialog from '@/components/ui/DeleteConfirmDialog';
import Pagination from '@/components/ui/pagination';
import { assignmentStatus, fmtDate, FEEDBACK_STATUS_META, weekBounds } from '@/lib/workflowUtils';

const ITEMS_PER_PAGE = 6;

const ASSIGNMENT_COLUMNS =
  'id, week_start_date, week_end_date, class_name, class_code, student_name, course_name, tutor_id, tutor_name, student_count, lesson_number, month, status, is_done, notes, completed_by_name, completed_at, completed_date, created_date';

const classKeyOf = (item) => item.class_name || item.class_code || item.student_name || '';

const getRowKey = (item, idx = 0) =>
  item?.id || `${item?.class_name || ''}_${item?.tutor_name || ''}_${item?.week_start_date || ''}_${idx}`;

const isSameAssignment = (a, b) => {
  if (!a || !b) return false;
  if (a.id && b.id) return String(a.id) === String(b.id);
  return (
    (a.class_name || '') === (b.class_name || '') &&
    (a.tutor_name || '') === (b.tutor_name || '') &&
    (a.week_start_date || '') === (b.week_start_date || '') &&
    (a.notes || '') === (b.notes || '')
  );
};

const applyRowFilter = (query, item) => {
  if (item?.id) return query.eq('id', item.id);
  let q = query;
  if (item?.class_name) q = q.eq('class_name', item.class_name);
  if (item?.tutor_name) q = q.eq('tutor_name', item.tutor_name);
  if (item?.week_start_date) q = q.eq('week_start_date', item.week_start_date);
  if (item?.notes) q = q.eq('notes', item.notes);
  return q;
};

const isPastWeekDeadline = (item, nowMs = Date.now()) => {
  const endStr = item?.week_end_date ? String(item.week_end_date).slice(0, 10) : null;
  if (!endStr) return false;
  const deadlineMs = new Date(`${endStr}T23:59:59`).getTime();
  return !Number.isNaN(deadlineMs) && nowMs > deadlineMs;
};

const buildMonthOptions = () => {
  const options = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    options.push({ value, label });
  }
  return options;
};

const getCurrentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const getMonthDateBounds = (monthKey) => {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
};

export default function WeeklyFeedback() {
  const { currentUser, hasPermission } = useAppAuth();
  const [items, setItems] = useState([]);
  const [classes, setClasses] = useState([]);
  const [tutors, setTutors] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);

  const canManage = hasPermission('weekly_feedback');
  const isTutorOnly = currentUser?.role === 'Tutor';

  const monthOptions = useMemo(() => buildMonthOptions(), []);
  const [selectedMonth, setSelectedMonth] = useState(() => (isTutorOnly ? getCurrentMonthKey() : ''));
  const [week, setWeek] = useState('all');

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [tutor, setTutor] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [templateLoading, setTemplateLoading] = useState(false);

  useEffect(() => {
    if (!currentUser?.id || isTutorOnly) return;
    supabase
      .from('CustomUser')
      .select('id, full_name, role, is_active')
      .in('role', ['Tutor', 'Team Leader'])
      .order('full_name', { ascending: true })
      .then(({ data }) => {
        if (data) setTutors(data.filter((u) => u.is_active !== false));
      });
  }, [currentUser?.id, isTutorOnly]);

  const hasActiveSelection = useMemo(() => {
    if (isTutorOnly) return true;
    return Boolean(selectedMonth) || tutor !== 'all' || search.trim().length > 0;
  }, [isTutorOnly, selectedMonth, tutor, search]);

  const loadAssignments = async () => {
    if (!currentUser?.id) return;

    if (!hasActiveSelection) {
      setItems([]);
      setClasses([]);
      setCourses([]);
      return;
    }

    setLoading(true);
    try {
      let query = supabase
        .from('WeeklyFeedbackAssignment')
        .select(ASSIGNMENT_COLUMNS)
        .order('week_start_date', { ascending: false })
        .order('created_date', { ascending: false });

      if (isTutorOnly) {
        query = query.eq('tutor_id', currentUser.id);
      } else if (tutor !== 'all') {
        query = query.eq('tutor_id', tutor);
      }

      if (selectedMonth && selectedMonth !== 'all') {
        const { start, end } = getMonthDateBounds(selectedMonth);
        query = query.gte('week_start_date', start).lte('week_start_date', end);
      } else {
        query = query.limit(300);
      }

      const { data: fetchedAssignmentsRaw, error: assignErr } = await query;

      if (assignErr) {
        console.warn('WeeklyFeedbackAssignment fetch warning:', assignErr.message);
      }

      const fetchedAssignments = fetchedAssignmentsRaw || [];
      setItems(fetchedAssignments);

      const uniqueClassesList = [...new Set(fetchedAssignments.map(classKeyOf).filter(Boolean))];
      const uniqueCoursesList = [...new Set(fetchedAssignments.map((i) => i.course_name).filter(Boolean))];
      setClasses(uniqueClassesList);
      setCourses(uniqueCoursesList);

      const availableWeeks = [
        ...new Set(fetchedAssignments.map((i) => i.week_start_date?.slice(0, 10)).filter(Boolean)),
      ];
      if (week !== 'all' && !availableWeeks.includes(week)) {
        setWeek('all');
      }
    } catch (err) {
      console.error('Error loading monthly feedback:', err);
      toast.error('Could not load monthly student feedback', { description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser?.id) return;
    if (isTutorOnly && !selectedMonth) {
      setSelectedMonth(getCurrentMonthKey());
      return;
    }
    const timer = setTimeout(() => {
      loadAssignments();
    }, search.trim() && !selectedMonth && tutor === 'all' ? 300 : 0);
    return () => clearTimeout(timer);
  }, [currentUser?.id, isTutorOnly, selectedMonth, tutor, search]);

  const periodOptions = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      const start = item.week_start_date?.slice(0, 10);
      if (!start) return;
      if (!map.has(start)) {
        map.set(start, {
          start,
          end: item.week_end_date?.slice(0, 10) || '',
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
  }, [items]);

  const usedClasses = useMemo(() => [...new Set(items.map(classKeyOf).filter(Boolean))].sort(), [items]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (week !== 'all' && item.week_start_date?.slice(0, 10) !== week) return false;
      if (classFilter !== 'all' && classKeyOf(item) !== classFilter) return false;
      if (!isTutorOnly && tutor !== 'all' && item.tutor_id !== tutor) return false;
      if (status !== 'all' && assignmentStatus(item) !== status) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const haystack = `${item.class_name || ''} ${item.class_code || ''} ${item.course_name || ''} ${item.tutor_name || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, week, classFilter, tutor, status, search, isTutorOnly]);

  const statusPercentages = useMemo(() => {
    const total = filtered.length;
    if (total === 0) {
      return {
        total: 0,
        doneCount: 0,
        rescheduleCount: 0,
        overdueCount: 0,
        donePct: 0,
        reschedulePct: 0,
        overduePct: 0,
      };
    }

    let doneCount = 0;
    let rescheduleCount = 0;
    let overdueCount = 0;

    filtered.forEach((item) => {
      const st = String(assignmentStatus(item) || '').toLowerCase();
      if (st === 'completed' || st === 'done_overdue' || item?.is_done === true) {
        doneCount += 1;
      } else if (st === 'rescheduled') {
        rescheduleCount += 1;
      } else if (st === 'overdue') {
        overdueCount += 1;
      }
    });

    return {
      total,
      doneCount,
      rescheduleCount,
      overdueCount,
      donePct: Number(((doneCount / total) * 100).toFixed(1)),
      reschedulePct: Number(((rescheduleCount / total) * 100).toFixed(1)),
      overduePct: Number(((overdueCount / total) * 100).toFixed(1)),
    };
  }, [filtered]);

  useEffect(() => {
    setPage(1);
  }, [search, selectedMonth, week, classFilter, tutor, status]);

  const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE) || 1;
  const paginated = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const markComplete = async (item, rowKey) => {
    setBusyId(rowKey);
    try {
      const nowIso = new Date().toISOString();
      const nextStatus = isPastWeekDeadline(item) ? 'done_overdue' : 'completed';

      const { error } = await applyRowFilter(
        supabase.from('WeeklyFeedbackAssignment').update({
          status: nextStatus,
          is_done: true,
          completed_by_name: currentUser?.full_name || currentUser?.email || 'Tutor',
          completed_at: nowIso,
          completed_date: nowIso,
          updated_date: nowIso,
        }),
        item
      );

      if (error) throw error;

      toast.success(nextStatus === 'done_overdue' ? 'Marked as Done Overdue' : 'Marked as completed');
      loadAssignments();
    } catch (err) {
      toast.error('Could not update status', { description: err.message });
    } finally {
      setBusyId('');
    }
  };

  const resetToPending = async (item, rowKey) => {
    setBusyId(rowKey);
    try {
      const nowIso = new Date().toISOString();

      const { error } = await applyRowFilter(
        supabase.from('WeeklyFeedbackAssignment').update({
          status: 'pending',
          is_done: false,
          completed_count: 0,
          completed_by_name: null,
          completed_at: null,
          completed_date: null,
          updated_date: nowIso,
        }),
        item
      );

      if (error) throw error;

      setItems((prev) =>
        prev.map((row) =>
          isSameAssignment(row, item)
            ? {
                ...row,
                status: 'pending',
                is_done: false,
                completed_count: 0,
                completed_by_name: null,
                completed_at: null,
                completed_date: null,
              }
            : row
        )
      );
      toast.success('Status reset to Pending');
    } catch (err) {
      toast.error('Could not reset status', { description: err.message });
    } finally {
      setBusyId('');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const { error } = await applyRowFilter(
        supabase.from('WeeklyFeedbackAssignment').delete(),
        deleteTarget
      );

      if (error) throw error;

      setItems((prev) => prev.filter((item) => !isSameAssignment(item, deleteTarget)));
      toast.success('Assignment deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error('Could not delete assignment', { description: err.message });
    }
  };

  const downloadTemplate = () => {
    setTemplateLoading(true);
    try {
      const sampleData = [
        {
          'Class Code': 'MY 1-1 VP 020',
          'Course Name': 'Visual Programming',
          'Tutor Name': currentUser?.full_name || 'Putri Nadia Ayu',
          'Tutor ID': currentUser?.id || 'tutor_01',
          'Student Count': 1,
          'Week Start': '2026-12-08',
          'Week End': '2026-12-14',
          Status: 'Pending',
          Notes: 'Lesson 4 Monthly Report',
        },
      ];

      const worksheet = XLSX.utils.json_to_sheet(sampleData);
      worksheet['!cols'] = [
        { wch: 18 },
        { wch: 24 },
        { wch: 22 },
        { wch: 16 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 12 },
        { wch: 28 },
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Monthly Feedback Template');

      XLSX.writeFile(workbook, 'Monthly_Student_Feedback_Template.xlsx');
      toast.success('Template downloaded successfully');
    } catch (err) {
      console.error('Download template error:', err);
      toast.error('Could not build template', { description: err.message });
    } finally {
      setTemplateLoading(false);
    }
  };

  const currentWeek = weekBounds();
  const exportFilters = {
    week,
    tutor_id: isTutorOnly ? currentUser?.id : tutor,
    status,
    search,
  };

  const anyFilter =
    search ||
    (isTutorOnly ? false : Boolean(selectedMonth)) ||
    week !== 'all' ||
    classFilter !== 'all' ||
    tutor !== 'all' ||
    status !== 'all';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Monthly Student Feedback</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Monthly student progress reports (every 4th lesson) · Current period: {fmtDate(currentWeek.start)} – {fmtDate(currentWeek.end)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={downloadTemplate} disabled={templateLoading} className="border-border gap-2">
            {templateLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Template
          </Button>
          {canManage && (
            <Button variant="outline" onClick={() => setImportOpen(true)} className="border-border gap-2">
              <Upload className="w-4 h-4" /> Import Excel
            </Button>
          )}
          <Button variant="outline" onClick={() => setExportOpen(true)} className="border-border gap-2">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </Button>
          {canManage && (
            <Button onClick={openCreate} className="bg-primary hover:bg-primary/90 gap-2">
              <Plus className="w-4 h-4" /> Add Assignment
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Step 1: Pilih Bulan */}
          <Select
            value={selectedMonth}
            onValueChange={(val) => {
              setSelectedMonth(val);
              setWeek('all');
              setClassFilter('all');
            }}
          >
            <SelectTrigger className="lg:w-52 border-primary/40 bg-primary/5 font-medium">
              <div className="flex items-center gap-2 truncate">
                <Calendar className="w-4 h-4 text-primary shrink-0" />
                <SelectValue placeholder="Select Month first..." />
              </div>
            </SelectTrigger>
            <SelectContent>
              {monthOptions.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
              <SelectItem value="all">All Months (Latest 300)</SelectItem>
            </SelectContent>
          </Select>

          {/* Step 2: Pilih Week / Period */}
          <Select value={week} onValueChange={setWeek} disabled={!hasActiveSelection || periodOptions.length === 0}>
            <SelectTrigger className="lg:w-64">
              <SelectValue placeholder="All Weeks / Periods" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Weeks ({periodOptions.length})</SelectItem>
              {periodOptions.map((p, idx) => (
                <SelectItem key={p.start} value={p.start}>
                  Period {periodOptions.length - idx}: {fmtDate(p.start)} – {p.end ? fmtDate(p.end) : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Search */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search class, course, or tutor..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {!isTutorOnly && (
            <Select value={tutor} onValueChange={setTutor}>
              <SelectTrigger className="sm:w-52">
                <SelectValue placeholder="Select Tutor (Optional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Tutors</SelectItem>
                {tutors.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.full_name || t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={classFilter} onValueChange={setClassFilter} disabled={!hasActiveSelection}>
            <SelectTrigger className="sm:w-56">
              <SelectValue placeholder="All Classes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {usedClasses.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={status} onValueChange={setStatus} disabled={!hasActiveSelection}>
            <SelectTrigger className="sm:w-44">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="done_overdue">Done Overdue</SelectItem>
              <SelectItem value="rescheduled">Rescheduled</SelectItem>
              <SelectItem value="overdue">Overdue</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {hasActiveSelection && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <Filter className="w-3 h-3" />
              <span>
                Showing <strong className="text-foreground">{filtered.length}</strong> of {items.length} assignments · Done: {statusPercentages.donePct}% · Reschedule: {statusPercentages.reschedulePct}% · Overdue: {statusPercentages.overduePct}%
              </span>
            </div>
            {anyFilter && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  if (!isTutorOnly) setSelectedMonth('');
                  setWeek('all');
                  setClassFilter('all');
                  setTutor('all');
                  setStatus('all');
                }}
                className="h-6 px-2"
              >
                Reset selection
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Empty State sebelum Month / Tutor / Search dipilih */}
      {!hasActiveSelection ? (
        <div className="bg-card border border-dashed border-border rounded-2xl p-12 text-center space-y-2">
          <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="font-semibold text-foreground text-sm">No month or filter selected</div>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Select a <strong>Month</strong>, choose a <strong>Tutor</strong>, or type in the <strong>Search</strong> box above to view monthly feedback assignments.
          </p>
        </div>
      ) : (
        <>
          <WeeklyFeedbackStats items={filtered} />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-muted-foreground">Done Percentage</div>
                <div className="text-2xl font-bold text-emerald-600 mt-1">{statusPercentages.donePct}%</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {statusPercentages.doneCount} of {statusPercentages.total} assignments completed
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-muted-foreground">Reschedule Percentage</div>
                <div className="text-2xl font-bold text-amber-600 mt-1">{statusPercentages.reschedulePct}%</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {statusPercentages.rescheduleCount} of {statusPercentages.total} assignments rescheduled
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                <CalendarClock className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-muted-foreground">Overdue Percentage</div>
                <div className="text-2xl font-bold text-rose-600 mt-1">{statusPercentages.overduePct}%</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {statusPercentages.overdueCount} of {statusPercentages.total} assignments overdue
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            {loading ? (
              <div className="flex justify-center py-14"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            ) : paginated.length === 0 ? (
              <div className="py-14 text-center">
                <p className="text-muted-foreground text-sm">No monthly report assignments found for this selection.</p>
                {canManage && <p className="text-xs text-muted-foreground mt-1">Select another month/period or import an Excel file.</p>}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-secondary/50">
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-medium">Schedule Period</th>
                      <th className="px-4 py-3 font-medium">Class</th>
                      <th className="px-4 py-3 font-medium">Tutor</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Notes</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginated.map((item, idx) => {
                      const rowKey = getRowKey(item, idx);
                      const st = assignmentStatus(item);
                      const meta = FEEDBACK_STATUS_META[st] || { label: st, className: 'bg-muted text-muted-foreground' };
                      const isFinished = st === 'completed' || st === 'done_overdue';
                      const canResetPending = canManage && (isFinished || st === 'rescheduled');
                      return (
                        <tr key={rowKey} className="hover:bg-secondary/30 transition-colors">
                          <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                            {fmtDate(item.week_start_date)}<div className="text-[10px]">to {fmtDate(item.week_end_date)}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-foreground">{item.class_name || item.student_name || '—'}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {[item.class_code, item.course_name].filter(Boolean).join(' · ') || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-foreground">{item.tutor_name}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-medium ${meta.className}`}>{meta.label}</span>
                            {(isFinished || st === 'rescheduled') && item.completed_by_name && (
                              <div className="text-[10px] text-muted-foreground mt-1">by {item.completed_by_name}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground max-w-[220px] truncate" title={item.notes || ''}>{item.notes || '—'}</td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-1">
                              {!isFinished && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => markComplete(item, rowKey)}
                                  disabled={busyId === rowKey}
                                  className="w-8 h-8 text-chart-3 hover:bg-chart-3/10"
                                  title="Mark completed"
                                >
                                  {busyId === rowKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                </Button>
                              )}
                              {canResetPending && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => resetToPending(item, rowKey)}
                                  disabled={busyId === rowKey}
                                  className="w-8 h-8 text-amber-600 hover:bg-amber-500/10"
                                  title="Reset status to Pending"
                                >
                                  {busyId === rowKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                                </Button>
                              )}
                              {canManage && (
                                <>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => { setEditing(item); setFormOpen(true); }}
                                    className="w-8 h-8 text-muted-foreground hover:text-foreground"
                                    title="Edit"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => setDeleteTarget(item)}
                                    className="w-8 h-8 text-destructive hover:bg-destructive/10"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {totalPages > 1 && <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />}
        </>
      )}

      <AssignmentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        classes={classes}
        tutors={tutors}
        courses={courses}
        onSaved={loadAssignments}
      />
      <ImportWeeklyFeedbackDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        tutors={tutors}
        existingAssignments={items}
        onImported={loadAssignments}
      />
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        defaultModule="weekly_feedback"
        modules={[
          { value: 'weekly_feedback', label: 'Monthly Class Feedback', hint: 'Monthly progress report assignments, statuses and completion' },
          { value: 'student_feedback', label: 'Student Feedback Records', hint: 'Recorded feedback with points' },
        ]}
        filters={exportFilters}
      />
      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}
        onConfirm={confirmDelete}
        onDelete={confirmDelete}
        title="Delete assignment"
        description="This removes the assignment from the monthly feedback list. Historical feedback records are not affected."
      />
    </div>
  );
}