// Peta kolom minimal default jika ada halaman lama yang memanggil .select('*')
// Mencegah D1 membaca kolom teks besar/berat yang tidak terpakai
const DEFAULT_SAFE_COLUMNS = {
  BoScheduleRecord:
    'id, unique_key, lesson_date, lesson_time, lesson_month, lesson_year, week_label, lesson_number, lesson_title, group_id, group_title, attendance_pct, students_count, students_raw, students_attended, lesson_teacher, group_type, course, format, branch, is_test_group, is_conducted',
  WeeklyFeedbackAssignment:
    'id, tutor_id, tutor_name, status, is_sample, lesson_number, notes, is_done, student_count, completed_count, week_start_date, week_end_date, created_date, updated_date, completed_at, completed_date, completed_by_name, month, course_name, class_code, class_name, student_id, student_name, student_code',
  QCRecord:
    'id, tutor_id, tutor_name, evaluation_score, period, period_month, period_year, record_date, created_date, is_sample, module_name, course_name',
  TutorMeeting: 'id, title, meeting_date, status, notes',
  TutorMeetingAttendance: 'id, meeting_id, tutor_id, tutor_name, status',
  FeedbackRecord:
    'id, tutor_id, tutor_name, student_name, class_code, course_name, month, record_date, record_month, record_year, point, status, created_date',
};

// Cache ringan di memori (TTL 15 detik) untuk mencegah query SELECT kembar saat pindah tab/render ulang
const queryCache = new Map();
const CACHE_TTL_MS = 15000;

class D1QueryBuilder {
  constructor(table) {
    this.state = {
      table,
      action: 'select',
      columns: '*',
      filters: [],
      orders: [],
      limit: null,
      offset: null,
      payload: null,
      onConflict: 'id',
      single: false,
      maybeSingle: false,
      countExact: false,
    };
  }

  select(columns = '*', options = {}) {
    if (this.state.action === 'select') {
      const trimmed = String(columns || '*').trim();
      if (trimmed === '*' && DEFAULT_SAFE_COLUMNS[this.state.table]) {
        this.state.columns = DEFAULT_SAFE_COLUMNS[this.state.table];
      } else {
        this.state.columns = trimmed;
      }
    } else if (columns && columns !== '*') {
      this.state.columns = String(columns).trim();
    }
    if (options?.count === 'exact') {
      this.state.countExact = true;
    }
    return this;
  }

  insert(payload) {
    this.state.action = 'insert';
    this.state.payload = payload;
    return this;
  }

  upsert(payload, options = {}) {
    this.state.action = 'upsert';
    this.state.payload = payload;
    if (options?.onConflict) this.state.onConflict = options.onConflict;
    return this;
  }

  update(payload) {
    this.state.action = 'update';
    this.state.payload = payload;
    return this;
  }

  delete() {
    this.state.action = 'delete';
    return this;
  }

  eq(column, value) {
    this.state.filters.push({ op: 'eq', column, value });
    return this;
  }

  neq(column, value) {
    this.state.filters.push({ op: 'neq', column, value });
    return this;
  }

  gt(column, value) {
    this.state.filters.push({ op: 'gt', column, value });
    return this;
  }

  gte(column, value) {
    this.state.filters.push({ op: 'gte', column, value });
    return this;
  }

  lt(column, value) {
    this.state.filters.push({ op: 'lt', column, value });
    return this;
  }

  lte(column, value) {
    this.state.filters.push({ op: 'lte', column, value });
    return this;
  }

  like(column, value) {
    this.state.filters.push({ op: 'like', column, value });
    return this;
  }

  ilike(column, value) {
    this.state.filters.push({ op: 'ilike', column, value });
    return this;
  }

  is(column, value) {
    this.state.filters.push({ op: 'is', column, value });
    return this;
  }

  in(column, value) {
    this.state.filters.push({ op: 'in', column, value });
    return this;
  }

