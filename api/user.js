import crypto from 'crypto';
import { queryD1 } from './_d1.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { email, id, action, session_token } = req.body;

  try {
    if (action === 'ensure_token') {
      const token = session_token || `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '');
      await queryD1(`UPDATE "CustomUser" SET "session_token" = ? WHERE "id" = ?`, [token, id]);
      return res.status(200).json({ session_token: token });
    }

    if (!email) {
      return res.status(400).json({ error: 'Email required' });
    }

    const users = await queryD1(`SELECT * FROM "CustomUser" WHERE "email" = ? LIMIT 1`, [email]);
    const user = users[0] ? { ...users[0], is_active: Boolean(users[0].is_active) } : null;

    return res.status(200).json({ user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}