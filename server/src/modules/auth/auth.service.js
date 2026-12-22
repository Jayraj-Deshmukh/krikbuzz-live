import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { getPool } from '../../config/db.js';
import { createError } from '../../utils/errors.js';

export function sanitizeUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    points: Number(row.points ?? 0),
    createdAt: row.created_at,
  };
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      username: user.username,
      role: user.role,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}

export async function signup({ username, email, password }, pool = getPool()) {
  const normalizedEmail = email.toLowerCase();
  const passwordHash = await bcrypt.hash(password, 10);

  // Public signup ALWAYS assigns 'fan' role to prevent privilege escalation
  try {
    const [result] = await pool.query(
      `INSERT INTO users (username, email, password_hash, role, points)
       VALUES (?, ?, ?, 'fan', 0)`,
      [username, normalizedEmail, passwordHash]
    );

    const [rows] = await pool.query(
      `SELECT id, username, email, role, points, created_at FROM users WHERE id = ?`,
      [result.insertId]
    );
    const user = sanitizeUser(rows[0]);
    const token = signToken(user);
    return { token, user };
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      throw createError.conflict(
        'An account with that email or username already exists.',
        'USER_EXISTS'
      );
    }
    throw err;
  }
}

export async function login({ email, password }, pool = getPool()) {
  const normalizedEmail = email.toLowerCase();
  const [rows] = await pool.query(
    `SELECT id, username, email, password_hash, role, points, created_at
     FROM users WHERE email = ? LIMIT 1`,
    [normalizedEmail]
  );

  if (!rows.length) {
    throw createError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const row = rows[0];
  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) {
    throw createError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const user = sanitizeUser(row);
  const token = signToken(user);
  return { token, user };
}

export async function getUserById(userId, pool = getPool()) {
  const [rows] = await pool.query(
    `SELECT id, username, email, role, points, created_at FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (!rows.length) {
    throw createError.notFound('User not found', 'USER_NOT_FOUND');
  }
  return sanitizeUser(rows[0]);
}
