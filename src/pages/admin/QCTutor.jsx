import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Plus, Search, Filter, X, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight,
  RefreshCw, Loader2, Pencil, Trash2, Download, Send, TrendingUp
} from 'lucide-react';
import { generateQCEvaluationPDF } from '@/lib/pdfGenerator';
import QCEvalFormDialog from '@/components/qc/QCEvalFormDialog';
import TelegramSendDialog from '@/components/qc/TelegramSendDialog';
import { toast } from 'sonner';
import DeleteConfirmDialog from '@/components/ui/DeleteConfirmDialog';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const GRADES = ['Excellent', 'Good', 'Fair', 'Needs Improvement', 'Critical'];

const GRADE_COLORS = {
  'Excellent':         'text-green-400 bg-green-400/15',
  'Good':              'text-blue-400 bg-blue-400/15',
  'Fair':              'text-yellow-400 bg-yellow-400/15',
  'Needs Improvement': 'text-orange-400 bg-orange-400/15',
  'Critical':          'text-red-400 bg-red-400/15',
};

function parseJsonObject(val) {
  if (!val) return {};
  if (typeof val === 'object' && !Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (typeof parsed === 'string') return parseJsonObject(parsed);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export default function QCTutor() {
  const { hasPermission, currentUser } = useAppAuth();
  const canDelete = hasPermission('qc_records_delete');
  const isTeamLeader = currentUser?.role === 'Team Leader';

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [tutors, setTutors] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [sendingTg, setSendingTg] = useState({});
  const [search, setSearch] = useState('');
  const [filterPeriod, setFilterPeriod] = useState('all');
  const [filterMonth, setFilterMonth] = useState('all');
  const [filterYear, setFilterYear] = useState('all');
  const [filterGrade, setFilterGrade] = useState('all');
  const [filterMyOnly, setFilterMyOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [tgTarget, setTgTarget] = useState(null);
  const aspectsCacheRef = useRef(null);
  const ITEMS_PER_PAGE = 10;

  const loadUsers = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('CustomUser')
        .select('id, full_name, username, role, photo_url, telegram_account, is_active, is_sample');

      if (error) throw error;
      const validUsers = (data || []).filter((u) => u.is_active !== false && !u.is_sample);
      setAdmins(validUsers.filter((u) => u.role !== 'Tutor'));
      setTutors(validUsers.filter((u) => u.role === 'Tutor' || u.role === 'Team Leader'));
    } catch (err) {
      toast.error('Failed to load users', { description: err.message });
    }
  }, []);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase
        .from('QCRecord')
        .select('*')
        .order('created_date', { ascending: false });

      if (filterPeriod !== 'all') query = query.eq('period', Number(filterPeriod));
      if (filterMonth !== 'all') query = query.eq('period_month', Number(filterMonth));
      if (filterYear !== 'all') query = query.eq('period_year', Number(filterYear));
      if (filterGrade !== 'all') query = query.eq('final_grade', filterGrade);
      if (filterMyOnly && currentUser?.id) query = query.eq('tutor_id', currentUser.id);

      if (filterMonth === 'all' && filterYear === 'all') {
        query = query.limit(250);
      }

      const { data, error } = await query;
      if (error) throw error;

      const normalized = (data || [])
        .filter((r) => !r.is_sample)
        .map((r) => ({
          ...r,
          aspect_scores: parseJsonObject(r.aspect_scores),
        }))
        .sort(
          (a, b) => new Date(b.created_date || b.record_date || 0) - new Date(a.created_date || a.record_date || 0)
        );

      setRecords(normalized);
    } catch (err) {
      toast.error('Failed to load QC records', { description: err.message });
    } finally {
      setLoading(false);
    }
  }, [filterPeriod, filterMonth, filterYear, filterGrade, filterMyOnly, currentUser?.id]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const getCachedAspects = async () => {
    if (aspectsCacheRef.current) return aspectsCacheRef.current;
    const { data, error } = await supabase
      .from('QCEvaluationAspect')
      .select('*')
      .order('order_index', { ascending: true });
    if (error) throw error;
    aspectsCacheRef.current = data || [];
    return aspectsCacheRef.current;
  };

  const handleDelete = (id) => {
    if (!canDelete) {
      toast.error('Delete not allowed', { description: 'You do not have permission to delete QC records.' });
      return;
    }
    if (!id) {
      toast.error('Cannot delete record without ID');
      return;
    }
    setDeleteTarget(id);
  };

  const confirmDelete = async () => {
    try {
      const targetId = deleteTarget;
      const { error } = await supabase.from('QCRecord').delete().eq('id', targetId);
      if (error) throw error;
      setRecords((prev) => prev.filter((item) => item.id !== targetId));
      setDeleteTarget(null);
      toast.success('QC record deleted', { description: 'The QC record has been removed.' });
    } catch (err) {
      toast.error('Failed to delete QC record', { description: err.message });
    }
  };

  const handleDownloadPDF = async (record) => {
    try {
      const aspects = await getCachedAspects();
      await generateQCEvaluationPDF({ ...record, aspect_scores: parseJsonObject(record.aspect_scores) }, aspects);
    } catch (err) {
      toast.error('Failed to generate PDF', { description: err.message });
    }
  };

  const handleSendTelegram = (record) => {
    const matchedTutor = tutors.find(
      (t) =>
        (record.tutor_id && String(t.id) === String(record.tutor_id)) ||
        (record.tutor_name && t.full_name?.toLowerCase().trim() === record.tutor_name.toLowerCase().trim())
    );
    const tgAccount = record.tutor_telegram || matchedTutor?.telegram_account || '';
    if (!tgAccount) {
      toast.error('Tutor has no Telegram account saved.');
      return;
    }
    if (!currentUser?.telegram_bot_token) {
      toast.error('No Telegram Bot Token', { description: 'Please set your Telegram Bot Token in My Profile before sending.' });
      return;
    }
    setTgTarget({
      ...record,
      tutor_telegram: tgAccount,
      aspect_scores: parseJsonObject(record.aspect_scores),
    });
  };

  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const recordYears = records.map((r) => Number(r.period_year)).filter(Boolean);
    return [...new Set([currentYear, currentYear - 1, ...recordYears])].sort((a, b) => b - a);
  }, [records]);

  const hasFilters = search || filterPeriod !== 'all' || filterMonth !== 'all' || filterYear !== 'all' || filterGrade !== 'all' || filterMyOnly;

  const filtered = useMemo(() => {
    return records
      .filter((r) => {
        const matchSearch =
          !search ||
          r.tutor_name?.toLowerCase().includes(search.toLowerCase()) ||
          r.admin_qc_name?.toLowerCase().includes(search.toLowerCase());
        const matchPeriod = filterPeriod === 'all' || String(r.period) === filterPeriod;
        const matchMonth = filterMonth === 'all' || String(r.period_month) === filterMonth;
        const matchYear = filterYear === 'all' || String(r.period_year) === filterYear;
        const matchGrade = filterGrade === 'all' || r.final_grade === filterGrade;
        const matchMyOnly = !filterMyOnly || String(r.tutor_id) === String(currentUser?.id);
        return matchSearch && matchPeriod && matchMonth && matchYear && matchGrade && matchMyOnly;
      })
      .sort((a, b) => new Date(b.created_date || b.record_date || 0) - new Date(a.created_date || a.record_date || 0));
  }, [records, search, filterPeriod, filterMonth, filterYear, filterGrade, filterMyOnly, currentUser?.id]);

  const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedFiltered = filtered.slice(startIndex, endIndex);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterPeriod, filterMonth, filterYear, filterGrade, filterMyOnly]);

  const getPageNumbers = () => {
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (currentPage <= 3) {
        pages.push(1, 2, 3, 4, 5, '...', totalPages);
      } else if (currentPage >= totalPages - 2) {
        pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
      }
    }
    return pages;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">QC Tutor Records</h2>
          <p className="text-muted-foreground text-sm mt-0.5">Quality control evaluations with per-aspect scoring</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={loadRecords}
            className="border-border"
            title="Refresh Records"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button onClick={() => { setEditing(null); setOpen(true); }} className="bg-primary hover:bg-primary/90 gap-2">
            <Plus className="w-4 h-4" /> Add QC Record
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by tutor or admin QC..." className="pl-9 bg-muted border-border" />
        </div>
        <Select value={filterPeriod} onValueChange={setFilterPeriod}>
          <SelectTrigger className="w-32 bg-muted border-border"><SelectValue placeholder="Period" /></SelectTrigger>
          <SelectContent className="bg-card border-border">
            <SelectItem value="all">All Periods</SelectItem>
            <SelectItem value="1">Period 1</SelectItem>
            <SelectItem value="2">Period 2</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filterMonth} onValueChange={setFilterMonth}>
          <SelectTrigger className="w-36 bg-muted border-border"><SelectValue placeholder="Month" /></SelectTrigger>
          <SelectContent className="bg-card border-border">
            <SelectItem value="all">All Months</SelectItem>
            {MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterYear} onValueChange={setFilterYear}>
          <SelectTrigger className="w-28 bg-muted border-border"><SelectValue placeholder="Year" /></SelectTrigger>
          <SelectContent className="bg-card border-border">
            <SelectItem value="all">All Years</SelectItem>
            {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterGrade} onValueChange={setFilterGrade}>
          <SelectTrigger className="w-40 bg-muted border-border"><SelectValue placeholder="Grade" /></SelectTrigger>
          <SelectContent className="bg-card border-border">
            <SelectItem value="all">All Grades</SelectItem>
            {GRADES.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
          </SelectContent>
        </Select>
        {isTeamLeader && (
          <Button
            variant={filterMyOnly ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilterMyOnly(v => !v)}
            className="gap-1.5"
          >
            <Filter className="w-3.5 h-3.5" /> My QC Only
          </Button>
        )}
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setFilterPeriod('all'); setFilterMonth('all'); setFilterYear('all'); setFilterGrade('all'); setFilterMyOnly(false); }} className="text-muted-foreground gap-1.5">
            <X className="w-3.5 h-3.5" /> Clear
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      ) : paginatedFiltered.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-12 text-center text-muted-foreground">
          No QC records yet. Click "Add QC Record" to get started.
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-secondary/40 text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Tutor & Period</th>
                  <th className="px-4 py-3.5 font-medium">Score</th>
                  <th className="px-4 py-3.5 font-medium">Grade</th>
                  <th className="px-4 py-3.5 font-medium">Summary Notes</th>
                  <th className="px-4 py-3.5 font-medium">Date & QC</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginatedFiltered.map((r, idx) => {
                  const hasScore = r.evaluation_score !== undefined && r.evaluation_score !== null;
                  const gradeClass = GRADE_COLORS[r.final_grade] || 'text-muted-foreground bg-muted';
                  const aspectCount = Object.keys(parseJsonObject(r.aspect_scores)).length;

                  return (
                    <tr
                      key={r.id || `${r.tutor_name}-${r.created_date}-${idx}`}
                      className="hover:bg-secondary/20 transition-colors"
                    >
                      {/* Tutor & Period */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {r.tutor_photo ? (
                            <img src={r.tutor_photo} className="w-9 h-9 rounded-xl object-cover shrink-0" alt="" />
                          ) : (
                            <div className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center text-primary font-bold text-xs shrink-0">
                              {r.tutor_name?.charAt(0) || '?'}
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-foreground leading-snug">{r.tutor_name}</div>
                            <div className="text-xs text-muted-foreground">
                              {r.period ? `Period ${r.period} — ` : ''}{MONTHS[(r.period_month || 1) - 1]} {r.period_year}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Score */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {hasScore ? (
                          <div className="flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-primary" />
                            <span className="font-bold text-foreground text-base">{Math.round(r.evaluation_score)}</span>
                            <span className="text-xs text-muted-foreground">/100</span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">—</span>
                        )}
                      </td>

                      {/* Grade */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {r.final_grade ? (
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${gradeClass}`}>
                            {r.final_grade}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>

                      {/* Notes / Aspects */}
                      <td className="px-4 py-3.5 max-w-[280px]">
                        <div className="text-xs text-muted-foreground line-clamp-1">
                          {r.auto_generated_notes || r.notes || (aspectCount > 0 ? `${aspectCount} aspects evaluated` : '—')}
                        </div>
                      </td>

                      {/* Date & Admin QC */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="text-xs font-medium text-foreground">
                          {r.record_date
                            ? new Date(r.record_date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
                            : '—'}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {r.admin_qc_name ? `by ${r.admin_qc_name}` : '—'}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDownloadPDF(r)}
                            title="Download PDF"
                            className="h-8 px-2 text-xs gap-1 hover:bg-secondary"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">PDF</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleSendTelegram(r)}
                            disabled={!!sendingTg[r.id]}
                            title="Send to Telegram"
                            className="h-8 px-2 text-xs gap-1 text-accent hover:bg-accent/10"
                          >
                            {sendingTg[r.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                            <span className="hidden xl:inline">Telegram</span>
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => { setEditing(r); setOpen(true); }}
                            title="Edit Record"
                            className="w-8 h-8 hover:bg-primary/15 hover:text-primary"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          {canDelete && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => handleDelete(r.id)}
                              title="Delete Record"
                              className="w-8 h-8 hover:bg-destructive/15 hover:text-destructive"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="text-xs text-muted-foreground text-center">
          Showing {startIndex + 1} to {Math.min(endIndex, filtered.length)} of {filtered.length} records
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 py-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setCurrentPage(1)}
            disabled={currentPage === 1}
            className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
          >
            <ChevronsLeft className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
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
            variant="outline"
            size="icon"
            onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
            disabled={currentPage === totalPages}
            className="w-9 h-9 rounded-xl border-border bg-card hover:bg-secondary disabled:opacity-30"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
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

      <QCEvalFormDialog
        open={open}
        onOpenChange={setOpen}
        editing={editing}
        admins={admins}
        tutors={tutors}
        onSaved={loadRecords}
      />

      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}
        onConfirm={confirmDelete}
        title="Delete QC Record"
        description="Are you sure you want to delete this QC record? This action cannot be undone."
      />

      <TelegramSendDialog
        open={!!tgTarget}
        onOpenChange={(v) => { if (!v) setTgTarget(null); }}
        record={tgTarget}
        botToken={currentUser?.telegram_bot_token || ''}
        onSendingChange={(s) => { if (tgTarget) setSendingTg(prev => ({ ...prev, [tgTarget.id]: s })); }}
      />
    </div>
  );
}