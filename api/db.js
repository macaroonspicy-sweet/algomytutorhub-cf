// api/db.js
// Vercel Serverless Function handler untuk /api/db -> Cloudflare D1 REST API
import crypto from 'node:crypto';

const SAFE_IDENT_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const BOOLEAN_COLUMNS = new Set([
  'is_sample',
  'is_done',
  'is_conducted',
  'is_test_group',
  'is_active',
  'is_admin',
  'is_verified',
]);

// Khusus auto-parse JSON hanya untuk tabel QC agar tidak mengganggu tabel lain
const QC_TABLES = new Set([
  'QCMonthlyEvaluation',
  'QCRecord',
  'QCSubmission',
  'QCEvaluationAspect',
]);

function quoteIdent(ident) {
  const clean = String(ident || '').trim();
  if (!SAFE_IDENT_REGEX.test(clean)) {
    throw new Error(`Invalid identifier: ${clean}`);
  }
  return `"${clean}"`;
}

function normalizeValueForSql(val) {
  if (val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val !== null && typeof val === 'object') return JSON.stringify(val);
  return val;
}

function hydrateRow(row, tableName = '') {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  const isQcTable = [...QC_TABLES].some(
    (t) => t.toLowerCase() === String(tableName || '').toLowerCase()
  );

  for (const key of Object.keys(out)) {
    const val = out[key];
    if (BOOLEAN_COLUMNS.has(key) && (val === 0 || val === 1)) {
      out[key] = val === 1;
    } else if (isQcTable && typeof val === 'string') {
      const trimmed = val.trim();
      if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))
      ) {
        try {
          out[key] = JSON.parse(trimmed);
        } catch {
          // Biarkan tetap string jika bukan JSON valid
        }
      }
    }
  }
  return out;
}

function splitTopLevelCommas(expr) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);

    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parsePostgrestExpr(expr, params) {
  const trimmed = String(expr || '').trim();
  if (!trimmed) return '1=1';

  if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(4, -1);
    const parts = splitTopLevelCommas(inner).map((p) => parsePostgrestExpr(p, params));
    return `(${parts.join(' AND ')})`;
  }

  if (trimmed.startsWith('or(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(3, -1);
    const parts = splitTopLevelCommas(inner).map((p) => parsePostgrestExpr(p, params));
    return `(${parts.join(' OR ')})`;
  }

  const firstDot = trimmed.indexOf('.');
  if (firstDot === -1) return '1=1';

  const col = quoteIdent(trimmed.slice(0, firstDot));
  const rest = trimmed.slice(firstDot + 1);

  if (rest === 'is.null') return `${col} IS NULL`;
  if (rest === 'not.is.null') return `${col} IS NOT NULL`;
  if (rest === 'eq.true') return `${col} = 1`;
  if (rest === 'eq.false') return `${col} = 0`;
  if (rest === 'neq.true') return `${col} != 1`;
  if (rest === 'neq.false') return `${col} != 0`;

  const secondDot = rest.indexOf('.');
  if (secondDot === -1) return '1=1';

  const op = rest.slice(0, secondDot);
  const rawVal = rest.slice(secondDot + 1);

  if (op === 'in') {
    const items = rawVal
      .replace(/^\(|\)$/g, '')
      .split(',')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter((s) => s !== '');
    if (items.length === 0) return '1=0';
    const placeholders = items.map(() => '?').join(', ');
    params.push(...items);
    return `${col} IN (${placeholders})`;
  }

  let coercedVal = rawVal;
  if (rawVal === 'true') coercedVal = 1;
  else if (rawVal === 'false') coercedVal = 0;
  else if (rawVal !== '' && !Number.isNaN(Number(rawVal)) && !/^0\d+/.test(rawVal)) {
    coercedVal = Number(rawVal);
  }

  const opMap = {
    eq: '=',
    neq: '!=',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
    like: 'LIKE',
    ilike: 'LIKE',
  };

  if (opMap[op]) {
    params.push(coercedVal);
    return `${col} ${opMap[op]} ?`;
  }

  return '1=1';
}