  not(column, op, value) {
    if (op === 'in') {
      const parsed =
        typeof value === 'string'
          ? value
              .replace(/^\(|\)$/g, '')
              .split(',')
              .map((s) => s.trim().replace(/^"|"$/g, ''))
          : value;
      this.state.filters.push({ op: 'not_in', column, value: parsed });
    } else if (op === 'is' && value === null) {
      this.state.filters.push({ op: 'neq', column, value: null });
    }
    return this;
  }

  or(expr) {
    this.state.filters.push({ type: 'or', expr });
    return this;
  }

  order(column, { ascending = true } = {}) {
    this.state.orders.push({ column, ascending });
    return this;
  }

  limit(count) {
    this.state.limit = count;
    return this;
  }

  range(from, to) {
    this.state.offset = from;
    this.state.limit = to - from + 1;
    return this;
  }

  single() {
    this.state.single = true;
    return this;
  }

  maybeSingle() {
    this.state.maybeSingle = true;
    return this;
  }

  async _execute() {
    const isSelect = this.state.action === 'select';

    // Pengaman: cegah UPDATE / DELETE tanpa filter yang valid (mencegah overwrite seluruh tabel)
    if (this.state.action === 'update' || this.state.action === 'delete') {
      const hasValidFilter =
        Array.isArray(this.state.filters) &&
        this.state.filters.length > 0 &&
        this.state.filters.every((f) => f.type === 'or' || (f.value !== undefined && f.value !== ''));

      const hasNullIdOnly =
        this.state.filters.length === 1 &&
        this.state.filters[0].column === 'id' &&
        (this.state.filters[0].value === null || this.state.filters[0].value === undefined);

      if (!hasValidFilter || hasNullIdOnly) {
        return {
          data: null,
          count: null,
          error: {
            message: `Blocked unsafe ${this.state.action.toUpperCase()} on "${this.state.table}" without valid filter.`,
          },
        };
      }
    }

    // Safety cap otomatis 2500 baris pada SELECT tanpa limit agar tidak menyedot kuota D1
    if (isSelect && this.state.limit === null) {
      this.state.limit = 2500;
    }

    const cacheKey = isSelect ? JSON.stringify(this.state) : null;
    if (isSelect && cacheKey && queryCache.has(cacheKey)) {
      const cached = queryCache.get(cacheKey);
      if (Date.now() - cached.ts < CACHE_TTL_MS) {
        return cached.result;
      }
      queryCache.delete(cacheKey);
    }

    // Jika ada mutasi data (insert/upsert/update/delete), bersihkan cache tabel terkait
    if (!isSelect) {
      for (const key of queryCache.keys()) {
        if (key.includes(`"table":"${this.state.table}"`)) {
          queryCache.delete(key);
        }
      }
    }

    try {
      const resp = await fetch('/api/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.state),
      });
      const json = await resp.json();
      if (!resp.ok || json.error) {
        return {
          data: null,
          count: null,
          error: json.error || { message: `HTTP ${resp.status}` },
        };
      }

      const finalResult = {
        data: json.data,
        count: json.count ?? null,
        error: null,
      };

      if (isSelect && cacheKey) {
        queryCache.set(cacheKey, { ts: Date.now(), result: finalResult });
      }

      return finalResult;
    } catch (err) {
      return {
        data: null,
        count: null,
        error: { message: err.message },
      };
    }
  }

  then(resolve, reject) {
    return this._execute().then(resolve, reject);
  }
}

export const supabase = {
  from(table) {
    return new D1QueryBuilder(table);
  },
  auth: {
    getSession: async () => ({ data: { session: null } }),
    getUser: async () => {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('tutorhu_user') : null;
      return { data: { user: raw ? JSON.parse(raw) : null } };
    },
    signOut: async () => {
      if (typeof localStorage !== 'undefined') localStorage.removeItem('tutorhu_user');
    },
  },
  channel() {
    return {
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    };
  },
  removeChannel() {},
  storage: {
    from() {
      return {
        upload: async () => ({ data: null, error: { message: 'Storage not configured on D1' } }),
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
      };
    },
  },
};

export default supabase;