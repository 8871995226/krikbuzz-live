import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { PublicUser, UserRole } from '../shared/types.ts';
import type { KrikbuzzDb } from './db.ts';

// Ephemeral in-memory fallback avoids hardcoded secrets while allowing local dev without extra config
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length > 0
    ? process.env.AUTH_SECRET.trim()
    : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

interface TokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  iat: number;
  exp: number;
}

export function signToken(user: Pick<PublicUser, 'id' | 'role' | 'email'>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' })
  ).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    iat: nowSec,
    exp: nowSec + 60 * 60 * 24 * 7, // 7 days
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${header}.${payloadB64}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payloadB64, sig] = parts;
  if (!header || !payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payloadB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!decoded.sub || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

export function createAuthMiddleware(db: KrikbuzzDb) {
  function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please log in.' });
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }
    const user = db.findUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    req.authUser = user;
    next();
  }

  function requireAdmin(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
    requireAuth(req, res, () => {
      if (req.authUser?.role !== 'admin') {
        res.status(403).json({
          error: 'Admin access required for this action.',
        });
        return;
      }
      next();
    });
  }

  return { requireAuth, requireAdmin };
}

/**
 * Sliding-window per-user rate limiter for fan chat.
 * Allows up to maxMessages within windowMs milliseconds.
 */
export class ChatRateLimiter {
  private readonly timestamps = new Map<string, number[]>();
  private readonly maxMessages: number;
  private readonly windowMs: number;

  constructor(maxMessages = 5, windowMs = 10_000) {
    this.maxMessages = maxMessages;
    this.windowMs = windowMs;
  }

  check(
    userId: string,
    nowMs = Date.now()
  ): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.timestamps.get(userId) ?? []).filter((t) => t > cutoff);

    if (recent.length >= this.maxMessages) {
      const oldest = recent[0];
      const retryAfterMs = Math.max(250, oldest + this.windowMs - nowMs);
      this.timestamps.set(userId, recent);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    recent.push(nowMs);
    this.timestamps.set(userId, recent);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxMessages - recent.length),
      retryAfterMs: 0,
    };
  }
}
