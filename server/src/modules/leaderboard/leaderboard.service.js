import { getPool } from '../../config/db.js';

export async function getLeaderboard({ limit = 25 } = {}, pool = getPool()) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);

  const [rows] = await pool.query(
    `SELECT
       u.id,
       u.username,
       u.role,
       u.points,
       COUNT(p.id) AS total_predictions,
       SUM(CASE WHEN p.status = 'won' THEN 1 ELSE 0 END) AS won_predictions,
       SUM(CASE WHEN p.status = 'lost' THEN 1 ELSE 0 END) AS lost_predictions,
       SUM(CASE WHEN p.status = 'pending' THEN 1 ELSE 0 END) AS pending_predictions
     FROM users u
     LEFT JOIN predictions p ON p.user_id = u.id
     GROUP BY u.id, u.username, u.role, u.points
     ORDER BY u.points DESC, won_predictions DESC, u.id ASC
     LIMIT ?`,
    [safeLimit]
  );

  return rows.map((row, idx) => {
    const won = Number(row.won_predictions || 0);
    const lost = Number(row.lost_predictions || 0);
    const settled = won + lost;
    return {
      rank: idx + 1,
      userId: Number(row.id),
      username: row.username,
      role: row.role,
      points: Number(row.points || 0),
      totalPredictions: Number(row.total_predictions || 0),
      wonPredictions: won,
      lostPredictions: lost,
      pendingPredictions: Number(row.pending_predictions || 0),
      accuracyPct: settled > 0 ? Math.round((won * 1000) / settled) / 10 : null,
    };
  });
}
