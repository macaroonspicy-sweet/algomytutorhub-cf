import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Plus,
  Pencil,
  Trash2,
  Star,
  Eye,
  Loader2,
  Search,
  Filter,
  FileSpreadsheet,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Users,
  ExternalLink,
} from 'lucide-react';
import ExportDialog from '@/components/export/ExportDialog';
import { toast } from 'sonner';
import FeedbackFormDialog from '@/components/feedback/FeedbackFormDialog';
import FeedbackPDFPreview from '@/components/feedback/FeedbackPDFPreview';

const FEEDBACK_COLUMNS = [
  'id',
  'student_name',
  'course_name',
  'course_category_id',
  'month',
  'class_code',
  'tutor_id',
  'tutor_name',
  'tutor_photo',
  'tutor_telegram',
  'created_by_name',
  'created_by_role',
  'point',
  'project_link',
  'module_topic',
  'key_result',
  'new_skills',
  'presence',
  'involvement_difficulty',
  'task_completion',
  'tutor_note',
  'record_date',
  'record_month',
  'record_year',
  'created_date',
].join(', ');

const ITEMS_PER_PAGE = 6;

const isSameFeedback = (a, b) => {
  if (!a || !b) return false;
  if (a.id && b.id) return String(a.id) === String(b.id);
  return (
    (a.student_name || '') === (b.student_name || '') &&
    (a.class_code || '') === (b.class_code || '') &&
    (a.record_date || '') === (b.record_date || '') &&
    (a.created_date || '') === (b.created_date || '')
  );
};

