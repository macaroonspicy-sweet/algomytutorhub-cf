import { queryD1 } from './_d1.js';

async function sendTelegramMessage(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !chatId) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
    }),
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, message: 'Telegram webhook active (D1)' });
  }

  // Verifikasi secret token jika diset di env & webhook
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const incomingSecret = req.headers['x-telegram-bot-api-secret-token'];
  if (expectedSecret && incomingSecret && incomingSecret !== expectedSecret) {
    return res.status(401).json({ ok: false, error: 'Invalid webhook secret' });
  }

  try {
    const update = req.body || {};
    const msg = update.message;
    if (!msg || !msg.text) {
      return res.status(200).json({ ok: true });
    }

    const chatId = String(msg.chat.id);
    const text = msg.text.trim();
    const tgUsername = msg.from?.username ? `@${msg.from.username}` : null;

    if (text.startsWith('/start')) {
      const parts = text.split(/\s+/);
      const userId = parts[1]?.trim();

      if (!userId) {
        await sendTelegramMessage(
          chatId,
          '👋 Hey there! To link your Telegram with <b>Algonova Tutor Hub</b>, please open your <b>My Profile</b> page on the web portal and click the <b>Connect Telegram</b> button.'
        );
        return res.status(200).json({ ok: true });
      }

      const users = await queryD1(
        `SELECT "id", "full_name", "role", "is_active", "telegram_username", "telegram_account"
         FROM "CustomUser" WHERE "id" = ? LIMIT 1`,
        [userId]
      );
      const user = users[0] || null;

      if (!user) {
        await sendTelegramMessage(
          chatId,
          '⚠️ Oops! We could not find your account in Algonova Tutor Hub. Please go back to <b>My Profile</b> on the portal and click <b>Connect Telegram</b> again.'
        );
        return res.status(200).json({ ok: true });
      }

      const cleanUsername = tgUsername || user.telegram_username || user.telegram_account || null;
      const cleanAccount = cleanUsername ? cleanUsername.replace(/^@/, '') : user.telegram_account;

      await queryD1(
        `UPDATE "CustomUser"
         SET "telegram_chat_id" = ?,
             "telegram_username" = ?,
             "telegram_account" = ?,
             "telegram_connected_at" = ?
         WHERE "id" = ?`,
        [chatId, cleanUsername, cleanAccount, new Date().toISOString(), user.id]
      );

      await sendTelegramMessage(
        chatId,
        `✅ <b>Connected to Algonova Tutor Hub!</b>\n\nHi <b>${user.full_name}</b>! Your Telegram (${cleanUsername || 'account'}) is now linked.\n\nYou'll receive friendly updates right here whenever you have a new <b>Task</b> or <b>Monthly Student Feedback</b> assignment, plus a gentle reminder before any deadline. Happy teaching! 🚀`
      );
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Webhook error:', err);
    return res.status(200).json({ ok: true });
  }
}