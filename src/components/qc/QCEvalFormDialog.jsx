import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAppAuth } from '@/lib/AppAuthContext';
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
    const trimmed = val.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed === '""' || trimmed === '{}') {
      return {};
    }
    try {
      let parsed = JSON.parse(trimmed);
      while (typeof parsed === 'string') {
        parsed = JSON.parse(parsed);
      }
      if (Array.isArray(parsed)) {
        const obj = {};
        parsed.forEach((item, idx) => {
          if (item && typeof item === 'object') {
            const k = item.aspect_name || item.name || item.aspect || item.aspect_id || item.id || String(idx);
            obj[k] = item;
          } else if (typeof item === 'number') {
            obj[String(idx)] = item;
          }
        });
        return obj;
      }
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

const normalizeText = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/^\d+[\.\)\-\s]+/, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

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
  const { currentUser } = useAppAuth();
  const [aspects, setAspects] = useState([]);
  const [freshRecord, setFreshRecord] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // 1. Muat daftar aspek QC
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

  // 2. Ambil baris lengkap langsung dari D1 saat mode Edit dibuka
  useEffect(() => {
    if (!open || !editing) {
      setFreshRecord(null);
      return;
    }

    let cancelled = false;
    setFreshRecord(editing);

    if (editing.id) {
      supabase
        .from('QCRecord')
        .select('*')
        .eq('id', editing.id)
        .maybeSingle()
        .then(({ data }) => {
          if (!cancelled && data) {
            setFreshRecord({ ...editing, ...data });
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [open, editing]);

  // 3. Hidrasi seluruh field form (Admin QC, Tutor, dan Skor Per-Aspek)
  useEffect(() => {
    if (!open) return;

    const target = freshRecord || editing;
    if (!target) {
      setForm({
        ...EMPTY_FORM,
        admin_qc_id: currentUser?.id ? String(currentUser.id) : '',
        admin_qc_name: currentUser?.full_name || '',
      });
      return;
    }

    const rawScores = {
      ...parseJsonObject(target.manual_assessments),
      ...parseJsonObject(target.qc_assessments),
      ...parseJsonObject(target.aspect_scores),
    };

    const hydratedScores = { ...rawScores };

    if (aspects.length > 0) {
      const rawKeys = Object.keys(rawScores);
      const rawValues = Object.values(rawScores);

      aspects.forEach((asp, idx) => {
        let entry = null;

        if (rawScores[asp.aspect_name] !== undefined) {
          entry = rawScores[asp.aspect_name];
        } else if (rawScores[String(asp.id)] !== undefined) {
          entry = rawScores[String(asp.id)];
        } else {
          const targetNorm = normalizeText(asp.aspect_name);
          const matchedKey = rawKeys.find((k) => {
            const kNorm = normalizeText(k);
            return (
              kNorm === targetNorm ||
              (targetNorm && kNorm && (kNorm.includes(targetNorm) || targetNorm.includes(kNorm)))
            );
          });

          if (matchedKey) {
            entry = rawScores[matchedKey];
          } else if (rawKeys.length === aspects.length && rawKeys.every((k) => /^\d+$/.test(k))) {
            entry = rawValues[idx];
          }
        }

        let pt = 0;
        let desc = '';
        if (entry !== null && entry !== undefined) {
          if (typeof entry === 'object') {
            pt = Number(entry.point ?? entry.score ?? entry.value ?? entry.rating ?? 0) || 0;
            desc = entry.description || entry.note || '';
          } else {
            pt = Number(entry) || 0;
          }
        }

        if (pt >= 1 && pt <= 5) {
          const roundedPt = Math.round(pt);
          hydratedScores[asp.aspect_name] = {
            point: roundedPt,
            description: desc || asp[`score_${roundedPt}_description`] || '',
          };
        }
      });

      // Fallback cerdas: jika record lama D1 memiliki evaluation_score tapi JSON aspek kosong
      const hasAnyPoint = aspects.some((asp) => (hydratedScores[asp.aspect_name]?.point || 0) > 0);
      if (!hasAnyPoint && target.evaluation_score !== null && target.evaluation_score !== undefined && Number(target.evaluation_score) > 0) {
        const targetScore = Number(target.evaluation_score);
        const estPoint = Math.min(5, Math.max(1, Math.round((targetScore / 100) * 5)));
        aspects.forEach((asp) => {
          hydratedScores[asp.aspect_name] = {
            point: estPoint,
            description: asp[`score_${estPoint}_description`] || '',
          };
        });
      }
    }

    // Resolve Admin QC berdasarkan ID, Nama, atau created_by_id
    const matchedAdmin =
      admins.find(a => target.admin_qc_id && String(a.id) === String(target.admin_qc_id)) ||
      admins.find(a => target.created_by_id && String(a.id) === String(target.created_by_id)) ||
      admins.find(a => target.admin_qc_name && a.full_name?.toLowerCase().trim() === target.admin_qc_name.toLowerCase().trim());

    const resolvedAdminId = matchedAdmin
      ? String(matchedAdmin.id)
      : (target.admin_qc_id
          ? String(target.admin_qc_id)
          : (target.admin_qc_name
              ? `legacy_admin:${target.admin_qc_name}`
              : (currentUser?.id ? String(currentUser.id) : '')));

    const resolvedAdminName = matchedAdmin?.full_name || target.admin_qc_name || currentUser?.full_name || '';

    // Resolve Tutor berdasarkan ID atau Nama
    const matchedTutor =
      tutors.find(t => target.tutor_id && String(t.id) === String(target.tutor_id)) ||
      tutors.find(t => target.tutor_name && t.full_name?.toLowerCase().trim() === target.tutor_name.toLowerCase().trim());

    const resolvedTutorId = matchedTutor
      ? String(matchedTutor.id)
      : (target.tutor_id ? String(target.tutor_id) : (target.tutor_name ? `legacy_tutor:${target.tutor_name}` : ''));

    const resolvedTutorName = matchedTutor?.full_name || target.tutor_name || '';

    setForm({
      ...EMPTY_FORM,
      ...target,
      admin_qc_id: resolvedAdminId,
      admin_qc_name: resolvedAdminName,
      tutor_id: resolvedTutorId,
      tutor_name: resolvedTutorName,
      tutor_photo: matchedTutor?.photo_url || target.tutor_photo || '',
      tutor_telegram: matchedTutor?.telegram_account || target.tutor_telegram || '',
      period: Number(target.period) || 1,
      period_month: Number(target.period_month) || new Date().getMonth() + 1,
      period_year: Number(target.period_year) || new Date().getFullYear(),
      record_date: target.record_date ? String(target.record_date).slice(0, 10) : TODAY,
      aspect_scores: hydratedScores,
    });
  }, [editing, freshRecord, open, admins, tutors, aspects, currentUser]);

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

  const getScoreOf = (asp) => {
    const scoresObj = parseJsonObject(form.aspect_scores);
    const entry = scoresObj[asp.aspect_name] ?? scoresObj[String(asp.id)];
    if (entry === null || entry === undefined) return 0;
    if (typeof entry === 'object') {
      return Number(entry.point ?? entry.score ?? entry.value ?? entry.rating ?? 0) || 0;
    }
    return Number(entry) || 0;
  };

  const calcScore = () => {
    if (aspects.length === 0 && (freshRecord || editing)?.evaluation_score != null) {
      return Number((freshRecord || editing).evaluation_score) || 0;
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
    const target = freshRecord || editing;
    if (target?.id) return query.eq('id', target.id);
    let q = query;
    if (target?.tutor_id) q = q.eq('tutor_id', target.tutor_id);
    if (target?.period) q = q.eq('period', Number(target.period));
    if (target?.period_month) q = q.eq('period_month', Number(target.period_month));
    if (target?.period_year) q = q.eq('period_year', Number(target.period_year));
    return q;
  };

  const handleSave = async () => {
    const score = calcScore();
    const grade = getGrade(score);
    const autoNotes = generateAutoNotes();
    setSaving(true);
    const nowIso = new Date().toISOString();
    const target = freshRecord || editing;

    const cleanTutorId = String(form.tutor_id || '').startsWith('legacy_tutor:') ? (target?.tutor_id || '') : form.tutor_id;
    const cleanAdminId = String(form.admin_qc_id || '').startsWith('legacy_admin:') ? (target?.admin_qc_id || '') : form.admin_qc_id;

    const normalizedScores = {};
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
      id: target?.id || generateRowId(),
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
      evaluation_score: score,
      final_grade: grade,
      auto_generated_notes: autoNotes,
      notes: form.notes || '',
      is_sample: 0,
      updated_date: nowIso,
    };

    try {
      if (target) {
        if (!target.id && !target.tutor_id) {
          throw new Error('Cannot safely identify QC record to update (missing ID).');
        }
        const { error } = await applyEditFilter(supabase.from('QCRecord').update(payload));
        if (error) throw error;
        toast({ title: 'QC record updated', description: `Evaluation for ${payload.tutor_name} has been updated.` });
      } else {
        const { error } = await supabase.from('QCRecord').insert([{
          ...payload,
          created_date: nowIso,
          created_by_id: cleanAdminId || (currentUser?.id ? String(currentUser.id) : null),
        }]);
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
                const entry = parsedScores[asp.aspect_name] ?? parsedScores[String(asp.id)];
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