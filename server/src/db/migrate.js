
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Shared connection configuration
const getConnectionConfig = () => ({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,

  ...(env.DB_SSL
    ? {
        ssl: {
          rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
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
    : {
        allowPublicKeyRetrieval: true,
      }),
});

export async function runMigrations({ dbName = env.DB_NAME } = {}) {
  const safeDbName = dbName.replace(/`/g, '');

  const bootstrapConn = await mysql.createConnection(
    getConnectionConfig()
  );

  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${safeDbName}\`
       CHARACTER SET utf8mb4
       COLLATE utf8mb4_unicode_ci`
    );
  } catch (err) {
    // Managed cloud MySQL users often have rights only to a pre-created database
    if (
      err?.code !== 'ER_DBACCESS_DENIED_ERROR' &&
      err?.code !== 'ER_SPECIFIC_ACCESS_DENIED_ERROR' &&
      err?.code !== 'ER_ACCESS_DENIED_ERROR'
    ) {
      throw err;
    }
  } finally {
    await bootstrapConn.end();
  }

  const conn = await mysql.createConnection({
    ...getConnectionConfig(),
    database: dbName,
    multipleStatements: true
  });

  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    const sql = await fs.readFile(schemaPath, 'utf8');

    await conn.query(sql);

    return { database: dbName };
  } finally {
    await conn.end();
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === __filename;

if (isMain) {
  runMigrations()
    .then(({ database }) => {
      console.log(
        `[migrate] Schema ensured on database "${database}"`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] Failed:', err.message);
      process.exit(1);
    });
}
