import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Search, Filter, X, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, RefreshCw, Loader2 } from 'lucide-react';
import { generateQCEvaluationPDF } from '@/lib/pdfGenerator';
import QCRecordCard from '@/components/qc/QCRecordCard';
import QCEvalFormDialog from '@/components/qc/QCEvalFormDialog';
import TelegramSendDialog from '@/components/qc/TelegramSendDialog';
import { toast } from 'sonner';
import DeleteConfirmDialog from '@/components/ui/DeleteConfirmDialog';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const GRADES = ['Excellent', 'Good', 'Fair', 'Needs Improvement', 'Critical'];

function parseJsonObject(val) {
  if (!val) return {};
  if (typeof val === 'object' && !Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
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
    if (!record.tutor_telegram) { toast.error('Tutor has no Telegram account saved.'); return; }
    if (!currentUser?.telegram_bot_token) {
      toast.error('No Telegram Bot Token', { description: 'Please set your Telegram Bot Token in My Profile before sending.' });
      return;
    }
    setTgTarget({ ...record, aspect_scores: parseJsonObject(record.aspect_scores) });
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

      {filtered.length > 0 && (
        <div className="text-xs text-muted-foreground text-center">
          Showing {startIndex + 1} to {Math.min(endIndex, filtered.length)} of {filtered.length} records
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginatedFiltered.map((r, idx) => (
            <QCRecordCard
              key={r.id || `${r.tutor_name}-${r.created_date}-${idx}`}
              record={r}
              onEdit={(rec) => { setEditing(rec); setOpen(true); }}
              onDelete={handleDelete}
              onDownloadPDF={handleDownloadPDF}
              onSendTelegram={handleSendTelegram}
              sendingTg={!!sendingTg[r.id]}
              canDelete={canDelete}
            />
          ))}
          {paginatedFiltered.length === 0 && (
            <div className="col-span-3 bg-card border border-border rounded-2xl p-12 text-center text-muted-foreground">
              No QC records yet. Click "Add QC Record" to get started.
            </div>
          )}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 py-6">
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