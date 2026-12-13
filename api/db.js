// api/db.js
// Cloudflare / Serverless handler untuk /api/db (kompatibel penuh dengan D1QueryBuilder)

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

function hydrateRow(row) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const key of Object.keys(out)) {
    if (BOOLEAN_COLUMNS.has(key) && (out[key] === 0 || out[key] === 1)) {
      out[key] = out[key] === 1;
    }
  }
  return out;
}

// Memecah koma hanya di level kurung terluar (aman untuk nested and(...) / or(...))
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

// Parser rekursif untuk PostgREST .or() dan .and() bersarang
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
    switch (f.op) {
      case 'eq':
        if (f.value === null) {
          clauses.push(`${col} IS NULL`);
        } else {
          clauses.push(`${col} = ?`);
          params.push(normalizeValueForSql(f.value));
        }
        break;
      case 'neq':
        if (f.value === null) {
          clauses.push(`${col} IS NOT NULL`);
        } else {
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
        if (f.value === null) {
          clauses.push(`${col} IS NULL`);
        } else {
          clauses.push(`${col} IS ?`);
          params.push(normalizeValueForSql(f.value));
        }
        break;
      case 'in': {
        const list = Array.isArray(f.value) ? f.value : [];
        if (list.length === 0) {
          clauses.push('1=0');
        } else {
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

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  // Otomatis deteksi binding D1 (apapun nama binding di Cloudflare: DB, D1, dll.)
  const db =
    env.DB ||
    env.D1 ||
    Object.values(env).find((v) => v && typeof v.prepare === 'function');

  if (!db) {
    return Response.json(
      { error: { message: 'Cloudflare D1 binding not found in environment' } },
      { status: 500 }
    );
  }

  try {
    const body = await request.json();
    const table = quoteIdent(body.table);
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
      const stmt = db.prepare(querySql).bind(...params);
      const res = await stmt.all();
      const rows = (res.results || []).map(hydrateRow);

      let totalCount = null;
      if (body.countExact) {
        if (!body.offset && body.limit && rows.length < Number(body.limit)) {
          totalCount = rows.length;
        } else {
          const countRes = await db
            .prepare(`SELECT COUNT(*) as total FROM ${table} ${whereSql}`)
            .bind(...params)
            .first();
          totalCount = Number(countRes?.total ?? rows.length);
        }
      }

      if (body.single) {
        return Response.json({ data: rows[0] || null, count: totalCount });
      }
      if (body.maybeSingle) {
        return Response.json({ data: rows[0] ?? null, count: totalCount });
      }
      return Response.json({ data: rows, count: totalCount });
    }

    if (action === 'insert' || action === 'upsert') {
      const rows = Array.isArray(body.payload) ? body.payload : [body.payload];
      if (rows.length === 0) return Response.json({ data: [] });

      const keySet = new Set();
      rows.forEach((r) => {
        Object.keys(r || {}).forEach((k) => {
          if (SAFE_IDENT_REGEX.test(k)) keySet.add(k);
        });
      });
      const keys = Array.from(keySet);
      const quotedCols = keys.map(quoteIdent).join(', ');
      const placeholders = keys.map(() => '?').join(', ');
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

      const sql = `INSERT INTO ${table} (${quotedCols}) VALUES (${placeholders}) ${conflictSql} RETURNING ${returnCols}`;
      const stmts = rows.map((r) =>
        db.prepare(sql).bind(...keys.map((k) => normalizeValueForSql(r?.[k])))
      );

      const batchResults = await db.batch(stmts);
      const returned = batchResults.flatMap((r) => (r.results || []).map(hydrateRow));
      return Response.json({ data: returned });
    }

    if (action === 'update') {
      const payload = body.payload || {};
      const keys = Object.keys(payload).filter((k) => SAFE_IDENT_REGEX.test(k));
      if (keys.length === 0) return Response.json({ data: [] });

      const setSql = keys.map((k) => `${quoteIdent(k)} = ?`).join(', ');
      const setParams = keys.map((k) => normalizeValueForSql(payload[k]));
      const { sql: whereSql, params: whereParams } = buildWhereClause(body.filters);
      const returnCols = buildSelectColumns(body.columns || 'id');

      const sql = `UPDATE ${table} SET ${setSql} ${whereSql} RETURNING ${returnCols}`;
      const res = await db.prepare(sql).bind(...setParams, ...whereParams).all();
      return Response.json({ data: (res.results || []).map(hydrateRow) });
    }

    if (action === 'delete') {
      const { sql: whereSql, params } = buildWhereClause(body.filters);
      const sql = `DELETE FROM ${table} ${whereSql}`;
      await db.prepare(sql).bind(...params).run();
      return Response.json({ data: [] });
    }

    return Response.json({ error: { message: `Unsupported action: ${action}` } }, { status: 400 });
  } catch (err) {
    return Response.json({ error: { message: err.message } }, { status: 400 });
  }
}