export default function StudentFeedback() {
  const { currentUser, hasPermission } = useAppAuth();
  const [records, setRecords] = useState([]);
  const [allRecords, setAllRecords] = useState([]);
  const [tutorList, setTutorList] = useState([]);
  const [perfCategories, setPerfCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [previewRecord, setPreviewRecord] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Search and filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCourse, setFilterCourse] = useState('all');
  const [selectedTutor, setSelectedTutor] = useState('');
  const [filterMonth, setFilterMonth] = useState('all');
  const [filterRecordMonth, setFilterRecordMonth] = useState('all');
  const [filterRecordYear, setFilterRecordYear] = useState('all');
  const [filterMyOnly, setFilterMyOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const isTeamLeader = currentUser?.role === 'Team Leader';
  const isAdminRole = ['Admin', 'Super Admin', 'Team Leader', 'Head Tutor'].includes(currentUser?.role);
  const isTutorOnly = currentUser?.role === 'Tutor';
  const isSelfScopedRole = currentUser?.role === 'Tutor' || currentUser?.role === 'Feedback Team';
  const canDelete =
    isTutorOnly ||
    isAdminRole ||
    hasPermission?.('student_feedback_delete') ||
    hasPermission?.('weekly_feedback');

  useEffect(() => {
    if (!currentUser?.id) return;

    const loadMasterData = async () => {
      try {
        const promises = [
          supabase
            .from('StudentPerformanceCategory')
            .select(
              'id, aspect_title, point_1_description, point_2_description, point_3_description, point_4_description, point_5_description, order_index'
            )
            .order('order_index', { ascending: true }),
        ];

        if (!isSelfScopedRole) {
          promises.push(
            supabase
              .from('CustomUser')
              .select('id, full_name, role, is_active')
              .in('role', ['Tutor', 'Team Leader'])
              .order('full_name', { ascending: true })
          );
        }

        const [perfsRes, usersRes] = await Promise.all(promises);
        setPerfCategories(perfsRes.data || []);

        if (usersRes?.data) {
          setTutorList(usersRes.data.filter((u) => u.is_active !== false));
        }
      } catch (err) {
        console.error('Error loading master data:', err.message);
      }
    };

    loadMasterData();
  }, [currentUser?.id, isSelfScopedRole]);

  useEffect(() => {
    if (!currentUser?.id) return;

    if (isSelfScopedRole) {
      loadDataByTutor(currentUser.id);
    } else if (filterMyOnly) {
      loadDataByTutor(currentUser.id);
    } else if (selectedTutor) {
      loadDataByTutor(selectedTutor);
    } else {
      setAllRecords([]);
      setRecords([]);
    }
  }, [currentUser?.id, isSelfScopedRole, selectedTutor, filterMyOnly]);

  const loadDataByTutor = async (tutorId) => {
    if (!tutorId) return;
    setLoading(true);
    try {
      const { data: recs, error: recsErr } = await supabase
        .from('FeedbackRecord')
        .select(FEEDBACK_COLUMNS)
        .eq('tutor_id', tutorId)
        .order('created_date', { ascending: false })
        .limit(300);

      if (recsErr) throw recsErr;

      const sortedRecs = [...(recs || [])].sort((a, b) => {
        const timeA = new Date(a.created_date || a.record_date || 0).getTime();
        const timeB = new Date(b.created_date || b.record_date || 0).getTime();
        return timeB - timeA;
      });

      setAllRecords(sortedRecs);
      setRecords(sortedRecs);
      setCurrentPage(1);
    } catch (err) {
      console.error('Error loading feedback data:', err.message);
      toast.error('Gagal memuat data feedback: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let filtered = [...allRecords];

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.student_name?.toLowerCase().includes(query) ||
          r.class_code?.toLowerCase().includes(query) ||
          r.course_name?.toLowerCase().includes(query)
      );
    }

    if (filterCourse !== 'all') filtered = filtered.filter((r) => r.course_name === filterCourse);
    if (filterMonth !== 'all') filtered = filtered.filter((r) => String(r.month) === filterMonth);
    if (filterRecordMonth !== 'all') filtered = filtered.filter((r) => String(r.record_month) === filterRecordMonth);
    if (filterRecordYear !== 'all') filtered = filtered.filter((r) => String(r.record_year) === filterRecordYear);

    setRecords(filtered);
    setCurrentPage(1);
  }, [searchQuery, filterCourse, filterMonth, filterRecordMonth, filterRecordYear, allRecords]);

  const totalPages = Math.ceil(records.length / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedRecords = records.slice(startIndex, endIndex);

  const uniqueCourses = [...new Set(allRecords.map((r) => r.course_name).filter(Boolean))];
  const uniqueMonths = [...new Set(allRecords.map((r) => r.month).filter(Boolean))];
  const uniqueRecordYears = [...new Set(allRecords.map((r) => r.record_year).filter(Boolean))].sort((a, b) => b - a);
  const MONTHS_LABEL = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const decodePerfValue = (val) => {
    if (!val || !val.includes('::')) return null;
    const parts = val.split('::');
    const aspectKey = parts[0];
    const pointNum = parseInt(parts[1], 10);
    const embeddedDesc = parts.slice(2).join('::');
    const aspect = perfCategories.find((p) => p.aspect_title === aspectKey || p.id === aspectKey);
    if (!aspect) return { pointNum, description: embeddedDesc };
    const desc = embeddedDesc || aspect[`point_${pointNum}_description`] || '';
    return { pointNum, description: desc, aspect };
  };

  const activeTutorId = isSelfScopedRole ? currentUser?.id : filterMyOnly ? currentUser?.id : selectedTutor;

  const openCreate = () => {
    if (isTutorOnly) return;
    setEditing(null);
    setOpen(true);
  };

  const openEdit = (r) => {
    if (!r?.id || String(r.id).trim() === '') {
      toast.error('Cannot edit legacy record without ID', {
        description: 'This record is missing a unique ID in the database.',
      });
      return;
    }
    if (isTutorOnly && r.tutor_id !== currentUser?.id) {
      toast.error('Edit not allowed', { description: 'You can only edit your own feedback records.' });
      return;
    }
    setEditing(r);
    setOpen(true);
  };

  const handlePreview = (r) => {
    setPreviewRecord(r);
    setPreviewOpen(true);
  };

  const handleDeleteClick = (e, r) => {
    e.preventDefault();
    e.stopPropagation();
    const allowed = canDelete || r.tutor_id === currentUser?.id;
    if (!allowed) {
      toast.error('Delete not allowed', { description: 'You do not have permission to delete this feedback record.' });
      return;
    }
    setDeleteTarget(r);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      let query = supabase.from('FeedbackRecord').delete();
      if (deleteTarget.id && String(deleteTarget.id).trim() !== '') {
        query = query.eq('id', deleteTarget.id);
      } else {
        query = query.is('id', null);
        if (deleteTarget.student_name) query = query.eq('student_name', deleteTarget.student_name);
        if (deleteTarget.class_code) query = query.eq('class_code', deleteTarget.class_code);
        if (deleteTarget.record_date) query = query.eq('record_date', deleteTarget.record_date);
        if (deleteTarget.created_date) query = query.eq('created_date', deleteTarget.created_date);
        if (deleteTarget.tutor_id) query = query.eq('tutor_id', deleteTarget.tutor_id);
      }

      const { error } = await query;
      if (error) throw error;

      setAllRecords((prev) => prev.filter((item) => !isSameFeedback(item, deleteTarget)));
      setRecords((prev) => prev.filter((item) => !isSameFeedback(item, deleteTarget)));
      setDeleteTarget(null);
      toast.success('Feedback deleted');
    } catch (err) {
      toast.error('Failed to delete: ' + err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleSaved = () => {
    setOpen(false);
    if (activeTutorId) loadDataByTutor(activeTutorId);
    toast.success(editing ? 'Feedback updated' : 'Feedback created');
  };

  const getPageNumbers = () => {
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else if (currentPage <= 3) {
      pages.push(1, 2, 3, 4, 5, '...', totalPages);
    } else if (currentPage >= totalPages - 2) {
      pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
    }
    return pages;
  };

  const hasSelectedScope = Boolean(activeTutorId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Student Feedback</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {isSelfScopedRole
              ? 'View, edit, or delete your student feedback records and download PDF reports'
              : 'Select a tutor to view and manage student feedback records'}
          </p>
        </div>
        {!isTutorOnly && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setExportOpen(true)} className="border-border gap-2">
              <FileSpreadsheet className="w-4 h-4" /> Export Excel
            </Button>
            <Button type="button" onClick={openCreate} className="bg-primary hover:bg-primary/90 gap-2">
              <Plus className="w-4 h-4" /> Add Feedback
            </Button>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          {!isSelfScopedRole && (
            <Select
              value={selectedTutor}
              onValueChange={(val) => {
                setFilterMyOnly(false);
                setSelectedTutor(val);
              }}
            >
              <SelectTrigger className="w-full sm:w-64 border-primary/40 bg-primary/5 font-medium">
                <SelectValue placeholder="Select Tutor first..." />
              </SelectTrigger>
              <SelectContent>
                {tutorList.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search by student name, class code, or course..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              disabled={!hasSelectedScope}
              className="pl-9"
            />
          </div>

          <Select value={filterMonth} onValueChange={setFilterMonth} disabled={!hasSelectedScope}>
            <SelectTrigger className="w-full sm:w-36">
              <SelectValue placeholder="Module Month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Months</SelectItem>
              {uniqueMonths.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  Month {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Select value={filterRecordMonth} onValueChange={setFilterRecordMonth} disabled={!hasSelectedScope}>
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Record Month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Record Months</SelectItem>
              {MONTHS_LABEL.map((m, i) => (
                <SelectItem key={i + 1} value={String(i + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterRecordYear} onValueChange={setFilterRecordYear} disabled={!hasSelectedScope}>
            <SelectTrigger className="w-full sm:w-32">
              <SelectValue placeholder="Record Year" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Years</SelectItem>
              {uniqueRecordYears.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterCourse} onValueChange={setFilterCourse} disabled={!hasSelectedScope}>
            <SelectTrigger className="w-full sm:flex-1">
              <SelectValue placeholder="Course" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Courses</SelectItem>
              {uniqueCourses.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {isTeamLeader && (
            <Button
              type="button"
              variant={filterMyOnly ? 'default' : 'outline'}
              size="sm"
              onClick={() => {
                setFilterMyOnly((v) => {
                  const next = !v;
                  if (next) setSelectedTutor(currentUser.id);
                  return next;
                });
              }}
              className="gap-1.5 w-fit"
            >
              <Filter className="w-3.5 h-3.5" /> My Feedback Only
            </Button>
          )}

          {hasSelectedScope &&
            (searchQuery ||
              filterCourse !== 'all' ||
              filterMonth !== 'all' ||
              filterRecordMonth !== 'all' ||
              filterRecordYear !== 'all') && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Filter className="w-3 h-3" />
                <span>
                  {records.length} of {allRecords.length} records shown
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterCourse('all');
                    setFilterMonth('all');
                    setFilterRecordMonth('all');
                    setFilterRecordYear('all');
                  }}
                  className="h-6 px-2 hover:bg-muted"
                >
                  Clear filters
                </Button>
              </div>
            )}

          {hasSelectedScope && records.length > 0 && (
            <div className="text-xs text-muted-foreground ml-auto">
              Showing {startIndex + 1} to {Math.min(endIndex, records.length)} of {records.length} records
            </div>
          )}
        </div>
      </div>

      {/* Content Area */}
      {!hasSelectedScope ? (
        <div className="bg-card border border-dashed border-border rounded-2xl p-12 text-center space-y-2">
          <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
            <Users className="w-5 h-5" />
          </div>
          <div className="font-semibold text-foreground text-sm">No tutor selected</div>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Choose a tutor from the dropdown above to load their student feedback records.
          </p>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            {paginatedRecords.length === 0 ? (
              <div className="p-12 text-center text-sm text-muted-foreground">
                {isTutorOnly
                  ? 'No feedback records yet. Please submit your class feedback from the Dashboard.'
                  : 'No feedback records found for this tutor.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-secondary/50 border-b border-border">
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-medium">Student & Class</th>
                      <th className="px-4 py-3 font-medium">Course</th>
                      <th className="px-4 py-3 font-medium">Rating</th>
                      <th className="px-4 py-3 font-medium">Performance</th>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedRecords.map((r, idx) => {
                      const stars = r.point || 0;
                      const isSafeProjectLink = /^https?:\/\//i.test((r.project_link || '').trim());
                      const presDecoded = decodePerfValue(r.presence);
                      const invDecoded = decodePerfValue(r.involvement_difficulty);
                      const taskDecoded = decodePerfValue(r.task_completion);
                      const canEditRow = !isTutorOnly || r.tutor_id === currentUser?.id;
                      const canDeleteRow = canDelete || r.tutor_id === currentUser?.id;

                      return (
                        <tr
                          key={r.id || `${r.student_name}_${r.record_date}_${idx}`}
                          className="hover:bg-secondary/30 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-foreground">{r.student_name || '—'}</div>
                            <div className="text-xs text-muted-foreground">{r.class_code || '—'}</div>
                            {isSafeProjectLink && (
                              <a
                                href={r.project_link}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline mt-0.5"
                              >
                                Project Link <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-foreground">{r.course_name || '—'}</div>
                            {r.month && <div className="text-xs text-muted-foreground">Month {r.month}</div>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 font-medium text-foreground">
                              <Star className="w-3.5 h-3.5 fill-yellow-400 text-yellow-400" />
                              <span>{stars}/5</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {presDecoded && <Tag>Presence: {presDecoded.pointNum}</Tag>}
                              {invDecoded && <Tag>Involvement: {invDecoded.pointNum}</Tag>}
                              {taskDecoded && <Tag>Task: {taskDecoded.pointNum}</Tag>}
                              {!presDecoded && r.presence && <Tag>{r.presence}</Tag>}
                              {!invDecoded && r.involvement_difficulty && <Tag>{r.involvement_difficulty}</Tag>}
                              {!taskDecoded && r.task_completion && <Tag>{r.task_completion}</Tag>}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {r.record_date
                              ? new Date(r.record_date).toLocaleDateString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : '—'}
                            <div className="text-[10px]">by {r.created_by_name || r.tutor_name || '—'}</div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 relative z-10">
                              {canEditRow && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEdit(r);
                                  }}
                                  className="inline-flex items-center justify-center w-7 h-7 rounded-md hover:bg-primary/20 hover:text-primary transition-colors cursor-pointer"
                                  title="Edit"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDeleteRow && (
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteClick(e, r)}
                                  className="inline-flex items-center justify-center w-7 h-7 rounded-md text-destructive hover:bg-destructive/20 hover:text-destructive transition-colors cursor-pointer"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePreview(r);
                                }}
                                className="inline-flex items-center justify-center w-7 h-7 rounded-md hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
                                title="Preview & Download PDF"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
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

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-1.5 py-4">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
              >
                <ChevronsLeft className="w-4 h-4" />
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage === 1}
                className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>

              {getPageNumbers().map((page, idx) => {
                if (page === '...') {
                  return (
                    <span key={`dots-${idx}`} className="px-2 text-sm text-muted-foreground select-none">
                      ...
                    </span>
                  );
                }

                const isActive = page === currentPage;
                return (
                  <Button
                    type="button"
                    key={page}
                    variant={isActive ? 'default' : 'outline'}
                    onClick={() => setCurrentPage(page)}
                    className={`w-9 h-9 rounded-xl text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-purple-600 hover:bg-purple-700 text-white font-semibold border-purple-600 shadow-md shadow-purple-900/30'
                        : 'border-border bg-card hover:bg-secondary text-foreground/80'
                    }`}
                  >
                    {page}
                  </Button>
                );
              })}

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                disabled={currentPage === totalPages}
                className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
              >
                <ChevronsRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </>
      )}

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        defaultModule="student_feedback"
        modules={[
          { value: 'student_feedback', label: 'Student Feedback Records', hint: 'All pages, with points and tutor notes' },
          { value: 'weekly_feedback', label: 'Weekly Student Feedback', hint: 'Assignments, statuses and completion' },
        ]}
        filters={{
          search: searchQuery,
          course: filterCourse,
          tutor_id: activeTutorId || 'all',
          month: filterMonth,
          record_month: filterRecordMonth,
          record_year: filterRecordYear,
        }}
      />

      <FeedbackFormDialog open={open} onOpenChange={setOpen} editing={editing} onSaved={handleSaved} />

      <FeedbackPDFPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        record={previewRecord}
        decodePerfValue={decodePerfValue}
      />

      {/* Modal Konfirmasi Hapus */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold text-foreground">Delete Feedback Record</h3>
              <p className="text-sm text-muted-foreground">
                Are you sure you want to delete feedback for{' '}
                <span className="font-medium text-foreground">{deleteTarget.student_name || 'this student'}</span>? This
                action cannot be undone.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-4 py-2 text-sm font-medium rounded-xl border border-border bg-card hover:bg-secondary text-foreground transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Tag({ children }) {
  return <span className="text-[11px] bg-primary/10 text-primary px-2 py-0.5 rounded-full">{children}</span>;
}