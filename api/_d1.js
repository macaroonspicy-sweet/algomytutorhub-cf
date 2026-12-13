export async function queryD1(sql, params = []) {
  const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
  const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;

  if (!ACCOUNT_ID || !DATABASE_ID || !API_TOKEN) {
    throw new Error('Server config error: Missing Cloudflare D1 Env Variables');
  }

  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
    }
  );

  const json = await resp.json();
  if (!resp.ok || !json.success) {
    throw new Error(json.errors?.[0]?.message || 'Cloudflare D1 query error');
  }

  const rows = json.result?.[0]?.results || [];
  return rows.map((row) => {
    if (row && typeof row.rbac === 'string') {
      try {
        row.rbac = JSON.parse(row.rbac);
      } catch {
        row.rbac = {};
      }
    }
    return row;
  });
}