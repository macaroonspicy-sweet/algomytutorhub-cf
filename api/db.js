import crypto from 'crypto';

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;

const ALLOWED_TABLES = new Set([
  'BoScheduleRecord',
  'CourseCategory',
  'CustomUser',
  'FeedbackCategory',
  'FeedbackRecord',
  'ModuleCategory',
  'Notification',
  'PdfSettings',
  'QCCategory',
  'QCEvaluationAspect',
  'QCMonthlyEvaluation',
  'QCRecord',
  'QCSubmission',
  'Referral',
  'Student',
  'StudentPerformanceCategory',
  'TaskActivity',
  'TutorMeeting',
  'TutorMeetingAttendance',
  'TutorTask',
  'WeeklyFeedbackAssignment',
]);

const VIEW_TO_TABLE = {
  v_FeedbackRecord_recent: 'FeedbackRecord',
  v_QCMonthlyEvaluation_recent: 'QCMonthlyEvaluation',
};

const BOOLEAN_COLS = [
  'is_active',
  'is_sample',
  'is_test_group',
  'is_conducted',
  'weekly_report_assigned',
  'is_read',
  'revision_requested',
  'is_done',
];

const JSON_COLS = [
  'rbac',
  'taught_courses',
  'aspect_scores',
  'qc_assessments',
  'manual_assessments',
  'monthly_aspect_scores',
];

const sanitizeIdent = (name) => {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error(`Invalid identifier: ${name}`);
  }
  return `"${name}"`;
};

const normalizeValue = (val) => {
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val !== null && typeof val === 'object') return JSON.stringify(val);
  return val;
};

const deserializeRow = (row) => {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const col of BOOLEAN_COLS) {
    if (col in out && out[col] !== null) {
      out[col] = Boolean(out[col]);
    }
  }
  for (const col of JSON_COLS) {
    if (typeof out[col] === 'string') {
      try {
        out[col] = JSON.parse(out[col]);
      } catch {
        out[col] = col === 'taught_courses' ? [] : {};
      }
    }
  }
  return out;
};

async function executeD1(sql, params = []) {
  if (!ACCOUNT_ID || !DATABASE_ID || !API_TOKEN) {
    throw new Error('Missing Cloudflare D1 environment variables');
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sql, params }),
  });

  const json = await resp.json();
  if (!resp.ok || !json.success) {
    const errMsg = json.errors?.[0]?.message || 'Cloudflare D1 query error';
    throw new Error(errMsg);
  }
  return json.result?.[0] || { results: [] };
}

