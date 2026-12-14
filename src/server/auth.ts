import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

let claimedSalt: string | null = null;
let claimedHashHex: string | null = null;

function hashSecret(secret: string, salt: string): Buffer {
  return crypto.scryptSync(secret, salt, 32);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAuthMode(): 'env-passcode' | 'claimed-passcode' | 'open-preview' {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return 'env-passcode';
  }
  if (claimedHashHex) {
    return 'claimed-passcode';
  }
  return 'open-preview';
}

export function isAuthEnforced(): boolean {
  return getAuthMode() !== 'open-preview';
}

export function claimPreviewPasscode(passcode: string): { ok: boolean; error?: string } {
  if (getAuthMode() !== 'open-preview') {
    return { ok: false, error: 'Workspace passcode is already configured.' };
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 8 || trimmed.length > 128) {
    return { ok: false, error: 'Passcode must be between 8 and 128 characters.' };
  }
  claimedSalt = crypto.randomBytes(16).toString('hex');
  claimedHashHex = hashSecret(trimmed, claimedSalt).toString('hex');
  return { ok: true };
}

export function verifyPasscode(passcode: string): boolean {
  const mode = getAuthMode();
  if (mode === 'env-passcode') {
    const expected = (process.env.ADMIN_PASSCODE || '').trim();
    return expected.length > 0 && timingSafeEqualStr(passcode.trim(), expected);
  }
  if (mode === 'claimed-passcode' && claimedSalt && claimedHashHex) {
    const derived = hashSecret(passcode.trim(), claimedSalt).toString('hex');
    return timingSafeEqualStr(derived, claimedHashHex);
  }
  return false;
}

export function issueSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ exp: expiresAt, n: nonce })).toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export function requireAuthIfEnabled(req: Request, res: Response, next: NextFunction) {
  if (!isAuthEnforced()) {
    next();
    return;
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !verifySessionToken(token)) {
    res.status(401).json({
      error: 'Authentication required. Sign in with your workspace passcode to call protected API endpoints.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }
  next();
}
