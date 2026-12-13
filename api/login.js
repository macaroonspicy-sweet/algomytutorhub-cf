import crypto from 'crypto';
import { queryD1 } from './_d1.js';

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { identifier, password } = req.body;
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Identifier and password are required' });
  }

  try {
    const identifierClean = identifier.trim().toLowerCase();

    const users = await queryD1(
      `SELECT * FROM "CustomUser" WHERE LOWER("email") = ? OR LOWER("username") = ? LIMIT 1`,
      [identifierClean, identifierClean]
    );

    const user = users[0] || null;
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (user.is_active === 0 || user.is_active === false) {
      return res.status(403).json({ error: 'Account is inactive' });
    }

    const hashedPassword = hashPassword(password);
    const storedHash = user.password_hash || '';

    // Verifikasi password & auto-upgrade ke sha256: jika masih format lama
    if (storedHash.startsWith('sha256:')) {
      if (storedHash !== `sha256:${hashedPassword}`) {
        return res.status(401).json({ error: 'Invalid password' });
      }
    } else if (storedHash.length === 64 && /^[0-9a-f]+$/.test(storedHash)) {
      if (storedHash !== hashedPassword) {
        return res.status(401).json({ error: 'Invalid password' });
      }
      await queryD1(`UPDATE "CustomUser" SET "password_hash" = ? WHERE "id" = ?`, [
        `sha256:${hashedPassword}`,
        user.id,
      ]);
    } else {
      if (storedHash !== password) {
        const legacyHash = hashPassword(storedHash);
        if (legacyHash !== hashedPassword) {
          return res.status(401).json({ error: 'Invalid password' });
        }
      }
      await queryD1(`UPDATE "CustomUser" SET "password_hash" = ? WHERE "id" = ?`, [
        `sha256:${hashedPassword}`,
        user.id,
      ]);
    }

    // Generate & simpan session token
    const sessionToken = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '');
    await queryD1(`UPDATE "CustomUser" SET "session_token" = ? WHERE "id" = ?`, [
      sessionToken,
      user.id,
    ]);

    return res.status(200).json({
      ...user,
      is_active: Boolean(user.is_active),
      session_token: sessionToken,
    });
  } catch (err) {
    console.error('[Server Error]:', err);
    return res.status(500).json({ error: err.message || 'Gagal terhubung ke server database' });
  }
}