function buildWhereClause(filters = [], params = []) {
  if (!filters.length) return '';
  const clauses = [];

  for (const f of filters) {
    if (f.type === 'or' && typeof f.expr === 'string') {
      const parts = f.expr.split(',').map((p) => p.trim()).filter(Boolean);
      const orClauses = [];
      for (const part of parts) {
        const [col, op, ...rest] = part.split('.');
        const val = rest.join('.');
        const colIdent = sanitizeIdent(col);
        if (op === 'ilike') {
          orClauses.push(`LOWER(${colIdent}) LIKE LOWER(?)`);
          params.push(val.replace(/\*/g, '%'));
        } else if (op === 'eq') {
          orClauses.push(`${colIdent} = ?`);
          params.push(normalizeValue(val));
        }
      }
      if (orClauses.length) clauses.push(`(${orClauses.join(' OR ')})`);
      continue;
    }

    const colIdent = sanitizeIdent(f.column);
    switch (f.op) {
      case 'eq':
        if (f.value === null) clauses.push(`${colIdent} IS NULL`);
        else {
          clauses.push(`${colIdent} = ?`);
          params.push(normalizeValue(f.value));
        }
        break;
      case 'neq':
        if (f.value === null) clauses.push(`${colIdent} IS NOT NULL`);
        else {
          clauses.push(`(${colIdent} IS NULL OR ${colIdent} != ?)`);
          params.push(normalizeValue(f.value));
        }
        break;
      case 'gt':
        clauses.push(`${colIdent} > ?`);
        params.push(normalizeValue(f.value));
        break;
      case 'gte':
        clauses.push(`${colIdent} >= ?`);
        params.push(normalizeValue(f.value));
        break;
      case 'lt':
        clauses.push(`${colIdent} < ?`);
        params.push(normalizeValue(f.value));
        break;
      case 'lte':
        clauses.push(`${colIdent} <= ?`);
        params.push(normalizeValue(f.value));
        break;
      case 'like':
        clauses.push(`${colIdent} LIKE ?`);
        params.push(String(f.value));
        break;
      case 'ilike':
        clauses.push(`LOWER(${colIdent}) LIKE LOWER(?)`);
        params.push(String(f.value));
        break;
      case 'is':
        clauses.push(f.value === null ? `${colIdent} IS NULL` : `${colIdent} = ?`);
        if (f.value !== null) params.push(normalizeValue(f.value));
        break;
      case 'in': {
        const arr = Array.isArray(f.value) ? f.value : [];
        if (!arr.length) {
          clauses.push('1 = 0');
        } else {
          clauses.push(`${colIdent} IN (${arr.map(() => '?').join(', ')})`);
          arr.forEach((v) => params.push(normalizeValue(v)));
        }
        break;
      }
      case 'not_in': {
        const arr = Array.isArray(f.value) ? f.value : [];
        if (arr.length) {
          clauses.push(`(${colIdent} IS NULL OR ${colIdent} NOT IN (${arr.map(() => '?').join(', ')}))`);
          arr.forEach((v) => params.push(normalizeValue(v)));
        }
        break;
      }
      default:
        break;
    }
  }

  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const {
      table: rawTable,
      action = 'select',
      columns = '*',
      filters = [],
      orders = [],
      limit = null,
      offset = null,
      payload = null,
      onConflict = 'id',
      single = false,
      maybeSingle = false,
      countExact = false,
    } = req.body || {};

    const table = VIEW_TO_TABLE[rawTable] || rawTable;

    if (!ALLOWED_TABLES.has(table)) {
      return res.status(400).json({ error: `Table '${rawTable}' is not allowed` });
    }

    const tableIdent = sanitizeIdent(table);

    if (action === 'select') {
      const colSql =
        columns === '*'
          ? '*'
          : columns
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean)
              .map(sanitizeIdent)
              .join(', ');

      const params = [];
      const whereSql = buildWhereClause(filters, params);

      let totalCount = null;
      if (countExact) {
        const countRes = await executeD1(`SELECT COUNT(*) AS cnt FROM ${tableIdent} ${whereSql}`, [...params]);
        totalCount = countRes.results?.[0]?.cnt || 0;
      }

      let orderSql = '';
      if (orders.length) {
        const ordParts = orders.map(
          (o) => `${sanitizeIdent(o.column)} ${o.ascending === false ? 'DESC' : 'ASC'}`
        );
        orderSql = `ORDER BY ${ordParts.join(', ')}`;
      }

      let limitSql = '';
      if (typeof limit === 'number') {
        limitSql = `LIMIT ${limit}`;
        if (typeof offset === 'number') limitSql += ` OFFSET ${offset}`;
      }

      const sql = `SELECT ${colSql} FROM ${tableIdent} ${whereSql} ${orderSql} ${limitSql}`;
      const result = await executeD1(sql, params);
      const rows = (result.results || []).map(deserializeRow);

      if (single) {
        if (!rows.length) return res.status(404).json({ data: null, error: { message: 'Row not found' } });
        return res.status(200).json({ data: rows[0], count: totalCount, error: null });
      }
      if (maybeSingle) {
        return res.status(200).json({ data: rows[0] || null, count: totalCount, error: null });
      }
      return res.status(200).json({ data: rows, count: totalCount, error: null });
    }

    if (action === 'insert' || action === 'upsert') {
      const items = Array.isArray(payload) ? payload : [payload];
      const inserted = [];

      for (const item of items) {
        const row = {
          id: item.id || crypto.randomUUID(),
          created_date: item.created_date || new Date().toISOString(),
          ...item,
        };
        const keys = Object.keys(row);
        const colsSql = keys.map(sanitizeIdent).join(', ');
        const placeholders = keys.map(() => '?').join(', ');
        const values = keys.map((k) => normalizeValue(row[k]));

        let sql = `INSERT INTO ${tableIdent} (${colsSql}) VALUES (${placeholders})`;
        if (action === 'upsert') {
          const conflictCol = sanitizeIdent(onConflict || 'id');
          const updateCols = keys
            .filter((k) => k !== (onConflict || 'id'))
            .map((k) => `${sanitizeIdent(k)} = excluded.${sanitizeIdent(k)}`)
            .join(', ');
          sql += updateCols
            ? ` ON CONFLICT(${conflictCol}) DO UPDATE SET ${updateCols}`
            : ` ON CONFLICT(${conflictCol}) DO NOTHING`;
        }

        await executeD1(sql, values);
        inserted.push(deserializeRow(row));
      }

      return res.status(200).json({
        data: single || maybeSingle ? inserted[0] || null : inserted,
        error: null,
      });
    }

    if (action === 'update') {
      const keys = Object.keys(payload || {});
      if (!keys.length) return res.status(200).json({ data: [], error: null });

      const params = [];
      const setSql = keys
        .map((k) => {
          params.push(normalizeValue(payload[k]));
          return `${sanitizeIdent(k)} = ?`;
        })
        .join(', ');

      const whereSql = buildWhereClause(filters, params);
      await executeD1(`UPDATE ${tableIdent} SET ${setSql} ${whereSql}`, params);

      const selParams = [];
      const selWhere = buildWhereClause(filters, selParams);
      const updatedRes = await executeD1(`SELECT * FROM ${tableIdent} ${selWhere}`, selParams);
      const rows = (updatedRes.results || []).map(deserializeRow);

      return res.status(200).json({
        data: single || maybeSingle ? rows[0] || null : rows,
        error: null,
      });
    }

    if (action === 'delete') {
      const params = [];
      const whereSql = buildWhereClause(filters, params);
      if (!whereSql) {
        return res.status(400).json({ error: 'Delete requires at least one filter' });
      }
      await executeD1(`DELETE FROM ${tableIdent} ${whereSql}`, params);
      return res.status(200).json({ data: true, error: null });
    }

    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    console.error('[D1 API Error]:', err);
    return res.status(500).json({ data: null, error: { message: err.message } });
  }
}