
import mysql from 'mysql2/promise';
import { env } from './env.js';

let pool = null;

export function createDbPool(overrides = {}) {
  const config = {
    host: overrides.host ?? env.DB_HOST,
    port: overrides.port ?? env.DB_PORT,
    user: overrides.user ?? env.DB_USER,
    password: overrides.password ?? env.DB_PASSWORD,
    database: overrides.database ?? env.DB_NAME,
    waitForConnections: true,
    connectionLimit: overrides.connectionLimit ?? env.DB_POOL_SIZE,
    queueLimit: 0,
    timezone: 'Z',
    multipleStatements: Boolean(overrides.multipleStatements),

    ...(env.DB_SSL || overrides.ssl
      ? {
          ssl: {
            rejectUnauthorized:
              env.DB_SSL_REJECT_UNAUTHORIZED,
            ...(env.DB_SSL_CA_BASE64
              ? {
                  ca: Buffer.from(
                    env.DB_SSL_CA_BASE64,
                    'base64'
                  ).toString('utf8'),
                }
              : {}),
          },
        }
      : {}),
  };

  return mysql.createPool(config);
}

export function getPool() {
  if (!pool) {
    pool = createDbPool();
  }
  return pool;
}

export function setPool(nextPool) {
  pool = nextPool;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function withTransaction(fn, activePool = getPool()) {
  const conn = await activePool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Preserve original error
    }
    throw err;
  } finally {
    conn.release();
  }
}
