import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Calculator } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { Input } from '@/components/ui/input';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const GRADE_INFO = {
  'Excellent':         { color: 'text-green-400',  bg: 'bg-green-400/10',  border: 'border-green-400/30'  },
  'Good':              { color: 'text-blue-400',   bg: 'bg-blue-400/10',   border: 'border-blue-400/30'   },
  'Fair':              { color: 'text-yellow-400', bg: 'bg-yellow-400/10', border: 'border-yellow-400/30' },
  'Needs Improvement': { color: 'text-orange-400', bg: 'bg-orange-400/10', border: 'border-orange-400/30' },
  'Critical':          { color: 'text-red-400',    bg: 'bg-red-400/10',    border: 'border-red-400/30'    },
};

export function getGrade(score) {
  if (score >= 90) return 'Excellent';
  if (score >= 80) return 'Good';
  if (score >= 70) return 'Fair';
  if (score >= 60) return 'Needs Improvement';
  return 'Critical';
}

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

const generateRowId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `qc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

const TODAY = new Date().toISOString().split('T')[0];

const EMPTY_FORM = {
  admin_qc_id: '', admin_qc_name: '', tutor_id: '', tutor_name: '', tutor_photo: '', tutor_telegram: '',
  period: 1, period_month: new Date().getMonth() + 1, period_year: new Date().getFullYear(),
  record_date: TODAY,
  aspect_scores: {}, notes: ''
};

export function QCEvalFormDialog({ open, onOpenChange, editing, admins = [], tutors = [], onSaved }) {
  const { toast } = useToast();
  const [aspects, setAspects] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    supabase
      .from('QCEvaluationAspect')
      .select('id, aspect_name, weight_percentage, score_1_description, score_2_description, score_3_description, score_4_description, score_5_description, order_index')
      .order('order_index', { ascending: true })
      .then(({ data }) => {
        const sortedAspects = [...(data || [])].sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
        setAspects(sortedAspects);
      });
  }, [open]);

  // Sinkronkan form saat dialog dibuka atau daftar admins/tutors/aspects selesai dimuat
  useEffect(() => {
    if (!open) return;

    if (!editing) {
      setForm(EMPTY_FORM);
      return;
    }

    const parsedScores = parseJsonObject(editing.aspect_scores);

    // Resolve Admin QC berdasarkan ID atau Nama
    const matchedAdmin =
      admins.find(a => editing.admin_qc_id && String(a.id) === String(editing.admin_qc_id)) ||
      admins.find(a => editing.admin_qc_name && a.full_name?.toLowerCase().trim() === editing.admin_qc_name.toLowerCase().trim());

    const resolvedAdminId = matchedAdmin
      ? String(matchedAdmin.id)
      : (editing.admin_qc_id ? String(editing.admin_qc_id) : (editing.admin_qc_name ? `legacy_admin:${editing.admin_qc_name}` : ''));

    const resolvedAdminName = matchedAdmin?.full_name || editing.admin_qc_name || '';

    // Resolve Tutor berdasarkan ID atau Nama
    const matchedTutor =
      tutors.find(t => editing.tutor_id && String(t.id) === String(editing.tutor_id)) ||
      tutors.find(t => editing.tutor_name && t.full_name?.toLowerCase().trim() === editing.tutor_name.toLowerCase().trim());

    const resolvedTutorId = matchedTutor
      ? String(matchedTutor.id)
      : (editing.tutor_id ? String(editing.tutor_id) : (editing.tutor_name ? `legacy_tutor:${editing.tutor_name}` : ''));

    const resolvedTutorName = matchedTutor?.full_name || editing.tutor_name || '';

    setForm({
      ...EMPTY_FORM,
      ...editing,
      admin_qc_id: resolvedAdminId,
      admin_qc_name: resolvedAdminName,
      tutor_id: resolvedTutorId,
      tutor_name: resolvedTutorName,
      tutor_photo: matchedTutor?.photo_url || editing.tutor_photo || '',
      tutor_telegram: matchedTutor?.telegram_account || editing.tutor_telegram || '',
      period: Number(editing.period) || 1,
      period_month: Number(editing.period_month) || new Date().getMonth() + 1,
      period_year: Number(editing.period_year) || new Date().getFullYear(),
      record_date: editing.record_date ? String(editing.record_date).slice(0, 10) : TODAY,
      aspect_scores: parsedScores,
    });
  }, [editing, open, admins, tutors]);

  // Daftar opsi dropdown dengan fallback jika admin/tutor lama tidak ada di daftar aktif
  const adminOptions = useMemo(() => {
    if (!form.admin_qc_id || admins.some(a => String(a.id) === String(form.admin_qc_id))) {
      return admins;
    }
    return [
      { id: form.admin_qc_id, full_name: form.admin_qc_name || 'Unknown Admin QC' },
      ...admins,
    ];
  }, [admins, form.admin_qc_id, form.admin_qc_name]);

  const tutorOptions = useMemo(() => {
    if (!form.tutor_id || tutors.some(t => String(t.id) === String(form.tutor_id))) {
      return tutors;
    }
    return [
      { id: form.tutor_id, full_name: form.tutor_name || 'Unknown Tutor' },
      ...tutors,
    ];
  }, [tutors, form.tutor_id, form.tutor_name]);

  const findAspectEntry = (scoresObj, asp) => {
    if (!scoresObj || typeof scoresObj !== 'object') return null;

    // 1. Cocokkan langsung berdasarkan aspect_name atau id
    if (scoresObj[asp.aspect_name] !== undefined) return scoresObj[asp.aspect_name];
    if (scoresObj[String(asp.id)] !== undefined) return scoresObj[String(asp.id)];

    // 2. Cocokkan case-insensitive / trim pada key
    const targetName = (asp.aspect_name || '').toLowerCase().trim();
    const matchedKey = Object.keys(scoresObj).find(
      k => k.toLowerCase().trim() === targetName || String(k).trim() === String(asp.id).trim()
    );
    return matchedKey ? scoresObj[matchedKey] : null;
  };

  const getScoreOf = (asp) => {
    const scoresObj = parseJsonObject(form.aspect_scores);
    const entry = findAspectEntry(scoresObj, asp);
    if (entry === null || entry === undefined) return 0;
    if (typeof entry === 'object') {
      return Number(entry.point ?? entry.score ?? entry.value ?? 0) || 0;
    }
    return Number(entry) || 0;
  };

  const calcScore = () => {
    if (aspects.length === 0 && editing?.evaluation_score != null) {
      return Number(editing.evaluation_score) || 0;
    }
    let total = 0;
    aspects.forEach(asp => {
      const score = getScoreOf(asp);
      total += (score / 5) * (asp.weight_percentage || 0);
    });
    return Math.floor(total * 10) / 10;
  };

  const generateAutoNotes = () => {
    const low = aspects.filter(a => {
      const s = getScoreOf(a);
      return s > 0 && s <= 2;
    });
    const excellent = aspects.filter(a => getScoreOf(a) === 5);
    let notes = '';
    if (excellent.length > 0) notes += `Excellent in: ${excellent.map(a => a.aspect_name).join(', ')}. `;
    if (low.length > 0) notes += `Needs improvement in: ${low.map(a => a.aspect_name).join(', ')}.`;
    if (!notes) notes = 'Tutor has demonstrated satisfactory performance across all evaluated aspects.';
    return notes;
  };

  const handleTutorChange = (id) => {
    const t = tutorOptions.find(u => String(u.id) === String(id));
    if (t) {
      setForm(f => ({
        ...f,
        tutor_id: String(t.id).startsWith('legacy_tutor:') ? (editing?.tutor_id || '') : String(t.id),
        tutor_name: t.full_name,
        tutor_photo: t.photo_url || f.tutor_photo || '',
        tutor_telegram: t.telegram_account || f.tutor_telegram || '',
      }));
    }
  };

  const handleAdminChange = (id) => {
    const a = adminOptions.find(u => String(u.id) === String(id));
    if (a) {
      setForm(f => ({
        ...f,
        admin_qc_id: String(a.id).startsWith('legacy_admin:') ? (editing?.admin_qc_id || '') : String(a.id),
        admin_qc_name: a.full_name,
      }));
    }
  };

  const applyEditFilter = (query) => {
    if (editing?.id) return query.eq('id', editing.id);
    let q = query;
    if (editing?.tutor_id) q = q.eq('tutor_id', editing.tutor_id);
    if (editing?.period) q = q.eq('period', Number(editing.period));
    if (editing?.period_month) q = q.eq('period_month', Number(editing.period_month));
    if (editing?.period_year) q = q.eq('period_year', Number(editing.period_year));
    return q;
  };

  const handleSave = async () => {
    const score = calcScore();
    const grade = getGrade(score);
    const autoNotes = generateAutoNotes();
    setSaving(true);
    const nowIso = new Date().toISOString();

    const cleanTutorId = String(form.tutor_id || '').startsWith('legacy_tutor:') ? (editing?.tutor_id || '') : form.tutor_id;
    const cleanAdminId = String(form.admin_qc_id || '').startsWith('legacy_admin:') ? (editing?.admin_qc_id || '') : form.admin_qc_id;

    // Normalisasi aspect_scores agar tersimpan rapi dengan key aspect_name
    const normalizedScores = { ...parseJsonObject(form.aspect_scores) };
    aspects.forEach(asp => {
      const currentVal = getScoreOf(asp);
      if (currentVal > 0) {
        normalizedScores[asp.aspect_name] = {
          point: currentVal,
          description: asp[`score_${currentVal}_description`] || '',
        };
      }
    });

    const payload = {
      id: editing?.id || generateRowId(),
      admin_qc_id: cleanAdminId,
      admin_qc_name: form.admin_qc_name,
      tutor_id: cleanTutorId,
      tutor_name: form.tutor_name,
      tutor_photo: form.tutor_photo || '',
      tutor_telegram: form.tutor_telegram || '',
      period: Number(form.period),
      period_month: Number(form.period_month),
      period_year: Number(form.period_year),
      record_date: form.record_date || TODAY,
      aspect_scores: normalizedScores,
      notes: form.notes || '',
      evaluation_score: score,
      final_grade: grade,
      auto_generated_notes: autoNotes,
      updated_date: nowIso,
    };

    try {
      if (editing) {
        if (!editing.id && !editing.tutor_id) {
          throw new Error('Cannot safely identify QC record to update (missing ID).');
        }
        const { error } = await applyEditFilter(supabase.from('QCRecord').update(payload));
        if (error) throw error;
        toast({ title: 'QC record updated', description: `Evaluation for ${payload.tutor_name} has been updated.` });
      } else {
        const { error } = await supabase.from('QCRecord').insert([{ ...payload, created_date: nowIso }]);
        if (error) throw error;
        toast({ title: 'QC record created', description: `Evaluation for ${payload.tutor_name} has been saved.` });
      }
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast({ title: 'Failed to save QC record', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const score = calcScore();
  const grade = getGrade(score);
  const gradeStyle = GRADE_INFO[grade] || GRADE_INFO['Fair'];
  const parsedScores = parseJsonObject(form.aspect_scores);
  const filledCount = aspects.filter(asp => getScoreOf(asp) > 0).length;
  const years = Array.from({ length: 10 }, (_, i) => new Date().getFullYear() - 2 + i);

  const SCORE_LABEL_COLORS = ['', 'text-red-400', 'text-orange-400', 'text-yellow-400', 'text-blue-400', 'text-green-400'];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit QC Evaluation' : 'New QC Evaluation'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-5 pt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5 col-span-2">
              <Label>Record Date</Label>
              <Input
                type="date"
                value={form.record_date || TODAY}
                onChange={e => setForm(f => ({ ...f, record_date: e.target.value }))}
                className="bg-muted border-border"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Admin QC</Label>
              <Select value={form.admin_qc_id ? String(form.admin_qc_id) : ''} onValueChange={handleAdminChange}>
                <SelectTrigger className="bg-muted border-border"><SelectValue placeholder="Select Admin QC" /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {adminOptions.map(a => <SelectItem key={String(a.id)} value={String(a.id)}>{a.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Tutor</Label>
              <Select value={form.tutor_id ? String(form.tutor_id) : ''} onValueChange={handleTutorChange}>
                <SelectTrigger className="bg-muted border-border"><SelectValue placeholder="Select Tutor" /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {tutorOptions.map(t => <SelectItem key={String(t.id)} value={String(t.id)}>{t.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Period</Label>
              <Select value={String(form.period)} onValueChange={v => setForm(f => ({ ...f, period: Number(v) }))}>
                <SelectTrigger className="bg-muted border-border"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="1">Period 1 (Day 1–15)</SelectItem>
                  <SelectItem value="2">Period 2 (Day 16–31)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Month</Label>
                <Select value={String(form.period_month)} onValueChange={v => setForm(f => ({ ...f, period_month: Number(v) }))}>
                  <SelectTrigger className="bg-muted border-border"><SelectValue /></SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    {MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Year</Label>
                <Select value={String(form.period_year)} onValueChange={v => setForm(f => ({ ...f, period_year: Number(v) }))}>
                  <SelectTrigger className="bg-muted border-border"><SelectValue /></SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className={`flex items-center justify-between p-4 rounded-xl border ${gradeStyle.bg} ${gradeStyle.border}`}>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Calculator className="w-4 h-4" />
              <span>{filledCount}/{aspects.length} aspects filled</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-1.5">
                <div className="text-3xl font-bold text-foreground">{Math.round(score)}</div>
                <div className="text-sm text-muted-foreground font-medium">/ 100</div>
              </div>
              <div className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${gradeStyle.bg} ${gradeStyle.color} ${gradeStyle.border} border`}>
                {filledCount > 0 ? grade : '—'}
              </div>
            </div>
          </div>

          {aspects.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm bg-muted/30 rounded-xl">
              No evaluation aspects found. Add them in the <strong>QC Evaluation Aspects</strong> page.
            </div>
          ) : (
            <div className="space-y-2">
              <Label className="text-sm font-semibold">Evaluation Aspects</Label>
              {aspects.map((asp, i) => {
                const selectedScore = getScoreOf(asp);
                const entry = findAspectEntry(parsedScores, asp);
                const desc = selectedScore
                  ? ((entry && typeof entry === 'object' ? entry.description : null) || asp[`score_${selectedScore}_description`])
                  : null;
                return (
                  <div key={asp.id} className="bg-muted/40 rounded-xl p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-5 shrink-0">{i + 1}.</span>
                      <span className="text-sm font-medium text-foreground flex-1">{asp.aspect_name}</span>
                      <span className="text-xs text-primary font-semibold shrink-0">({asp.weight_percentage}%)</span>
                      <Select
                        value={selectedScore ? String(selectedScore) : ''}
                        onValueChange={v => setForm(f => ({
                          ...f,
                          aspect_scores: {
                            ...parseJsonObject(f.aspect_scores),
                            [asp.aspect_name]: { point: Number(v), description: asp[`score_${v}_description`] || '' },
                          },
                        }))}
                      >
                        <SelectTrigger className="w-28 bg-card border-border text-sm h-8 shrink-0">
                          <SelectValue placeholder="Score" />
                        </SelectTrigger>
                        <SelectContent className="bg-card border-border">
                          {[1,2,3,4,5].map(s => (
                            <SelectItem key={s} value={String(s)}>
                              <span className={SCORE_LABEL_COLORS[s]}>Score {s}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {desc && (
                      <div className="ml-5 text-xs text-muted-foreground bg-card/60 rounded-lg px-3 py-2 italic border border-border/50">
                        {desc}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Additional Notes (optional)</Label>
            <textarea
              value={form.notes || ''}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground resize-none h-20 focus:outline-none focus:ring-1 focus:ring-ring"
              placeholder="Additional notes from Admin QC..."
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="border-border">Cancel</Button>
            <Button onClick={handleSave} disabled={saving || !form.tutor_id} className="bg-primary hover:bg-primary/90">
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editing ? 'Update' : 'Save'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default QCEvalFormDialog;