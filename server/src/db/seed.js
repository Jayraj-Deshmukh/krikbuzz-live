import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { closePool, getPool, withTransaction } from '../config/db.js';
import { DEMO_MATCH, DEMO_PLAYERS } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);

export async function seedDatabase(pool = getPool()) {
  const adminHash = await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 10);
  const fanHash = await bcrypt.hash(env.SEED_FAN_PASSWORD, 10);
  const matchId = env.DEMO_MATCH_ID || DEMO_MATCH.id;

  return withTransaction(async (conn) => {
    // Seed admin user idempotently
    await conn.query(
      `INSERT INTO users (username, email, password_hash, role, points)
       VALUES (?, ?, ?, 'admin', 0)
       ON DUPLICATE KEY UPDATE role = 'admin'`,
      ['admin', env.SEED_ADMIN_EMAIL.toLowerCase(), adminHash]
    );

    // Seed demo fan user idempotently
    await conn.query(
      `INSERT INTO users (username, email, password_hash, role, points)
       VALUES (?, ?, ?, 'fan', 0)
       ON DUPLICATE KEY UPDATE username = username`,
      ['demo_fan', env.SEED_FAN_EMAIL.toLowerCase(), fanHash]
    );

    // Seed demo match idempotently without wiping live progress
    await conn.query(
      `INSERT INTO matches (
         id, title, venue, team_a, team_a_short, team_b, team_b_short,
         overs_limit, status, current_innings, batting_team, bowling_team, last_seq
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 1, ?, ?, 0)
       ON DUPLICATE KEY UPDATE title = VALUES(title), venue = VALUES(venue)`,
      [
        matchId,
        DEMO_MATCH.title,
        DEMO_MATCH.venue,
        DEMO_MATCH.team_a,
        DEMO_MATCH.team_a_short,
        DEMO_MATCH.team_b,
        DEMO_MATCH.team_b_short,
        env.DEMO_OVERS_LIMIT || DEMO_MATCH.overs_limit,
        DEMO_MATCH.team_a,
        DEMO_MATCH.team_b,
      ]
    );

    // Seed players idempotently
    for (const p of DEMO_PLAYERS) {
      await conn.query(
        `INSERT INTO players (match_id, team_name, name, role, batting_order, bowling_order)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           role = VALUES(role),
           batting_order = VALUES(batting_order),
           bowling_order = VALUES(bowling_order)`,
        [matchId, p.team_name, p.name, p.role, p.batting_order, p.bowling_order]
      );
    }

    return { matchId, playersSeeded: DEMO_PLAYERS.length };
  }, pool);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  seedDatabase()
    .then(async (result) => {
      console.log(
        `[seed] Ensured match "${result.matchId}" with ${result.playersSeeded} players and demo accounts`
      );
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[seed] Failed:', err.message);
      await closePool();
      process.exit(1);
    });
}