function buildWhereClause(filters = []) {
  if (!Array.isArray(filters) || filters.length === 0) {
    return { sql: '', params: [] };
  }

  const clauses = [];
  const params = [];

  for (const f of filters) {
    if (f.type === 'or' && f.expr) {
      const subParts = splitTopLevelCommas(f.expr).map((p) => parsePostgrestExpr(p, params));
      if (subParts.length > 0) {
        clauses.push(`(${subParts.join(' OR ')})`);
      }
      continue;
    }

    const col = quoteIdent(f.column);

    if (f.value === undefined && f.op !== 'is') {
      throw new Error(`Invalid filter value (undefined) for column: ${f.column}`);
    }

    switch (f.op) {
      case 'eq':
        if (f.value === null) clauses.push(`${col} IS NULL`);
        else {
          clauses.push(`${col} = ?`);
          params.push(normalizeValueForSql(f.value));
        }
        break;
      case 'neq':
        if (f.value === null) clauses.push(`${col} IS NOT NULL`);
        else {
          clauses.push(`${col} != ?`);
          params.push(normalizeValueForSql(f.value));
        }
        break;
      case 'gt':
        clauses.push(`${col} > ?`);
        params.push(normalizeValueForSql(f.value));
        break;
      case 'gte':
        clauses.push(`${col} >= ?`);
        params.push(normalizeValueForSql(f.value));
        break;
      case 'lt':
        clauses.push(`${col} < ?`);
        params.push(normalizeValueForSql(f.value));
        break;
      case 'lte':
        clauses.push(`${col} <= ?`);
        params.push(normalizeValueForSql(f.value));
        break;
      case 'like':
      case 'ilike':
        clauses.push(`${col} LIKE ?`);
        params.push(String(f.value ?? ''));
        break;
      case 'is':
        if (f.value === null) clauses.push(`${col} IS NULL`);
        else {
          clauses.push(`${col} IS ?`);
          params.push(normalizeValueForSql(f.value));
        }
        break;
      case 'in': {
        const list = Array.isArray(f.value) ? f.value : [];
        if (list.length === 0) clauses.push('1=0');
        else {
          clauses.push(`${col} IN (${list.map(() => '?').join(', ')})`);
          params.push(...list.map(normalizeValueForSql));
        }
        break;
      }
      case 'not_in': {
        const list = Array.isArray(f.value) ? f.value : [];
        if (list.length > 0) {
          clauses.push(`${col} NOT IN (${list.map(() => '?').join(', ')})`);
          params.push(...list.map(normalizeValueForSql));
        }
        break;
      }
      default:
        break;
    }
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

function buildSelectColumns(columnsStr) {
  const raw = String(columnsStr || '*').trim();
  if (!raw || raw === '*') return '*';
  return raw
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => quoteIdent(c))
    .join(', ');
}

async function queryCloudflareD1(sql, params = []) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CF_ACCOUNT_ID;
  const databaseId =
    process.env.CLOUDFLARE_D1_DATABASE_ID ||
    process.env.CF_D1_DATABASE_ID ||
    process.env.D1_DATABASE_ID;
  const apiToken =
    process.env.CLOUDFLARE_API_TOKEN ||
    process.env.CF_API_TOKEN ||
    process.env.CLOUDFLARE_D1_TOKEN;

  if (!accountId || !databaseId || !apiToken) {
    throw new Error(
      'Missing Cloudflare D1 env vars in Vercel (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_API_TOKEN)'
    );
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sql, params }),
  });

  const json = await resp.json();
  if (!resp.ok || !json.success) {
    const errMsg =
      json?.errors?.[0]?.message || json?.messages?.[0]?.message || `D1 HTTP ${resp.status}`;
    throw new Error(errMsg);
  }

  const firstResult = Array.isArray(json.result) ? json.result[0] : json.result;
  return firstResult?.results || [];
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: { message: 'Method not allowed' } });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawTableName = String(body.table || '').trim();
    const table = quoteIdent(rawTableName);
    const action = body.action || 'select';

    if (action === 'select') {
      const cols = buildSelectColumns(body.columns);
      const { sql: whereSql, params } = buildWhereClause(body.filters);

      let orderSql = '';
      if (Array.isArray(body.orders) && body.orders.length > 0) {
        const orderParts = body.orders.map(
          (o) => `${quoteIdent(o.column)} ${o.ascending === false ? 'DESC' : 'ASC'}`
        );
        orderSql = `ORDER BY ${orderParts.join(', ')}`;
      }

      const limitSql =
        body.limit !== null && body.limit !== undefined
          ? `LIMIT ${Math.max(1, Number(body.limit))}`
          : '';
      const offsetSql =
        body.offset !== null && body.offset !== undefined
          ? `OFFSET ${Math.max(0, Number(body.offset))}`
          : '';

      const querySql = `SELECT ${cols} FROM ${table} ${whereSql} ${orderSql} ${limitSql} ${offsetSql}`.trim();
      const rawRows = await queryCloudflareD1(querySql, params);
      const rows = rawRows.map((r) => hydrateRow(r, rawTableName));

      let totalCount = null;
      if (body.countExact) {
        if (!body.offset && body.limit && rows.length < Number(body.limit)) {
          totalCount = rows.length;
        } else {
          const countRows = await queryCloudflareD1(
            `SELECT COUNT(*) as total FROM ${table} ${whereSql}`,
            params
          );
          totalCount = Number(countRows?.[0]?.total ?? rows.length);
        }
      }

      if (body.single) {
        return res.status(200).json({ data: rows[0] || null, count: totalCount });
      }
      if (body.maybeSingle) {
        return res.status(200).json({ data: rows[0] ?? null, count: totalCount });
      }
      return res.status(200).json({ data: rows, count: totalCount });
    }

    if (action === 'insert' || action === 'upsert') {
      const rawRows = Array.isArray(body.payload) ? body.payload : [body.payload];
      if (rawRows.length === 0) return res.status(200).json({ data: [] });

      // Pastikan setiap row baru punya ID unik agar tidak pernah menyimpan id = NULL di D1
      const rows = rawRows.map((r) => {
        if (!r || typeof r !== 'object') return r;
        if (r.id === undefined || r.id === null || String(r.id).trim() === '') {
          return { ...r, id: crypto.randomUUID() };
        }
        return r;
      });

      const keySet = new Set();
      rows.forEach((r) => {
        Object.keys(r || {}).forEach((k) => {
          if (SAFE_IDENT_REGEX.test(k)) keySet.add(k);
        });
      });
      const keys = Array.from(keySet);
      const quotedCols = keys.map(quoteIdent).join(', ');
      const returnCols = buildSelectColumns(body.columns || 'id');

      let conflictSql = '';
      if (action === 'upsert') {
        const conflictCol = quoteIdent(body.onConflict || 'id');
        const updateCols = keys
          .filter((k) => k !== (body.onConflict || 'id'))
          .map((k) => `${quoteIdent(k)} = excluded.${quoteIdent(k)}`)
          .join(', ');
        conflictSql = updateCols
          ? `ON CONFLICT(${conflictCol}) DO UPDATE SET ${updateCols}`
          : `ON CONFLICT(${conflictCol}) DO NOTHING`;
      }

      const safeBatchSize = Math.max(1, Math.floor(90 / Math.max(1, keys.length)));
      const returnedAll = [];

      for (let i = 0; i < rows.length; i += safeBatchSize) {
        const chunk = rows.slice(i, i + safeBatchSize);
        const valueGroups = chunk
          .map(() => `(${keys.map(() => '?').join(', ')})`)
          .join(', ');
        const flatParams = chunk.flatMap((r) => keys.map((k) => normalizeValueForSql(r?.[k])));

        const sql = `INSERT INTO ${table} (${quotedCols}) VALUES ${valueGroups} ${conflictSql} RETURNING ${returnCols}`;
        const inserted = await queryCloudflareD1(sql, flatParams);
        returnedAll.push(...inserted.map((r) => hydrateRow(r, rawTableName)));
      }

      return res.status(200).json({ data: returnedAll });
    }

    if (action === 'update') {
      const payload = { ...(body.payload || {}) };
      delete payload.id; // Jangan pernah menimpa kolom primary key id
      const keys = Object.keys(payload).filter((k) => SAFE_IDENT_REGEX.test(k));
      if (keys.length === 0) return res.status(200).json({ data: [] });

      // Blokir UPDATE jika memfilter id dengan nilai null/undefined/string kosong
      const hasInvalidIdFilter = (body.filters || []).some(
        (f) => f.column === 'id' && (f.value === null || f.value === undefined || String(f.value).trim() === '')
      );
      if (hasInvalidIdFilter) {
        return res.status(400).json({
          error: { message: 'Unsafe UPDATE blocked: target record id is null or empty.' },
        });
      }

      const { sql: whereSql, params: whereParams } = buildWhereClause(body.filters);
      if (!whereSql) {
        return res.status(400).json({
          error: { message: 'Unsafe UPDATE blocked: missing WHERE filter' },
        });
      }

      const setSql = keys.map((k) => `${quoteIdent(k)} = ?`).join(', ');
      const setParams = keys.map((k) => normalizeValueForSql(payload[k]));
      const returnCols = buildSelectColumns(body.columns || 'id');

      const sql = `UPDATE ${table} SET ${setSql} ${whereSql} RETURNING ${returnCols}`;
      const updated = await queryCloudflareD1(sql, [...setParams, ...whereParams]);
      return res.status(200).json({ data: updated.map((r) => hydrateRow(r, rawTableName)) });
    }

    if (action === 'delete') {
      const { sql: whereSql, params } = buildWhereClause(body.filters);
      if (!whereSql) {
        return res.status(400).json({
          error: { message: 'Unsafe DELETE blocked: missing WHERE filter' },
        });
      }

      const sql = `DELETE FROM ${table} ${whereSql}`;
      await queryCloudflareD1(sql, params);
      return res.status(200).json({ data: [] });
    }

    return res.status(400).json({ error: { message: `Unsupported action: ${action}` } });
  } catch (err) {
    return res.status(400).json({ error: { message: err.message } });
  }
}