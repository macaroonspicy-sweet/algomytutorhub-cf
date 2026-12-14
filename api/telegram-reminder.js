import { queryD1 } from './_d1.js';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID;

async function sendTelegramMessage(chatId, text, dryRun = false) {
  if (dryRun) {
    return { ok: true, dryRun: true, chatId, text };
  }
  if (!BOT_TOKEN || !chatId) {
    return { ok: false, reason: 'Missing TELEGRAM_BOT_TOKEN or target chatId' };
  }
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  return res.json();
}

const isSameTutorName = (a, b) => {
  if (!a || !b) return false;
  const x = String(a).toLowerCase().trim();
  const y = String(b).toLowerCase().trim();
  return x === y || x.includes(y) || y.includes(x);
};

export default async function handler(req, res) {
  try {
    const targetTutorFilter = String(req.query?.tutor || '').trim();
    const overrideChatId = String(req.query?.chatId || '').trim();
    const triggerType = String(req.query?.type || 'all').trim().toLowerCase();
    const isTestSingleTutor = targetTutorFilter.length > 0;
    const dryRun = String(req.query?.dryRun || '').toLowerCase() === 'true';

    const nowMyt = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kuala_Lumpur' }));
    const isSunday = nowMyt.getDay() === 0;
    const todayStr = nowMyt.toISOString().slice(0, 10);

    const users = await queryD1(
      `SELECT "id", "full_name", "username", "telegram_chat_id", "telegram_username", "is_active", "status"
       FROM "CustomUser"`
    );

    const userMap = new Map();
    let matchedSingleUser = null;

    (users || []).forEach((u) => {
      if (u.is_active === 0 || u.is_active === false || u.status === 'Inactive') return;
      if (u.id) userMap.set(String(u.id), u);
      if (u.full_name) userMap.set(u.full_name.toLowerCase().trim(), u);
      if (
        isTestSingleTutor &&
        !matchedSingleUser &&
        isSameTutorName(u.full_name || u.username, targetTutorFilter)
      ) {
        matchedSingleUser = u;
      }
    });

    const sql = isTestSingleTutor
      ? `SELECT "id", "tutor_id", "tutor_name", "class_name", "class_code", "course_name", "week_end_date", "status", "is_done"
         FROM "WeeklyFeedbackAssignment"
         WHERE ("is_done" = 0 OR "is_done" IS NULL)
           AND LOWER(COALESCE("status", '')) NOT IN ('completed', 'done', 'done_overdue', 'rescheduled')`
      : `SELECT "id", "tutor_id", "tutor_name", "class_name", "class_code", "course_name", "week_end_date", "status", "is_done"
         FROM "WeeklyFeedbackAssignment"
         WHERE ("is_done" = 0 OR "is_done" IS NULL)
           AND LOWER(COALESCE("status", '')) NOT IN ('completed', 'done', 'done_overdue', 'rescheduled')
           AND substr("week_end_date", 1, 10) <= ?`;

    const assignments = await queryD1(sql, isTestSingleTutor ? [] : [todayStr]);
    const pendingByTutor = new Map();

    (assignments || []).forEach((item) => {
      const status = String(item.status || '').trim().toLowerCase();
      const isDone =
        item.is_done === 1 ||
        item.is_done === true ||
        ['completed', 'done', 'done_overdue'].includes(status);
      const isRescheduled = status === 'rescheduled';

      if (isDone || isRescheduled) return;

      if (!isTestSingleTutor) {
        const deadlineStr = item.week_end_date ? String(item.week_end_date).slice(0, 10) : null;
        if (deadlineStr && deadlineStr > todayStr) return;
      }

      const tName = item.tutor_name || 'Tutor';
      if (isTestSingleTutor && !isSameTutorName(tName, targetTutorFilter)) return;

      const list = pendingByTutor.get(tName) || [];
      list.push(item);
      pendingByTutor.set(tName, list);
    });

    const sentLogs = [];

    if (triggerType === 'all' || triggerType === 'feedback') {
      for (const [tutorName, items] of pendingByTutor.entries()) {
        const userObj =
          userMap.get(String(items[0]?.tutor_id)) ||
          userMap.get(tutorName.toLowerCase().trim()) ||
          matchedSingleUser;

        const classListLines = items
          .map((i, idx) => {
            const className = i.class_name || i.class_code || 'Class';
            const courseName = i.course_name ? ` (${i.course_name})` : '';
            return `${idx + 1}. <b>${className}</b>${courseName}`;
          })
          .join('\n');

        const feedbackMsg =
          `⏰ <b>Monthly Student Feedback Reminder</b>\n\n` +
          `Hi <b>${tutorName}</b>, you still have unfinished <b>Monthly Student Feedback</b> for the following class(es):\n\n` +
          `${classListLines}\n\n` +
          `Please make sure no monthly feedback is left behind and submit before <b>11:59 PM</b>. Thank you! 🙏\n` +
          `👉 https://algomytutorhub.vercel.app/weekly-feedback`;

        const chatTarget = overrideChatId || userObj?.telegram_chat_id;
        const sendRes = await sendTelegramMessage(chatTarget, feedbackMsg, dryRun);
        sentLogs.push({
          type: 'Monthly Feedback Reminder (With Class List)',
          tutor: tutorName,
          target: 'DM',
          chatId: chatTarget || null,
          count: items.length,
          result: sendRes,
        });
      }
    }

    if (
      !isTestSingleTutor &&
      (isSunday || triggerType === 'weekly') &&
      (triggerType === 'all' || triggerType === 'weekly')
    ) {
      const weeklyCombinedMsg =
        `📅 <b>Weekly Attendance & Monthly Feedback Reminder</b>\n\n` +
        `Hi Tutors! 👋 Please make sure this week's <b>attendance has no red marks</b> and <b>no monthly feedback is left behind</b>.\n\n` +
        `If any class has a <b>red mark and has students</b>, please reach out to the <b>CS Group</b> or <b>Team Leader</b> immediately to adjust the schedule, as red marks will <b>affect your attendance KPI</b>.\n\n` +
        `Thank you for your cooperation! 🌟`;

      if (GROUP_CHAT_ID) {
        const grpRes = await sendTelegramMessage(GROUP_CHAT_ID, weeklyCombinedMsg, dryRun);
        sentLogs.push({ type: 'Weekly Combined Reminder (Tutor Group)', result: grpRes });
      }
    }

    return res.status(200).json({
      ok: true,
      mode: isTestSingleTutor ? `single-tutor (${targetTutorFilter})` : 'full-cron',
      triggerType,
      dryRun,
      mytTime: nowMyt.toISOString(),
      isSunday,
      pendingFeedbackTutorsCount: pendingByTutor.size,
      sentLogs,
    });
  } catch (err) {
    console.error('Telegram reminder error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}