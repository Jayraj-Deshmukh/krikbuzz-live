import { verifyToken } from '../modules/auth/auth.service.js';
import { createError } from '../utils/errors.js';

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token.trim();
}

export function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(createError.unauthorized('Bearer token required', 'TOKEN_MISSING'));
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      id: Number(payload.sub),
      username: payload.username,
      role: payload.role,
    };
    return next();
  } catch {
    return next(createError.unauthorized('Invalid or expired token', 'TOKEN_INVALID'));
  }
}

export function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) return next();

  try {
    const payload = verifyToken(token);
    req.user = {
      id: Number(payload.sub),
      username: payload.username,
      role: payload.role,
    };
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(createError.unauthorized('Authentication required', 'TOKEN_MISSING'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(createError.forbidden('You do not have permission for this action', 'ROLE_FORBIDDEN'));
    }
    return next();
  };
}
