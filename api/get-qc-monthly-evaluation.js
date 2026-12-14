import { queryD1 } from './_d1.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.max(1, parseInt(req.query.limit || '10', 10));
    const offset = (page - 1) * limit;

    const countRows = await queryD1(`SELECT COUNT(*) AS total FROM "QCMonthlyEvaluation"`);
    const total = Number(countRows[0]?.total || 0);

    const data = await queryD1(
      `SELECT * FROM "QCMonthlyEvaluation" ORDER BY "created_date" DESC, "id" DESC LIMIT ? OFFSET ?`,
      [limit, offset]
    );

    return res.status(200).json({
      success: true,
      data,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
}