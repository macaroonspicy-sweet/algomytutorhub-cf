import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  BarChart2,
  CalendarCheck,
  Percent,
  ShieldCheck,
  Star,
  BookOpen,
  Users,
  Sparkles,
  Bell,
  Search,
  FileSpreadsheet,
  Upload,
  Loader2,
  ArrowUpRight,
  FileUp,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { toast } from 'sonner';

const MONTHS = [
  { value: '1', label: 'January' },
  { value: '2', label: 'February' },
  { value: '3', label: 'March' },
  { value: '4', label: 'April' },
  { value: '5', label: 'May' },
  { value: '6', label: 'June' },
  { value: '7', label: 'July' },
  { value: '8', label: 'August' },
  { value: '9', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

const MONTH_NAME_MAP = {
  jan: 1, january: 1, januari: 1,
  feb: 2, february: 2, februari: 2,
  mar: 3, march: 3, maret: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, june: 6, juni: 6,
  jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agustus: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, oktober: 10,
  nov: 11, november: 11,
  dec: 12, december: 12, desember: 12,
};

const MEETING_WEIGHT = 0.25;
const FEEDBACK_WEIGHT = 0.25;
const DAILY_WEIGHT = 0.25;
const PROJECT_COMPLETION_WEIGHT = 0.25;
const USE_PREV_MONTH_FOR_QC = false;

const SCHEDULE_COLUMNS =
  'id, lesson_date, lesson_time, lesson_month, lesson_year, lesson_number, lesson_title, group_id, group_title, attendance_pct, students_count, students_raw, students_attended, lesson_teacher, group_type, course, format, is_test_group, is_conducted';

const FEEDBACK_COLUMNS =
  'id, tutor_name, status, is_sample, lesson_number, notes, is_done, week_start_date, created_date, month, course_name, class_code, class_name';

const QC_COLUMNS =
  'id, tutor_name, evaluation_score, period, period_month, period_year, record_date, created_date, is_sample';

const getDateBounds = (yearStr, monthStr) => {
  if (yearStr === 'all') return null;
  const year = Number(yearStr);
  if (Number.isNaN(year)) return null;

  if (monthStr === 'all') {
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
    };
  }

  const month = Number(monthStr);
  if (Number.isNaN(month) || month < 1 || month > 12) return null;
  const mm = String(month).padStart(2, '0');
  const lastDay = String(new Date(year, month, 0).getDate()).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${lastDay}`,
  };
};

// Otomatis menentukan W1 (1-7), W2 (8-14), W3 (15-21), W4 (22-End) dari tanggal hari ini
const getAutoWeekFromDate = (dateObj = new Date()) => {
  const day = dateObj.getDate();
  if (day <= 7) return 'W1';
  if (day <= 14) return 'W2';
  if (day <= 21) return 'W3';
  return 'W4';
};

const normalizeName = (name) =>
  (name || '')
    .toLowerCase()
    .replace(/\b(binti|bin|md|mohd|muhammad)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();

const isSameTutor = (a, b) => {
  if (!a || !b) return false;
  const cleanA = a.toLowerCase().trim();
  const cleanB = b.toLowerCase().trim();
  if (cleanA === cleanB) return true;
  if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return true;
  const normA = normalizeName(a);
  const normB = normalizeName(b);
  return normA.length > 4 && normB.length > 4 && (normA.includes(normB) || normB.includes(normA));
};

const normalizeAttendanceStatus = (status) => {
  const val = String(status || '').trim().toLowerCase();
  if (val === 'present') return 'Present';
  if (val === 'excused') return 'Excused';
  return 'Absent';
};

const parseMonthNumber = (rawMonth) => {
  if (rawMonth === null || rawMonth === undefined || rawMonth === '') return null;
  const num = Number(rawMonth);
  if (!Number.isNaN(num) && num >= 1 && num <= 12) return num;
  const str = String(rawMonth).trim().toLowerCase();
  if (MONTH_NAME_MAP[str]) return MONTH_NAME_MAP[str];
  for (const [key, val] of Object.entries(MONTH_NAME_MAP)) {
    if (str.includes(key)) return val;
  }
  return null;
};

const extractYearMonthDay = (rawDate) => {
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  const isoMatch = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return {
      year: Number(isoMatch[1]),
      month: Number(isoMatch[2]),
      day: Number(isoMatch[3]),
    };
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000) {
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth() + 1,
      day: parsed.getDate(),
    };
  }
  return null;
};

const isLessonFourMultiple = (assignment) => {
  if (assignment.lesson_number !== null && assignment.lesson_number !== undefined && assignment.lesson_number !== '') {
    const num = Number(assignment.lesson_number);
    return !Number.isNaN(num) && num > 0 && num % 4 === 0;
  }
  const match = String(assignment.notes || '').match(/lesson\s*(\d+)/i);
  if (match) {
    const num = Number(match[1]);
    return !Number.isNaN(num) && num > 0 && num % 4 === 0;
  }
  return true;
};

const getFeedbackScore = (assignment) => {
  const st = String(assignment.status || '').trim().toLowerCase();
  if (st === 'done_overdue' || st === 'overdue_done' || st === 'late') return 75;
  if (
    assignment.is_done === true ||
    st === 'completed' ||
    st === 'done' ||
    st === 'submitted'
  ) {
    return 100;
  }
  return 0;
};

const parseLeadingInt = (val) => {
  const cleaned = String(val ?? '').replace(/\u00a0/g, ' ').trim();
  const match = cleaned.match(/^(\d+)/);
  return match ? Number(match[1]) : 0;
};

const parsePercentNumber = (val) => {
  const cleaned = String(val ?? '').replace('%', '').trim();
  const num = Number(cleaned);
  return Number.isNaN(num) ? 0 : num;
};

const shouldIgnoreZeroEmptyRecord = (record) => {
  if (!record) return false;

  const pct =
    record.attendance_pct !== undefined && record.attendance_pct !== null
      ? parsePercentNumber(record.attendance_pct)
      : 0;

  const compactRaw = String(record.students_raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();

  const attended = Number(record.students_attended) || 0;

  const isZeroPct = pct === 0;
  const isZeroRaw = compactRaw === '0(0)' || compactRaw === '0' || compactRaw === '';
  const isZeroAttended = attended === 0;

  return isZeroPct && isZeroRaw && isZeroAttended;
};

const parseExpectedStudentsCount = (r) => {
  const rawCount = parseLeadingInt(r.students_raw);
  if (rawCount > 0) return rawCount;

  const direct = Number(r.students_count);
  if (!Number.isNaN(direct) && direct > 0) return direct;

  const attended = Number(r.students_attended) || 0;
  if (attended >= 1) return attended;

  return 0;
};

const isLessonConducted = (r) => {
  const attended = Number(r.students_attended) || 0;
  if (r.is_conducted === true) return attended >= 1;
  if (r.is_conducted === false) return false;
  const pct = parsePercentNumber(r.attendance_pct);
  return pct > 0 && attended >= 1;
};

const getWeekBucket = (dateStr) => {
  if (!dateStr) return 'W1';
  const ymd = extractYearMonthDay(dateStr);
  const day = ymd ? ymd.day : Number(String(dateStr).split('-')[2] || 1);
  if (day <= 7) return 'W1';
  if (day <= 14) return 'W2';
  if (day <= 21) return 'W3';
  return 'W4';
};

const getWeekLabel = (dateStr) => {
  if (!dateStr) return null;
  const match = String(dateStr).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const day = Number(match[3]);
  if (day >= 1 && day <= 7) return 'Week 1';
  if (day >= 8 && day <= 14) return 'Week 2';
  if (day >= 15 && day <= 21) return 'Week 3';
  if (day >= 22) return 'Week 4';
  return null;
};

const getCourseLabel = (r) => {
  const direct =
    r.course ||
    r.course_name ||
    r.program_name ||
    r.program ||
    r.subject ||
    r.track ||
    r.course_title;
  if (direct && String(direct).trim()) return String(direct).trim();

  const label = `${r.group_title || ''} ${r.group_code || ''} ${r.class_code || ''} ${r.class_name || ''}`.trim();
  const match = label.match(/\b(VP|PS|PP|GDJ|GDS|GD|RB|DL|BW|AI|WEB|PY|ME)\b/i);
  if (match) return match[1].toUpperCase();

  return 'Uncategorized';
};

const normalizeFormat = (raw) => {
  const f = String(raw || '').toLowerCase();
  if (f.includes('intens')) return 'Intensive';
  if (f.includes('indiv') || f.includes('1-1') || f.includes('1on1') || f.includes('private')) {
    return 'Individual';
  }
  return 'Group';
};

const getGroupFormat = (r) => {
  const rawFormat =
    r.group_type ||
    r.format ||
    r.group_format ||
    r.course_format ||
    r.class_format ||
    r.class_type ||
    r.type ||
    r.group_title ||
    r.group_code ||
    '';
  return normalizeFormat(rawFormat);
};

const pickCell = (row, keys) => {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return row[k];
    }
  }
  const rowKeys = Object.keys(row || {});
  for (const target of keys) {
    const cleanTarget = target.trim().toLowerCase();
    const matchedKey = rowKeys.find((rk) => rk.trim().toLowerCase() === cleanTarget);
    if (
      matchedKey &&
      row[matchedKey] !== undefined &&
      row[matchedKey] !== null &&
      String(row[matchedKey]).trim() !== ''
    ) {
      return row[matchedKey];
    }
  }
  return '';
};

const resolveLessonTitle = (row, groupTitle = '', lessonNumber = null) => {
  const rawTitle = String(
    pickCell(row, [
      'Next lesson',
      'lesson_title',
      'Lesson Title',
      'Lesson Topic',
      'lesson_topic',
      'Topic',
      'Title',
      'Lesson Name',
      'lesson_name',
    ])
  )
    .replace(/\u00a0/g, ' ')
    .trim();

  if (
    rawTitle &&
    !['null', 'none', 'nan', 'n/a', '-'].includes(rawTitle.toLowerCase())
  ) {
    return rawTitle;
  }

  const cleanGroup = String(groupTitle || '').trim();
  if (cleanGroup && lessonNumber !== null && lessonNumber !== undefined) {
    return `${cleanGroup} — Lesson ${lessonNumber}`;
  }
  if (cleanGroup) return cleanGroup;
  if (lessonNumber !== null && lessonNumber !== undefined) {
    return `Lesson ${lessonNumber}`;
  }
  return 'Untitled Lesson';
};

const excelSerialToDate = (serial) => {
  const utcDays = Math.floor(serial - 25569);
  const utcValue = utcDays * 86400;
  const dateInfo = new Date(utcValue * 1000);
  const fractionalDay = serial - Math.floor(serial) + 0.0000001;
  let totalSeconds = Math.floor(86400 * fractionalDay);
  const seconds = totalSeconds % 60;
  totalSeconds -= seconds;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  return new Date(
    dateInfo.getUTCFullYear(),
    dateInfo.getUTCMonth(),
    dateInfo.getUTCDate(),
    hours,
    minutes,
    seconds
  );
};

const parseIsoDate = (rawVal, preferredMonth = null, forceMonth = false) => {
  if (rawVal === null || rawVal === undefined || rawVal === '') return null;

  const normalizeYearMonthDay = (yyyy, mm, dd) => {
    const finalYear = Number(yyyy);
    let finalMonth = Number(mm);
    let finalDay = Number(dd);

    if (forceMonth && preferredMonth) {
      const targetM = Number(preferredMonth);
      if (finalMonth === targetM && finalDay >= 1 && finalDay <= 31) {
        // sudah sesuai
      } else if (finalDay === targetM && finalMonth >= 1 && finalMonth <= 31) {
        finalDay = finalMonth;
        finalMonth = targetM;
      } else {
        finalMonth = targetM;
      }
    }

    return `${finalYear}-${String(finalMonth).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
  };

  if (typeof rawVal === 'number' && rawVal > 20000 && rawVal < 100000) {
    const d = excelSerialToDate(rawVal);
    if (!Number.isNaN(d.getTime())) {
      return normalizeYearMonthDay(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }
  }

  if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
    return normalizeYearMonthDay(rawVal.getFullYear(), rawVal.getMonth() + 1, rawVal.getDate());
  }

  const str = String(rawVal).replace(/\u00a0/g, ' ').trim();

  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const d = excelSerialToDate(Number(str));
    if (!Number.isNaN(d.getTime())) {
      return normalizeYearMonthDay(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }
  }

  const textMonthMatch1 = str.match(/(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(\d{4})/);
  if (textMonthMatch1) {
    const dd = Number(textMonthMatch1[1]);
    const mNum = MONTH_NAME_MAP[textMonthMatch1[2].toLowerCase()];
    const yyyy = Number(textMonthMatch1[3]);
    if (mNum && dd >= 1 && dd <= 31) {
      return normalizeYearMonthDay(yyyy, mNum, dd);
    }
  }

  const textMonthMatch2 = str.match(/([A-Za-z]{3,9})\s+(\d{1,2})[,\s]+(\d{4})/);
  if (textMonthMatch2) {
    const mNum = MONTH_NAME_MAP[textMonthMatch2[1].toLowerCase()];
    const dd = Number(textMonthMatch2[2]);
    const yyyy = Number(textMonthMatch2[3]);
    if (mNum && dd >= 1 && dd <= 31) {
      return normalizeYearMonthDay(yyyy, mNum, dd);
    }
  }

  const ymdMatch = str.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (ymdMatch) {
    return normalizeYearMonthDay(Number(ymdMatch[1]), Number(ymdMatch[2]), Number(ymdMatch[3]));
  }

  const dmyOrMdyMatch = str.match(/(\d{1,2})([./-])(\d{1,2})\2(\d{4})/);
  if (dmyOrMdyMatch) {
    const part1 = Number(dmyOrMdyMatch[1]);
    const sep = dmyOrMdyMatch[2];
    const part2 = Number(dmyOrMdyMatch[3]);
    const yyyy = Number(dmyOrMdyMatch[4]);

    let mm = part2;
    let dd = part1;

    if (part1 > 12) {
      dd = part1;
      mm = part2;
    } else if (part2 > 12) {
      mm = part1;
      dd = part2;
    } else if (preferredMonth && part2 === Number(preferredMonth)) {
      dd = part1;
      mm = part2;
    } else if (preferredMonth && part1 === Number(preferredMonth)) {
      mm = part1;
      dd = part2;
    } else if (sep === '.' || sep === '/' || sep === '-') {
      dd = part1;
      mm = part2;
    }

    return normalizeYearMonthDay(yyyy, mm, dd);
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000) {
    return normalizeYearMonthDay(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
  }

  return null;
};

const parseLessonTime = (rawTime, rawDatetime) => {
  if (typeof rawDatetime === 'number' && rawDatetime > 20000) {
    const d = excelSerialToDate(rawDatetime);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
  }
  const source = `${String(rawTime || '').trim()} ${String(rawDatetime || '').trim()}`;
  const match = source.match(/(\d{1,2}:\d{2})/);
  if (!match) return null;
  const [hh, mm] = match[1].split(':');
  return `${hh.padStart(2, '0')}:${mm}`;
};

const formatLessonDatetime = (rawDatetime, isoDate, lessonTime) => {
  if (typeof rawDatetime === 'number' && rawDatetime > 20000) {
    const d = excelSerialToDate(rawDatetime);
    if (!Number.isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
    }
  }
  if (rawDatetime instanceof Date && !Number.isNaN(rawDatetime.getTime())) {
    const dd = String(rawDatetime.getDate()).padStart(2, '0');
    const mm = String(rawDatetime.getMonth() + 1).padStart(2, '0');
    const yyyy = rawDatetime.getFullYear();
    const hh = String(rawDatetime.getHours()).padStart(2, '0');
    const min = String(rawDatetime.getMinutes()).padStart(2, '0');
    return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
  }
  const dtStr = String(rawDatetime || '').trim();
  if (dtStr) return dtStr;
  if (isoDate && lessonTime) {
    const [yyyy, mm, dd] = isoDate.split('-');
    return `${dd}.${mm}.${yyyy} ${lessonTime}`;
  }
  if (isoDate) return isoDate;
  return null;
};

// Lightweight SVG Sparkline (replaces 4 heavy Recharts ResizeObserver instances on KPI cards)
function MiniSparkline({ data, dataKey = 'value', stroke = '#6366f1' }) {
  const values = (data || []).map((d) => Number(d?.[dataKey]) || 0);
  if (values.length === 0) return <div className="w-24 h-11 flex-shrink-0" />;

  const width = 96;
  const height = 44;
  const pad = 6;
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal || 1;

  const coords = values.map((val, idx) => {
    const x =
      values.length === 1
        ? width / 2
        : pad + (idx / (values.length - 1)) * (width - pad * 2);
    const y =
      maxVal === minVal
        ? height / 2
        : height - pad - ((val - minVal) / range) * (height - pad * 2);
    return { x, y };
  });

  const pointsAttr = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="w-24 h-11 flex-shrink-0">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pointsAttr}
        />
        {coords.map((p, idx) => (
          <circle
            key={idx}
            cx={p.x}
            cy={p.y}
            r="2.5"
            fill="#ffffff"
            stroke={stroke}
            strokeWidth="2"
          />
        ))}
      </svg>
    </div>
  );
}

function HeroBentoCard({
  icon: Icon,
  iconBg,
  value,
  title,
  subtitle,
  sparkData,
  sparkStroke,
  progressPct = 0,
  barColor,
  badges = [],
  onViewChart,
}) {
  return (
    <div className="bg-card border border-border rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${iconBg}`}>
            <Icon className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-2xl xl:text-[26px] font-bold text-foreground leading-tight tracking-tight">
              {value}
            </div>
            <div className="text-xs font-semibold text-foreground mt-0.5 truncate">{title}</div>
            <div className="text-[11px] text-muted-foreground mt-0.5 truncate">{subtitle}</div>
          </div>
        </div>
        <MiniSparkline data={sparkData} stroke={sparkStroke} />
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-secondary overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
            />
          </div>
          <button
            type="button"
            onClick={onViewChart}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-primary transition-colors whitespace-nowrap"
          >
            View Chart <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {badges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {badges.map((b, idx) => (
              <span
                key={idx}
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${b.className}`}
              >
                {b.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TutorAdmin() {
  const fileInputRef = useRef(null);
  const now = useMemo(() => new Date(), []);

  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedImportFile, setSelectedImportFile] = useState(null);
  const [parsedPreviewCount, setParsedPreviewCount] = useState(0);
  const [sampleDatePreview, setSampleDatePreview] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [importTargetMonth, setImportTargetMonth] = useState(String(now.getMonth() + 1));
  const [importTargetYear, setImportTargetYear] = useState(String(now.getFullYear()));
  const [forceTargetMonthYear, setForceTargetMonthYear] = useState(true);

  const [schedules, setSchedules] = useState([]);
  const [totalDbRows, setTotalDbRows] = useState(0);
  const [feedbackAssignments, setFeedbackAssignments] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [meetingAttendances, setMeetingAttendances] = useState([]);
  const [qcRecords, setQcRecords] = useState([]);
  const [projectCompletions, setProjectCompletions] = useState([]);

  // Default otomatis mengikuti bulan, tahun, dan week berjalan hari ini (1-7 = W1, 8-14 = W2, dst.)
  const [selectedMonth, setSelectedMonth] = useState(String(now.getMonth() + 1));
  const [selectedYear, setSelectedYear] = useState(String(now.getFullYear()));
  const [selectedWeek, setSelectedWeek] = useState(() => getAutoWeekFromDate(now));
  const [selectedCourse, setSelectedCourse] = useState('all');
  const [selectedTutor, setSelectedTutor] = useState('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [showTestGroups, setShowTestGroups] = useState(false);

  const [activeTab, setActiveTab] = useState('summary');
  const [chartModal, setChartModal] = useState(null);

  // Otomatis menyesuaikan week saat user memilih bulan/tahun berjalan vs bulan lain
  const handleMonthChange = (val) => {
    setSelectedMonth(val);
    const curMonth = String(new Date().getMonth() + 1);
    const curYear = String(new Date().getFullYear());
    if (val === curMonth && (selectedYear === curYear || selectedYear === 'all')) {
      setSelectedWeek(getAutoWeekFromDate(new Date()));
    } else {
      setSelectedWeek('all');
    }
  };

  const handleYearChange = (val) => {
    setSelectedYear(val);
    const curMonth = String(new Date().getMonth() + 1);
    const curYear = String(new Date().getFullYear());
    if (val === curYear && selectedMonth === curMonth) {
      setSelectedWeek(getAutoWeekFromDate(new Date()));
    } else if (val !== curYear) {
      setSelectedWeek('all');
    }
  };

  // Load period-scoped operational data (BoScheduleRecord, WeeklyFeedbackAssignment, TutorMeeting + Attendance, QCRecord)
  const loadData = async (yearFilter = selectedYear, monthFilter = selectedMonth) => {
    setLoading(true);
    try {
      const bounds = getDateBounds(yearFilter, monthFilter);

      const fetchSchedules = async (cols) => {
        let query = supabase
          .from('BoScheduleRecord')
          .select(cols, { count: 'exact' });

        if (yearFilter !== 'all') {
          query = query.eq('lesson_year', Number(yearFilter));
        }
        if (monthFilter !== 'all') {
          query = query.eq('lesson_month', Number(monthFilter));
        }

        const { data, count, error } = await query.limit(3000);
        if (error) throw error;
        return { data: data || [], count };
      };

      const fetchFeedbacks = async (cols) => {
        let query = supabase
          .from('WeeklyFeedbackAssignment')
          .select(cols)
          .or('is_sample.is.null,is_sample.eq.false');

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };

      const fetchMeetings = async () => {
        let query = supabase.from('TutorMeeting').select('id, meeting_date');
        if (bounds) {
          query = query
            .gte('meeting_date', bounds.startDate)
            .lte('meeting_date', bounds.endDate);
        }
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };

      const fetchQc = async (cols) => {
        let query = supabase
          .from('QCRecord')
          .select(cols)
          .or('is_sample.is.null,is_sample.eq.false');

        if (yearFilter !== 'all') {
          if (USE_PREV_MONTH_FOR_QC && monthFilter === '1') {
            query = query.in('period_year', [Number(yearFilter), Number(yearFilter) - 1]);
          } else {
            query = query.eq('period_year', Number(yearFilter));
          }
        }
        if (monthFilter !== 'all' && !USE_PREV_MONTH_FOR_QC) {
          query = query.eq('period_month', Number(monthFilter));
        }

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };

      const fetchProjectCompletions = async () => {
        let query = supabase
          .from('TutorProjectCompletion')
          .select('id, tutor_id, tutor_name, period_year, period_month, completed_projects, total_projects, completion_pct');

        if (yearFilter !== 'all') {
          query = query.eq('period_year', Number(yearFilter));
        }
        if (monthFilter !== 'all') {
          query = query.eq('period_month', Number(monthFilter));
        }

        const { data, error } = await query;
        if (error) {
          console.warn('TutorProjectCompletion fetch skipped:', error.message);
          return [];
        }
        return data || [];
      };

      const [schedRes, fbData, meetData, qcData, pcData] = await Promise.all([
        fetchSchedules(SCHEDULE_COLUMNS),
        fetchFeedbacks(FEEDBACK_COLUMNS),
        fetchMeetings(),
        fetchQc(QC_COLUMNS),
        fetchProjectCompletions(),
      ]);

      if (schedRes.count !== null && schedRes.count !== undefined) {
        setTotalDbRows(schedRes.count);
      }
      setSchedules(schedRes.data.filter((r) => !shouldIgnoreZeroEmptyRecord(r)));
      setFeedbackAssignments(fbData);
      setMeetings(meetData);
      setQcRecords(qcData.filter((q) => !q.is_sample));
      setProjectCompletions(pcData);

      const meetingIds = meetData.map((m) => m.id).filter(Boolean);
      if (meetingIds.length > 0) {
        const { data: attData, error: attErr } = await supabase
          .from('TutorMeetingAttendance')
          .select('meeting_id, tutor_name, status')
          .in('meeting_id', meetingIds);

        if (attErr) console.error('TutorMeetingAttendance error:', attErr);
        setMeetingAttendances(attData || []);
      } else {
        setMeetingAttendances([]);
      }
    } catch (err) {
      toast.error('Failed to load Tutor Administration data', { description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth]);

  const openChooseFilePage = () => {
    if (importing) return;
    setSelectedImportFile(null);
    setParsedPreviewCount(0);
    setSampleDatePreview('');
    if (selectedMonth !== 'all') setImportTargetMonth(selectedMonth);
    if (selectedYear !== 'all') setImportTargetYear(selectedYear);
    setImportModalOpen(true);
  };

  const inspectSelectedFile = async (file) => {
    if (!file) return;
    setSelectedImportFile(file);
    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
      const validRows = Array.isArray(rows)
        ? rows.filter((row) => {
            const pct = parsePercentNumber(
              pickCell(row, ['S Lesson status', 'Lesson status', 'attendance_pct', 'status', 'Status'])
            );
            const raw = String(pickCell(row, ['Students', 'students_raw', 'enrolled']) || '');
            const att =
              Number(
                pickCell(row, [
                  'Students that attended',
                  'students_attended',
                  'attended',
                ])
              ) || 0;
            return !shouldIgnoreZeroEmptyRecord({
              attendance_pct: pct,
              students_raw: raw,
              students_attended: att,
            });
          })
        : [];
      setParsedPreviewCount(validRows.length);

      if (validRows.length > 0) {
        const sampleRaw = pickCell(validRows[0], [
          'lesson_date',
          'Lesson Date',
          'Time of next lesson',
          'lesson_datetime',
          'Lesson Datetime',
          'Date Time',
          'date',
          'Date',
        ]);
        const parsedSample = parseIsoDate(
          sampleRaw,
          Number(importTargetMonth),
          forceTargetMonthYear
        );
        const wkSample = parsedSample ? getWeekLabel(parsedSample) : '';
        setSampleDatePreview(
          parsedSample
            ? `${String(sampleRaw)} → ${parsedSample}${wkSample ? ` (${wkSample})` : ''}`
            : String(sampleRaw || '-')
        );
      } else {
        setSampleDatePreview('');
      }
    } catch {
      setParsedPreviewCount(0);
      setSampleDatePreview('');
    }
  };

  const handleFileInputChange = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      await inspectSelectedFile(file);
    }
    if (e.target) e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!selectedImportFile || importing) return;

    setImporting(true);
    try {
      const XLSX = await import('xlsx');
      const buffer = await selectedImportFile.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      if (!rows || rows.length === 0) {
        toast.warning('No rows found in the selected file');
        return;
      }

      const targetMonthNum = Number(importTargetMonth) || 12;
      const targetYearNum = Number(importTargetYear) || 2026;

      const mappedRows = rows
        .map((row, idx) => {
          const rawStatus = pickCell(row, [
            'S Lesson status',
            'Lesson status',
            'is_conducted',
            'conducted',
            'Conducted',
            'status',
            'Status',
          ]);
          const statusPct = parsePercentNumber(rawStatus);
          const rawConductedStr = String(rawStatus ?? '').trim().toLowerCase();

          const studentsRaw = String(
            pickCell(row, ['Students', 'students_raw', 'enrolled'])
          )
            .replace(/\u00a0/g, ' ')
            .trim();
          const studentsAttended =
            Number(
              pickCell(row, [
                'Students that attended',
                'students_attended',
                'attended',
                'Attended',
                'present',
              ])
            ) || 0;

          if (
            shouldIgnoreZeroEmptyRecord({
              attendance_pct: statusPct,
              students_raw: studentsRaw,
              students_attended: studentsAttended,
            })
          ) {
            return null;
          }

          const rawDatetime = pickCell(row, [
            'lesson_datetime',
            'Lesson Datetime',
            'Date Time',
            'Time of next lesson',
            'datetime',
          ]);
          const rawDate = pickCell(row, [
            'lesson_date',
            'Lesson Date',
            'Time of next lesson',
            'date',
            'Date',
          ]);
          const rawTime = pickCell(row, [
            'lesson_time',
            'Lesson Time',
            'Time',
            'time',
            'Start Time',
          ]);

          let isoDate = parseIsoDate(
            rawDate || rawDatetime,
            targetMonthNum,
            forceTargetMonthYear
          );
          const lessonTime = parseLessonTime(rawTime, rawDatetime || rawDate);

          let lessonYear = targetYearNum;
          let lessonMonth = targetMonthNum;

          if (forceTargetMonthYear) {
            if (isoDate) {
              const parts = isoDate.split('-');
              const dayPart = parts[2] || '01';
              isoDate = `${targetYearNum}-${String(targetMonthNum).padStart(2, '0')}-${dayPart}`;
            } else {
              isoDate = `${targetYearNum}-${String(targetMonthNum).padStart(2, '0')}-01`;
            }
          } else {
            const dateParts = isoDate ? isoDate.split('-') : [];
            const rawYear = Number(pickCell(row, ['lesson_year', 'year', 'Year']));
            const rawMonth = Number(pickCell(row, ['lesson_month', 'month', 'Month']));

            const parsedYearFromDate =
              dateParts[0] && Number(dateParts[0]) >= 2000 ? Number(dateParts[0]) : null;
            const parsedMonthFromDate =
              dateParts[1] && Number(dateParts[1]) >= 1 && Number(dateParts[1]) <= 12
                ? Number(dateParts[1])
                : null;

            lessonYear =
              (!Number.isNaN(rawYear) && rawYear >= 2000 ? rawYear : null) ||
              parsedYearFromDate ||
              targetYearNum;

            lessonMonth =
              (!Number.isNaN(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : null) ||
              parsedMonthFromDate ||
              targetMonthNum;
          }

          const lessonDatetime = formatLessonDatetime(rawDatetime, isoDate, lessonTime);

          const rawWeekLabel = String(
            pickCell(row, ['week_label', 'Week Label', 'Week', 'week'])
          ).trim();
          const weekLabel = rawWeekLabel || getWeekLabel(isoDate);

          const groupTitle = String(
            pickCell(row, [
              'Group Title',
              'group_title',
              'group_code',
              'Group Code',
              'group',
              'Group',
              'class_code',
              'Class',
            ])
          ).trim();
          const groupId = String(
            pickCell(row, ['Group ID', 'group_id', 'id', 'ID'])
          ).trim();

          const lessonNumberRaw = pickCell(row, [
            'Next lesson',
            'lesson_number',
            'lesson',
            'Lesson',
            'lesson_no',
          ]);
          const lessonNumber =
            lessonNumberRaw !== '' && !Number.isNaN(Number(lessonNumberRaw))
              ? Math.round(Number(lessonNumberRaw))
              : null;

          const lessonTitle = resolveLessonTitle(row, groupTitle, lessonNumber);

          const courseValue = String(
            pickCell(row, [
              'Course',
              'course',
              'course_name',
              'Course Name',
              'program',
              'Program',
              'subject',
            ])
          ).trim();
          const groupTypeValue = String(
            pickCell(row, ['Group type', 'group_type', 'type', 'Type'])
          ).trim();
          const formatValue = String(
            pickCell(row, ['Format', 'format', 'group_format', 'class_format'])
          ).trim();
          const branchValue = String(
            pickCell(row, ['Branch', 'branch'])
          ).trim();
          const lessonTeacher = String(
            pickCell(row, [
              'Lesson Teacher',
              'lesson_teacher',
              'teacher',
              'Teacher',
              'tutor',
              'Tutor',
              'tutor_name',
            ])
          ).trim();

          const parsedRawCount = parseLeadingInt(studentsRaw);
          const expectedStudents =
            parsedRawCount > 0 ? parsedRawCount : studentsAttended >= 1 ? studentsAttended : 0;

          const isConducted =
            (statusPct > 0 ||
              rawConductedStr === 'true' ||
              rawConductedStr === '1' ||
              rawConductedStr === 'yes' ||
              rawConductedStr === 'conducted' ||
              rawConductedStr === 'completed') &&
            studentsAttended >= 1;

          const isTestGroup =
            String(groupTitle).toLowerCase().includes('test') ||
            String(pickCell(row, ['is_test_group', 'test_group'])).toLowerCase() === 'true';

          const explicitUniqueKey = String(
            pickCell(row, ['unique_key', 'Unique Key', 'uniqueKey'])
          ).trim();

          const keyPrefix = (groupId || groupTitle || lessonTeacher || `row${idx + 1}`)
            .replace(/\s+/g, '_')
            .slice(0, 60);
          const uniqueKey =
            explicitUniqueKey ||
            `${keyPrefix}_${isoDate || 'nodate'}_${lessonTime || 'notime'}_${lessonNumber ?? 0}`;

          if (!groupTitle && !groupId && !lessonTeacher && !isoDate) return null;

          return {
            unique_key: uniqueKey,
            lesson_datetime: lessonDatetime,
            lesson_date: isoDate,
            lesson_time: lessonTime,
            lesson_month: Math.round(lessonMonth),
            lesson_year: Math.round(lessonYear),
            week_label: weekLabel,
            lesson_number: lessonNumber,
            lesson_title: lessonTitle,
            group_id: groupId || null,
            group_title: groupTitle || null,
            attendance_pct: Math.round(statusPct),
            students_count: Math.round(expectedStudents),
            students_raw: studentsRaw || null,
            students_attended: Math.round(studentsAttended),
            lesson_teacher: lessonTeacher || null,
            group_type: groupTypeValue || null,
            course: courseValue || null,
            format: formatValue || null,
            branch: branchValue || null,
            is_test_group: isTestGroup,
            is_conducted: isConducted,
            updated_date: new Date().toISOString(),
          };
        })
        .filter((r) => r && !shouldIgnoreZeroEmptyRecord(r));

      const dedupedRows = Array.from(
        new Map(mappedRows.map((item) => [item.unique_key, item])).values()
      );

      if (dedupedRows.length === 0) {
        toast.warning('No valid schedule rows matched the expected columns');
        return;
      }

      const chunkSize = 100;
      let actualSavedCount = 0;

      for (let i = 0; i < dedupedRows.length; i += chunkSize) {
        const chunk = dedupedRows.slice(i, i + chunkSize);

        const { data: upsertedData, error: upsertErr } = await supabase
          .from('BoScheduleRecord')
          .upsert(chunk, { onConflict: 'unique_key' })
          .select('id');

        if (!upsertErr) {
          const confirmed = Array.isArray(upsertedData) ? upsertedData.length : 0;
          if (confirmed === 0 && chunk.length > 0) {
            throw new Error(
              'Supabase returned 0 saved rows (check Row-Level Security / RLS policies on BoScheduleRecord).'
            );
          }
          actualSavedCount += confirmed;
          continue;
        }

        console.warn('Upsert failed, trying safe sub-batch fallback:', upsertErr.message);

        const subSize = 25;
        for (let j = 0; j < chunk.length; j += subSize) {
          const subChunk = chunk.slice(j, j + subSize);
          const keys = subChunk.map((c) => c.unique_key).filter(Boolean);

          const { data: existingRows, error: fetchErr } = await supabase
            .from('BoScheduleRecord')
            .select('id, unique_key')
            .in('unique_key', keys);

          if (fetchErr) {
            throw new Error(
              `Supabase query failed (${fetchErr.code || 'ERR'}): ${fetchErr.message} | Original: ${upsertErr.message}`
            );
          }

          const existingMap = new Map(
            (existingRows || []).map((row) => [row.unique_key, row.id])
          );

          const toInsert = subChunk.filter((c) => !existingMap.has(c.unique_key));
          const toUpdate = subChunk.filter((c) => existingMap.has(c.unique_key));

          if (toInsert.length > 0) {
            const { data: insData, error: insErr } = await supabase
              .from('BoScheduleRecord')
              .insert(toInsert)
              .select('id');
            if (insErr) {
              throw new Error(
                `Insert failed (${insErr.code || 'ERR'}): ${insErr.message}${
                  insErr.details ? ` — ${insErr.details}` : ''
                }`
              );
            }
            const insertedCount = Array.isArray(insData) ? insData.length : 0;
            if (insertedCount === 0) {
              throw new Error(
                'Insert returned 0 rows — please disable RLS or add INSERT/UPDATE policy on BoScheduleRecord.'
              );
            }
            actualSavedCount += insertedCount;
          }

          for (const item of toUpdate) {
            const targetId = existingMap.get(item.unique_key);
            const { data: updData, error: updErr } = await supabase
              .from('BoScheduleRecord')
              .update(item)
              .eq('id', targetId)
              .select('id');
            if (updErr) {
              throw new Error(`Update failed (${updErr.code || 'ERR'}): ${updErr.message}`);
            }
            actualSavedCount += Array.isArray(updData) ? updData.length : 0;
          }
        }
      }

      const nextYear = String(targetYearNum);
      const nextMonth = String(targetMonthNum);

      toast.success(
        `Verified: ${actualSavedCount} BO schedule rows saved to Supabase (${nextMonth}/${nextYear})`
      );

      setImportModalOpen(false);
      setSelectedImportFile(null);
      setParsedPreviewCount(0);
      setSampleDatePreview('');

      setSelectedYear(nextYear);
      setSelectedMonth(nextMonth);
      await loadData(nextYear, nextMonth);
    } catch (err) {
      console.error('Import BO Schedule Error:', err);
      toast.error('Failed to save to Supabase', {
        description: err?.message || 'Unknown database error',
        duration: 10000,
      });
    } finally {
      setImporting(false);
    }
  };

  const courseOptions = useMemo(() => {
    const set = new Set();
    schedules.forEach((s) => {
      const c = getCourseLabel(s);
      if (c && c !== 'Uncategorized') set.add(c);
    });
    return Array.from(set).sort();
  }, [schedules]);

  const tutorOptions = useMemo(() => {
    const set = new Set();
    schedules.forEach((s) => {
      if (s.lesson_teacher) set.add(s.lesson_teacher);
    });
    return Array.from(set).sort();
  }, [schedules]);

  const filteredSchedules = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return schedules.filter((r) => {
      if (shouldIgnoreZeroEmptyRecord(r)) return false;
      if (!showTestGroups && r.is_test_group) return false;
      if (selectedYear !== 'all' && String(r.lesson_year) !== selectedYear) return false;
      if (selectedMonth !== 'all' && String(r.lesson_month) !== selectedMonth) return false;
      if (selectedWeek !== 'all' && getWeekBucket(r.lesson_date) !== selectedWeek) return false;
      if (selectedCourse !== 'all' && getCourseLabel(r) !== selectedCourse) return false;
      if (selectedTutor !== 'all' && !isSameTutor(r.lesson_teacher, selectedTutor)) return false;
      if (q) {
        const hay = `${r.group_title || ''} ${r.group_code || ''} ${r.group_id || ''} ${r.lesson_teacher || ''} ${r.lesson_title || ''} ${getCourseLabel(r)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    schedules,
    showTestGroups,
    selectedYear,
    selectedMonth,
    selectedWeek,
    selectedCourse,
    selectedTutor,
    deferredSearch,
  ]);

  const scheduleMetrics = useMemo(() => {
    const totalSchedules = filteredSchedules.length;
    const conductedList = filteredSchedules.filter(isLessonConducted);
    const conductedCount = conductedList.length;
    const completionPct =
      totalSchedules > 0 ? Math.round((conductedCount / totalSchedules) * 100) : 0;

    const totalAttended = conductedList.reduce(
      (sum, r) => sum + (Number(r.students_attended) || 0),
      0
    );
    const totalExpected = conductedList.reduce(
      (sum, r) => sum + parseExpectedStudentsCount(r),
      0
    );
    const attendancePct =
      conductedCount > 0 && totalExpected > 0
        ? Number(((totalAttended / totalExpected) * 100).toFixed(1))
        : 0;

    // Weekly breakdown selalu menghitung seluruh bulan (tanpa terpotong filter selectedWeek)
    const monthConductedList = schedules.filter((r) => {
      if (shouldIgnoreZeroEmptyRecord(r)) return false;
      if (!showTestGroups && r.is_test_group) return false;
      if (selectedYear !== 'all' && String(r.lesson_year) !== selectedYear) return false;
      if (selectedMonth !== 'all' && String(r.lesson_month) !== selectedMonth) return false;
      if (selectedCourse !== 'all' && getCourseLabel(r) !== selectedCourse) return false;
      if (selectedTutor !== 'all' && !isSameTutor(r.lesson_teacher, selectedTutor)) return false;
      return isLessonConducted(r);
    });

    const weeks = ['W1', 'W2', 'W3', 'W4'];
    const weekLabels = {
      W1: 'Week 1 (1–7)',
      W2: 'Week 2 (8–14)',
      W3: 'Week 3 (15–21)',
      W4: 'Week 4 (22–End)',
    };

    const weeklyBreakdown = weeks.map((wk) => {
      const items = monthConductedList.filter((r) => getWeekBucket(r.lesson_date) === wk);
      let group = 0;
      let indiv = 0;
      let intensive = 0;
      let att = 0;
      let exp = 0;

      items.forEach((r) => {
        const fmt = getGroupFormat(r);
        if (fmt === 'Group') group += 1;
        else if (fmt === 'Individual') indiv += 1;
        else intensive += 1;
        att += Number(r.students_attended) || 0;
        exp += parseExpectedStudentsCount(r);
      });

      const pct = exp > 0 ? Number(((att / exp) * 100).toFixed(1)) : 0;
      return {
        week: wk,
        period: weekLabels[wk],
        conducted: items.length,
        group,
        indiv,
        intensive,
        attended: att,
        enrolled: exp,
        avgPct: pct,
      };
    });

    const classMap = new Map();
    const courseMap = new Map();
    let lesson1Count = 0;
    const lesson1Courses = new Set();
    let fourthLessonCount = 0;

    filteredSchedules.forEach((r) => {
      const cName = getCourseLabel(r);
      const classKey =
        r.group_id || r.group_title || r.group_code || `${cName}-${r.lesson_teacher}-${r.id}`;
      const kids = parseExpectedStudentsCount(r);
      const conductedFlag = isLessonConducted(r);

      if (!classMap.has(classKey)) {
        classMap.set(classKey, {
          classKey,
          groupCode: r.group_title || r.group_code || '-',
          courseName: cName,
          teacher: r.lesson_teacher || '-',
          format: getGroupFormat(r),
          kids,
          conducted: conductedFlag ? 1 : 0,
        });
      } else {
        const existing = classMap.get(classKey);
        existing.kids = Math.max(existing.kids, kids);
        if (conductedFlag) existing.conducted += 1;
      }

      const lNum = Number(r.lesson_number);
      if (lNum === 1) {
        lesson1Count += 1;
        if (cName && cName !== 'Uncategorized') lesson1Courses.add(cName);
      }
      if (!Number.isNaN(lNum) && lNum > 0 && lNum % 4 === 0) {
        fourthLessonCount += 1;
      }
    });

    classMap.forEach((cls) => {
      const prev = courseMap.get(cls.courseName) || {
        course: cls.courseName,
        classes: 0,
        totalKids: 0,
        conducted: 0,
      };
      prev.classes += 1;
      prev.totalKids += cls.kids;
      prev.conducted += cls.conducted;
      courseMap.set(cls.courseName, prev);
    });

    const totalKids = Array.from(classMap.values()).reduce((s, c) => s + c.kids, 0);
    const courseDistribution = Array.from(courseMap.values()).sort(
      (a, b) => b.classes - a.classes
    );

    return {
      totalSchedules,
      conductedCount,
      completionPct,
      totalAttended,
      totalEnrolled: totalExpected,
      attendancePct,
      weeklyBreakdown,
      activeClasses: Array.from(classMap.values()),
      totalKids,
      lesson1Count,
      lesson1DistinctCourses: lesson1Courses.size,
      fourthLessonCount,
      courseDistribution,
    };
  }, [
    filteredSchedules,
    schedules,
    showTestGroups,
    selectedYear,
    selectedMonth,
    selectedCourse,
    selectedTutor,
  ]);

  const disciplineMetrics = useMemo(() => {
    const baseFb = feedbackAssignments.filter((a) => {
      if (a.is_sample) return false;
      if (String(a.status || '').toLowerCase() === 'rescheduled') return false;
      const aCourse = getCourseLabel(a);
      if (selectedCourse !== 'all' && aCourse !== 'Uncategorized' && aCourse !== selectedCourse) {
        return false;
      }
      if (selectedTutor !== 'all' && !isSameTutor(a.tutor_name, selectedTutor)) return false;

      const rawDate = a.week_start_date || a.created_date;
      const ymd = extractYearMonthDay(rawDate);
      const itemYear = ymd?.year;
      const itemMonth = parseMonthNumber(a.month) || ymd?.month;

      if (selectedYear !== 'all' && itemYear && String(itemYear) !== selectedYear) return false;
      if (selectedMonth !== 'all' && itemMonth && String(itemMonth) !== selectedMonth) return false;
      if (selectedWeek !== 'all' && rawDate && getWeekBucket(rawDate) !== selectedWeek) return false;

      return true;
    });

    const fourthLessonFb = baseFb.filter(isLessonFourMultiple);
    const filteredFb = fourthLessonFb.length > 0 ? fourthLessonFb : baseFb;

    const fbTotal = filteredFb.length;
    const fbScoreSum = filteredFb.reduce((sum, a) => sum + getFeedbackScore(a), 0);
    const fbDone = filteredFb.filter((a) => getFeedbackScore(a) > 0).length;
    const fbPct = fbTotal > 0 ? Number((fbScoreSum / fbTotal).toFixed(1)) : null;

    const validMeetingMap = new Map();
    meetings.forEach((m) => {
      const rawDate = m.meeting_date || m.date || m.created_date || m.created_at;
      const ymd = extractYearMonthDay(rawDate);
      if (!ymd) return;
      if (selectedYear !== 'all' && String(ymd.year) !== selectedYear) return;
      if (selectedMonth !== 'all' && String(ymd.month) !== selectedMonth) return;
      if (selectedWeek !== 'all' && getWeekBucket(rawDate) !== selectedWeek) return;
      validMeetingMap.set(m.id, { ...m, _resolvedDate: rawDate });
    });

    const filteredMeetAtt = meetingAttendances.filter((att) => {
      if (!validMeetingMap.has(att.meeting_id)) return false;
      if (selectedTutor !== 'all' && !isSameTutor(att.tutor_name, selectedTutor)) return false;
      return true;
    });

    let meetPct = null;
    let presentCount = 0;
    let excusedCount = 0;
    if (filteredMeetAtt.length > 0) {
      presentCount = filteredMeetAtt.filter(
        (r) => normalizeAttendanceStatus(r.status) === 'Present'
      ).length;
      excusedCount = filteredMeetAtt.filter(
        (r) => normalizeAttendanceStatus(r.status) === 'Excused'
      ).length;
      meetPct = Number(
        (((presentCount * 1 + excusedCount * 0.75) / filteredMeetAtt.length) * 100).toFixed(1)
      );
    }

    const dailyPct = null; // Placeholder sampai menu Daily Report terhubung
    const filteredPc = projectCompletions.filter((p) => {
      if (selectedYear !== 'all' && p.period_year && String(p.period_year) !== selectedYear) {
        return false;
      }
      if (selectedMonth !== 'all' && p.period_month && String(p.period_month) !== selectedMonth) {
        return false;
      }
      if (selectedTutor !== 'all' && !isSameTutor(p.tutor_name, selectedTutor)) return false;
      return true;
    });

    const pcCompleted = filteredPc.reduce((s, p) => s + (Number(p.completed_projects) || 0), 0);
    const pcTotal = filteredPc.reduce((s, p) => s + (Number(p.total_projects) || 0), 0);
    const projectCompletionPct =
      pcTotal > 0 ? Number(((pcCompleted / pcTotal) * 100).toFixed(1)) : null;

    const discComponents = [
      { val: meetPct, weight: MEETING_WEIGHT },
      { val: fbPct, weight: FEEDBACK_WEIGHT },
      { val: dailyPct, weight: DAILY_WEIGHT },
      { val: projectCompletionPct, weight: PROJECT_COMPLETION_WEIGHT },
    ].filter((c) => c.val !== null);

    const activeDiscWeight = discComponents.reduce((sum, c) => sum + c.weight, 0);
    const overallPct =
      activeDiscWeight > 0
        ? Number(
            (
              discComponents.reduce((sum, c) => sum + c.val * c.weight, 0) / activeDiscWeight
            ).toFixed(1)
          )
        : null;

    const weeks = ['W1', 'W2', 'W3', 'W4'];
    const weeklyTrend = weeks.map((wk) => {
      const wFb = filteredFb.filter((a) => {
        const d = a.week_start_date || a.created_date;
        return getWeekBucket(d) === wk;
      });
      const wFbPct =
        wFb.length > 0
          ? wFb.reduce((s, a) => s + getFeedbackScore(a), 0) / wFb.length
          : null;

      const wMeet = filteredMeetAtt.filter((att) => {
        const mObj = validMeetingMap.get(att.meeting_id);
        return mObj && getWeekBucket(mObj._resolvedDate) === wk;
      });
      let wMeetPct = null;
      if (wMeet.length > 0) {
        const p = wMeet.filter((r) => normalizeAttendanceStatus(r.status) === 'Present').length;
        const e = wMeet.filter((r) => normalizeAttendanceStatus(r.status) === 'Excused').length;
        wMeetPct = ((p * 1 + e * 0.75) / wMeet.length) * 100;
      }

      const wParts = [
        { val: wMeetPct, weight: MEETING_WEIGHT },
        { val: wFbPct, weight: FEEDBACK_WEIGHT },
      ].filter((c) => c.val !== null);
      const wActiveWeight = wParts.reduce((s, c) => s + c.weight, 0);
      const val =
        wActiveWeight > 0
          ? Number(
              (wParts.reduce((s, c) => s + c.val * c.weight, 0) / wActiveWeight).toFixed(1)
            )
          : overallPct ?? 0;

      return {
        week: wk,
        value: val,
        feedback: wFbPct !== null ? Number(wFbPct.toFixed(1)) : 0,
        meeting: wMeetPct !== null ? Number(wMeetPct.toFixed(1)) : 0,
      };
    });

    return {
      overallPct,
      fbPct,
      fbDone,
      fbTotal,
      meetPct,
      presentCount,
      excusedCount,
      meetTotal: filteredMeetAtt.length,
      projectCompletionPct,
      pcCompleted,
      pcTotal,
      weeklyTrend,
    };
  }, [
    feedbackAssignments,
    meetings,
    meetingAttendances,
    projectCompletions,
    selectedYear,
    selectedMonth,
    selectedWeek,
    selectedCourse,
    selectedTutor,
  ]);

  const qcMetrics = useMemo(() => {
    let targetMonth = selectedMonth === 'all' ? null : Number(selectedMonth);
    let targetYear = selectedYear === 'all' ? null : Number(selectedYear);

    if (USE_PREV_MONTH_FOR_QC && targetMonth !== null && targetYear !== null) {
      targetMonth -= 1;
      if (targetMonth === 0) {
        targetMonth = 12;
        targetYear -= 1;
      }
    }

    const filteredQc = qcRecords.filter((q) => {
      const score = Number(q.evaluation_score ?? q.score ?? q.total_score);
      if (Number.isNaN(score)) return false;

      const rawDate = q.record_date || q.created_date;
      const ymd = extractYearMonthDay(rawDate);

      const qYear =
        (q.period_year ? Number(q.period_year) : null) ||
        (String(q.period || '').match(/\b(20\d{2})\b/)?.[1]
          ? Number(String(q.period || '').match(/\b(20\d{2})\b/)[1])
          : null) ||
        ymd?.year ||
        null;

      const qMonth =
        parseMonthNumber(q.period_month) ||
        parseMonthNumber(q.period) ||
        ymd?.month ||
        null;

      if (targetYear !== null && qYear !== null && qYear !== targetYear) return false;
      if (targetMonth !== null && qMonth !== null && qMonth !== targetMonth) return false;

      if (selectedTutor !== 'all' && !isSameTutor(q.tutor_name, selectedTutor)) return false;
      return true;
    });

    const getScore = (q) => Number(q.evaluation_score ?? q.score ?? q.total_score ?? 0);

    const calcAvg = (arr) =>
      arr.length > 0
        ? Number((arr.reduce((sum, q) => sum + getScore(q), 0) / arr.length).toFixed(1))
        : null;

    const p1List = filteredQc.filter((q) => {
      const p = String(q.period || '').toLowerCase();
      if (p.includes('1') && !p.includes('2') && !p.includes('16')) return true;
      const ymd = extractYearMonthDay(q.record_date || q.created_date);
      return (ymd?.day || 1) <= 15;
    });

    const p2List = filteredQc.filter((q) => {
      const p = String(q.period || '').toLowerCase();
      if (p.includes('2') || p.includes('16')) return true;
      const ymd = extractYearMonthDay(q.record_date || q.created_date);
      return (ymd?.day || 1) > 15;
    });

    const overallAvg = calcAvg(filteredQc);
    const p1Avg = calcAvg(p1List);
    const p2Avg = calcAvg(p2List);

    const periodTrend = [
      { period: 'Period 1 (1–15)', value: p1Avg ?? overallAvg ?? 0, count: p1List.length },
      { period: 'Period 2 (16–End)', value: p2Avg ?? overallAvg ?? 0, count: p2List.length },
    ];

    return {
      overallAvg,
      totalCount: filteredQc.length,
      p1Avg,
      p1Count: p1List.length,
      p2Avg,
      p2Count: p2List.length,
      periodTrend,
      records: filteredQc,
    };
  }, [qcRecords, selectedMonth, selectedYear, selectedTutor]);

  const handleExportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const summaryRows = [
        {
          Metric: 'Lessons Conducted',
          Value: scheduleMetrics.conductedCount,
          Detail: `Out of ${scheduleMetrics.totalSchedules} schedules (${scheduleMetrics.completionPct}%)`,
        },
        {
          Metric: 'Student Attendance',
          Value: `${scheduleMetrics.attendancePct}%`,
          Detail: `${scheduleMetrics.totalAttended} / ${scheduleMetrics.totalEnrolled} students attended`,
        },
        {
          Metric: 'Discipline (25% × 4)',
          Value: disciplineMetrics.overallPct !== null ? `${disciplineMetrics.overallPct}%` : '-',
          Detail: `Monthly Feedback: ${disciplineMetrics.fbPct ?? '-'}% | Meeting Presence: ${disciplineMetrics.meetPct ?? '-'}% | Project Completion: ${disciplineMetrics.projectCompletionPct ?? '-'}%`,
        },
        {
          Metric: 'QC Result Avg',
          Value: qcMetrics.overallAvg ?? '-',
          Detail: `Period 1: ${qcMetrics.p1Avg ?? '-'} (${qcMetrics.p1Count}) | Period 2: ${qcMetrics.p2Avg ?? '-'} (${qcMetrics.p2Count})`,
        },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'KPI Summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(scheduleMetrics.weeklyBreakdown), 'Weekly Attendance');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(scheduleMetrics.courseDistribution), 'Course Distribution');
      XLSX.writeFile(wb, `Tutor_Administration_${selectedMonth}_${selectedYear}.xlsx`);
      toast.success('Tutor Administration report downloaded');
    } catch (err) {
      toast.error('Export failed', { description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-2.5">
            <BarChart2 className="w-7 h-7 text-primary" />
            Tutor Administration
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            BO LMS attendance summary, group classes, kids per course, monthly Lesson 1, &amp; every 4th-lesson Weekly Report.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" onClick={handleExportExcel} className="gap-2">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </Button>
          <Button
            type="button"
            onClick={openChooseFilePage}
            disabled={importing}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {importing ? 'Importing...' : 'Import CSV / Excel BO'}
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <Select value={selectedMonth} onValueChange={handleMonthChange}>
            <SelectTrigger>
              <SelectValue placeholder="Month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Months</SelectItem>
              {MONTHS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={selectedYear} onValueChange={handleYearChange}>
            <SelectTrigger>
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Years</SelectItem>
              <SelectItem value="2026">2026</SelectItem>
              <SelectItem value="2025">2025</SelectItem>
            </SelectContent>
          </Select>

          <Select value={selectedWeek} onValueChange={setSelectedWeek}>
            <SelectTrigger>
              <SelectValue placeholder="Week" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Weeks (W1–W4)</SelectItem>
              <SelectItem value="W1">Week 1 (1–7)</SelectItem>
              <SelectItem value="W2">Week 2 (8–14)</SelectItem>
              <SelectItem value="W3">Week 3 (15–21)</SelectItem>
              <SelectItem value="W4">Week 4 (22–End)</SelectItem>
            </SelectContent>
          </Select>

          <Select value={selectedCourse} onValueChange={setSelectedCourse}>
            <SelectTrigger>
              <SelectValue placeholder="All Courses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Courses</SelectItem>
              {courseOptions.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={selectedTutor} onValueChange={setSelectedTutor}>
            <SelectTrigger>
              <SelectValue placeholder="All Tutors" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Tutors</SelectItem>
              {tutorOptions.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search class / ID / tutor"
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-1">
          <div>
            Showing <strong className="text-foreground">{scheduleMetrics.totalSchedules}</strong> schedules (
            <strong className="text-foreground">{scheduleMetrics.conductedCount}</strong> valid conducted lessons) · Loaded rows:{' '}
            <strong className="text-foreground">{totalDbRows}</strong>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showTestGroups}
              onChange={(e) => setShowTestGroups(e.target.checked)}
              className="rounded border-border"
            />
            <span>Show Test Groups</span>
          </label>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <HeroBentoCard
              icon={CalendarCheck}
              iconBg="bg-indigo-600"
              value={scheduleMetrics.conductedCount}
              title="Lessons Conducted"
              subtitle={`Out of ${scheduleMetrics.totalSchedules} schedules (${scheduleMetrics.completionPct}%)`}
              sparkData={scheduleMetrics.weeklyBreakdown.map((w) => ({ name: w.week, value: w.conducted }))}
              sparkStroke="#4f46e5"
              progressPct={scheduleMetrics.completionPct}
              barColor="bg-indigo-600"
              onViewChart={() => setChartModal('conducted')}
            />

            <HeroBentoCard
              icon={Percent}
              iconBg="bg-teal-600"
              value={`${scheduleMetrics.attendancePct}%`}
              title="Student Attendance"
              subtitle={`${scheduleMetrics.totalAttended.toLocaleString()} / ${scheduleMetrics.totalEnrolled.toLocaleString()} kids attended`}
              sparkData={scheduleMetrics.weeklyBreakdown.map((w) => ({ name: w.week, value: w.avgPct }))}
              sparkStroke="#0d9488"
              progressPct={scheduleMetrics.attendancePct}
              barColor="bg-teal-600"
              onViewChart={() => setChartModal('attendance')}
            />

            <HeroBentoCard
              icon={ShieldCheck}
              iconBg="bg-violet-600"
              value={disciplineMetrics.overallPct !== null ? `${disciplineMetrics.overallPct}%` : '-'}
              title="Discipline"
              subtitle="25% Meeting + 25% Feedback + 25% Daily + 25% Project"
              sparkData={disciplineMetrics.weeklyTrend}
              sparkStroke="#7c3aed"
              progressPct={disciplineMetrics.overallPct ?? 0}
              barColor="bg-violet-600"
              badges={[
                {
                  label: `Monthly Feedback: ${disciplineMetrics.fbPct !== null ? `${disciplineMetrics.fbPct}%` : '-'}`,
                  className: 'bg-violet-50 text-violet-700 border-violet-200',
                },
                {
                  label: `Meeting Presence: ${disciplineMetrics.meetPct !== null ? `${disciplineMetrics.meetPct}%` : '-'}`,
                  className: 'bg-sky-50 text-sky-700 border-sky-200',
                },
                {
                  label: `Project Completion: ${disciplineMetrics.projectCompletionPct !== null ? `${disciplineMetrics.projectCompletionPct}%` : '-'}`,
                  className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                },
              ]}
              onViewChart={() => setChartModal('discipline')}
            />

            <HeroBentoCard
              icon={Star}
              iconBg="bg-amber-500"
              value={qcMetrics.overallAvg !== null ? qcMetrics.overallAvg : '-'}
              title="QC Result Avg"
              subtitle={`${qcMetrics.totalCount} QC evaluations recorded`}
              sparkData={qcMetrics.periodTrend}
              sparkStroke="#f59e0b"
              progressPct={qcMetrics.overallAvg ?? 0}
              barColor="bg-amber-500"
              badges={[
                {
                  label: `Period 1: ${qcMetrics.p1Avg !== null ? qcMetrics.p1Avg : '-'}`,
                  className: 'bg-amber-50 text-amber-800 border-amber-200',
                },
                {
                  label: `Period 2: ${qcMetrics.p2Avg !== null ? qcMetrics.p2Avg : '-'}`,
                  className: 'bg-orange-50 text-orange-800 border-orange-200',
                },
              ]}
              onViewChart={() => setChartModal('qc')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div
              onClick={() => setActiveTab('groups')}
              className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-primary/40 transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-emerald-600 flex items-center justify-center flex-shrink-0">
                  <BookOpen className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-xl font-bold text-foreground">{scheduleMetrics.activeClasses.length}</div>
                  <div className="text-xs font-semibold text-foreground">Active Classes</div>
                  <div className="text-[11px] text-muted-foreground">Group / Individual / Intensive</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground" />
            </div>

            <div
              onClick={() => setActiveTab('groups')}
              className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-primary/40 transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-indigo-500 flex items-center justify-center flex-shrink-0">
                  <Users className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-xl font-bold text-foreground">{scheduleMetrics.totalKids}</div>
                  <div className="text-xs font-semibold text-foreground">Total Kids</div>
                  <div className="text-[11px] text-muted-foreground">Accumulated students per class</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground" />
            </div>

            <div
              onClick={() => setActiveTab('lesson1')}
              className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-primary/40 transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-amber-500 flex items-center justify-center flex-shrink-0">
                  <Sparkles className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-xl font-bold text-foreground">{scheduleMetrics.lesson1Count}</div>
                  <div className="text-xs font-semibold text-foreground">Lesson 1 This Month</div>
                  <div className="text-[11px] text-muted-foreground">
                    {scheduleMetrics.lesson1DistinctCourses} distinct courses
                  </div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground" />
            </div>

            <div
              onClick={() => setActiveTab('log')}
              className="bg-card border border-border rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-primary/40 transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-rose-500 flex items-center justify-center flex-shrink-0">
                  <Bell className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-xl font-bold text-foreground">{scheduleMetrics.fourthLessonCount}</div>
                  <div className="text-xs font-semibold text-foreground">Every 4th Lesson</div>
                  <div className="text-[11px] text-muted-foreground">Lesson 4, 8, 12, 16...</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'summary'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              Weekly &amp; Course Summary
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('groups')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'groups'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              Group Classes &amp; Kids ({scheduleMetrics.activeClasses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('lesson1')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'lesson1'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              Lesson 1 This Month ({scheduleMetrics.lesson1Count})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('log')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'log'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              Schedule Log ({scheduleMetrics.totalSchedules})
            </button>
          </div>

          {activeTab === 'summary' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-card border border-border rounded-2xl p-5">
                <h3 className="font-semibold text-foreground text-base">Attendance &amp; Lessons per Week</h3>
                <p className="text-xs text-muted-foreground mt-0.5 mb-4">
                  Valid criteria: non-Test Group, Conducted lessons, and cumulative student attendance ratio.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr className="text-left">
                        <th className="py-2.5 font-semibold">Period</th>
                        <th className="py-2.5 font-semibold text-center">Conducted</th>
                        <th className="py-2.5 font-semibold text-center">Group</th>
                        <th className="py-2.5 font-semibold text-center">Indiv</th>
                        <th className="py-2.5 font-semibold text-center">Intensive</th>
                        <th className="py-2.5 font-semibold text-center">Attended</th>
                        <th className="py-2.5 font-semibold text-right">Avg %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {scheduleMetrics.weeklyBreakdown.map((w) => (
                        <tr
                          key={w.week}
                          className={selectedWeek === w.week ? 'bg-primary/5 font-semibold' : ''}
                        >
                          <td className="py-3 font-medium text-foreground">{w.period}</td>
                          <td className="py-3 text-center font-semibold text-indigo-600">{w.conducted}</td>
                          <td className="py-3 text-center text-muted-foreground">{w.group}</td>
                          <td className="py-3 text-center text-muted-foreground">{w.indiv}</td>
                          <td className="py-3 text-center text-muted-foreground">{w.intensive}</td>
                          <td className="py-3 text-center font-semibold text-foreground">
                            {w.attended}/{w.enrolled}
                          </td>
                          <td className="py-3 text-right font-bold text-teal-600">{w.avgPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-card border border-border rounded-2xl p-5">
                <h3 className="font-semibold text-foreground text-base">Class &amp; Kids Distribution per Course</h3>
                <p className="text-xs text-muted-foreground mt-0.5 mb-4">
                  Active classes, total kids, and conducted lessons per course.
                </p>
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr className="text-left">
                        <th className="py-2.5 font-semibold">Course</th>
                        <th className="py-2.5 font-semibold text-center">Classes</th>
                        <th className="py-2.5 font-semibold text-center">Total Kids</th>
                        <th className="py-2.5 font-semibold text-right">Conducted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {scheduleMetrics.courseDistribution.map((c) => (
                        <tr key={c.course}>
                          <td className="py-3 font-medium text-foreground">{c.course}</td>
                          <td className="py-3 text-center text-muted-foreground">{c.classes}</td>
                          <td className="py-3 text-center font-semibold text-foreground">{c.totalKids}</td>
                          <td className="py-3 text-right font-bold text-emerald-600">{c.conducted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'groups' && (
            <div className="bg-card border border-border rounded-2xl p-5 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-2.5 font-semibold">Group Code</th>
                    <th className="py-2.5 font-semibold">Course</th>
                    <th className="py-2.5 font-semibold">Tutor</th>
                    <th className="py-2.5 font-semibold text-center">Format</th>
                    <th className="py-2.5 font-semibold text-center">Kids</th>
                    <th className="py-2.5 font-semibold text-right">Conducted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {scheduleMetrics.activeClasses.map((cls) => (
                    <tr key={cls.classKey}>
                      <td className="py-2.5 font-medium text-foreground">{cls.groupCode}</td>
                      <td className="py-2.5 text-muted-foreground">{cls.courseName}</td>
                      <td className="py-2.5 text-foreground">{cls.teacher}</td>
                      <td className="py-2.5 text-center">{cls.format}</td>
                      <td className="py-2.5 text-center font-semibold">{cls.kids}</td>
                      <td className="py-2.5 text-right font-semibold text-indigo-600">{cls.conducted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'lesson1' && (
            <div className="bg-card border border-border rounded-2xl p-5 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-2.5 font-semibold">Date</th>
                    <th className="py-2.5 font-semibold">Group Code</th>
                    <th className="py-2.5 font-semibold">Course</th>
                    <th className="py-2.5 font-semibold">Tutor</th>
                    <th className="py-2.5 font-semibold text-right">Kids</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSchedules
                    .filter((r) => Number(r.lesson_number) === 1)
                    .map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 text-muted-foreground">{r.lesson_date}</td>
                        <td className="py-2.5 font-medium text-foreground">{r.group_title || r.group_code || '-'}</td>
                        <td className="py-2.5 text-muted-foreground">{getCourseLabel(r)}</td>
                        <td className="py-2.5 text-foreground">{r.lesson_teacher}</td>
                        <td className="py-2.5 text-right font-semibold">{parseExpectedStudentsCount(r)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'log' && (
            <div className="bg-card border border-border rounded-2xl p-5 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-2.5 font-semibold">Date</th>
                    <th className="py-2.5 font-semibold">Time</th>
                    <th className="py-2.5 font-semibold">Group Code</th>
                    <th className="py-2.5 font-semibold">Lesson Title</th>
                    <th className="py-2.5 font-semibold">Course</th>
                    <th className="py-2.5 font-semibold">Tutor</th>
                    <th className="py-2.5 font-semibold text-center">Lesson</th>
                    <th className="py-2.5 font-semibold text-right">Attended</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSchedules.slice(0, 200).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 text-muted-foreground">{r.lesson_date}</td>
                      <td className="py-2.5 text-muted-foreground">{r.lesson_time || '-'}</td>
                      <td className="py-2.5 font-medium text-foreground">{r.group_title || r.group_code || '-'}</td>
                      <td className="py-2.5 text-foreground">{r.lesson_title || 'Untitled Lesson'}</td>
                      <td className="py-2.5 text-muted-foreground">{getCourseLabel(r)}</td>
                      <td className="py-2.5 text-foreground">{r.lesson_teacher}</td>
                      <td className="py-2.5 text-center">{r.lesson_number ?? '-'}</td>
                      <td className="py-2.5 text-right font-semibold">
                        {r.students_attended ?? 0}/{parseExpectedStudentsCount(r)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Dialog Choose File Sebelum Import */}
      <Dialog
        open={importModalOpen}
        onOpenChange={(open) => {
          if (!importing) {
            setImportModalOpen(open);
            if (!open) {
              setSelectedImportFile(null);
              setParsedPreviewCount(0);
              setSampleDatePreview('');
              setIsDraggingFile(false);
            }
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileUp className="w-5 h-5 text-primary" />
              Import BO Schedule — Choose File
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            <div className="rounded-xl bg-secondary/40 border border-border p-3 space-y-2.5">
              <div className="text-xs font-semibold text-foreground">
                Target Month &amp; Year in Supabase
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={importTargetMonth}
                  onValueChange={(val) => {
                    setImportTargetMonth(val);
                    if (selectedImportFile) inspectSelectedFile(selectedImportFile);
                  }}
                >
                  <SelectTrigger className="bg-background">
                    <SelectValue placeholder="Target Month" />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={importTargetYear} onValueChange={setImportTargetYear}>
                  <SelectTrigger className="bg-background">
                    <SelectValue placeholder="Target Year" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2026">2026</SelectItem>
                    <SelectItem value="2025">2025</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={forceTargetMonthYear}
                  onChange={(e) => setForceTargetMonthYear(e.target.checked)}
                  className="rounded border-border"
                />
                <span>
                  Lock all imported rows to selected Month &amp; Year (prevents DD/MM vs MM/DD swap)
                </span>
              </label>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) await inspectSelectedFile(dropped);
              }}
              className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
                isDraggingFile
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-secondary/20 hover:border-primary/50'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
                <Upload className="w-6 h-6" />
              </div>

              {!selectedImportFile ? (
                <>
                  <div className="text-sm font-semibold text-foreground">
                    Choose a CSV or Excel file to import
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Drag &amp; drop file here, or click Choose File (.csv, .xlsx, .xls)
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 gap-2"
                  >
                    <FileSpreadsheet className="w-4 h-4" /> Choose File
                  </Button>
                </>
              ) : (
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" /> File ready to import
                  </div>
                  <div className="text-sm font-semibold text-foreground break-all">
                    {selectedImportFile.name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {(selectedImportFile.size / 1024).toFixed(1)} KB ·{' '}
                    <strong className="text-foreground">{parsedPreviewCount}</strong> valid rows detected
                  </div>
                  {sampleDatePreview && (
                    <div className="text-[11px] text-muted-foreground">
                      Sample date cell: <code className="text-foreground">{sampleDatePreview}</code>
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={importing}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Change File
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={importing}
                      onClick={() => {
                        setSelectedImportFile(null);
                        setParsedPreviewCount(0);
                        setSampleDatePreview('');
                      }}
                      className="text-muted-foreground gap-1"
                    >
                      <X className="w-3.5 h-3.5" /> Clear
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={importing}
                onClick={() => setImportModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!selectedImportFile || importing}
                onClick={handleConfirmImport}
                className="gap-2"
              >
                {importing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                {importing ? 'Importing...' : 'Start Import'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(chartModal)} onOpenChange={(open) => !open && setChartModal(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {chartModal === 'conducted' && 'Lessons Conducted — Weekly Breakdown'}
              {chartModal === 'attendance' && 'Student Attendance Ratio — Weekly Breakdown'}
              {chartModal === 'discipline' && 'Discipline Breakdown (25% Meeting + 25% Feedback + 25% Daily + 25% Project)'}
              {chartModal === 'qc' && 'QC Result Average — Period 1 vs Period 2'}
            </DialogTitle>
          </DialogHeader>

          {chartModal === 'conducted' && (
            <div className="h-64 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scheduleMetrics.weeklyBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="conducted" name="Conducted Lessons" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {chartModal === 'attendance' && (
            <div className="h-64 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={scheduleMetrics.weeklyBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="avgPct" name="Attendance %" stroke="#0d9488" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {chartModal === 'discipline' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-violet-50 border border-violet-200">
                  <div className="text-violet-700 font-medium">Combined Discipline</div>
                  <div className="text-xl font-bold text-violet-900 mt-0.5">
                    {disciplineMetrics.overallPct !== null ? `${disciplineMetrics.overallPct}%` : '-'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-secondary border border-border">
                  <div className="text-muted-foreground font-medium">Monthly Feedback (25%)</div>
                  <div className="text-xl font-bold text-foreground mt-0.5">
                    {disciplineMetrics.fbPct !== null ? `${disciplineMetrics.fbPct}%` : '-'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {disciplineMetrics.fbDone}/{disciplineMetrics.fbTotal} completed
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-secondary border border-border">
                  <div className="text-muted-foreground font-medium">Meeting Presence (25%)</div>
                  <div className="text-xl font-bold text-foreground mt-0.5">
                    {disciplineMetrics.meetPct !== null ? `${disciplineMetrics.meetPct}%` : '-'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Present: {disciplineMetrics.presentCount} · Excused: {disciplineMetrics.excusedCount}
                  </div>
                </div>
              </div>

              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={disciplineMetrics.weeklyTrend}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="feedback" name="Monthly Feedback %" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="meeting" name="Meeting Presence %" fill="#0284c7" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {chartModal === 'qc' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-amber-800 font-medium">Overall QC Avg</div>
                  <div className="text-xl font-bold text-amber-950 mt-0.5">
                    {qcMetrics.overallAvg ?? '-'}
                  </div>
                  <div className="text-[11px] text-amber-700">{qcMetrics.totalCount} total QCs</div>
                </div>
                <div className="p-3 rounded-xl bg-secondary border border-border">
                  <div className="text-muted-foreground font-medium">Period 1 (1–15)</div>
                  <div className="text-xl font-bold text-foreground mt-0.5">
                    {qcMetrics.p1Avg ?? '-'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{qcMetrics.p1Count} evaluations</div>
                </div>
                <div className="p-3 rounded-xl bg-secondary border border-border">
                  <div className="text-muted-foreground font-medium">Period 2 (16–End)</div>
                  <div className="text-xl font-bold text-foreground mt-0.5">
                    {qcMetrics.p2Avg ?? '-'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{qcMetrics.p2Count} evaluations</div>
                </div>
              </div>

              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={qcMetrics.periodTrend}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" name="QC Average Score" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}