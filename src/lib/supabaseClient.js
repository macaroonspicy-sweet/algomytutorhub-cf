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
      this.state.columns = columns;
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
      return {
        data: json.data,
        count: json.count ?? null,
        error: null,
      };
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