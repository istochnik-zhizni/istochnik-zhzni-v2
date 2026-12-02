import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { parse } from "cookie";

function cookieHeader(value: string, maxAge: number) {
  return `${ADMIN_COOKIE}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=None`;
}

export const ADMIN_COOKIE = "istochnik_admin_session";
const ADMIN_LOGIN = process.env.ADMIN_LOGIN;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const ADMIN_SESSION_SECONDS = 7 * 24 * 60 * 60;
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

function attemptKey(login: unknown, clientKey: string) {
  return `${clientKey}:${String(login ?? "")}`;
}

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function checkAdminCredentials(login: unknown, password: unknown, clientKey = "unknown") {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD || !SESSION_SECRET) return false;
  const key = attemptKey(login, clientKey);
  const state = failedAttempts.get(key);
  if (state?.lockedUntil && state.lockedUntil > Date.now()) return false;
  if (state?.lockedUntil && state.lockedUntil <= Date.now()) failedAttempts.delete(key);
  if (login !== ADMIN_LOGIN || typeof password !== "string") {
    const next = { count: (state?.count ?? 0) + 1, lockedUntil: 0 };
    if (next.count >= MAX_LOGIN_ATTEMPTS) next.lockedUntil = Date.now() + LOCKOUT_MS;
    failedAttempts.set(key, next);
    return false;
  }
  const expected = createHash("sha256").update(ADMIN_PASSWORD).digest();
  const received = createHash("sha256").update(password).digest();
  const valid = timingSafeEqual(expected, received);
  if (valid) failedAttempts.delete(key);
  else {
    const next = { count: (state?.count ?? 0) + 1, lockedUntil: 0 };
    if (next.count >= MAX_LOGIN_ATTEMPTS) next.lockedUntil = Date.now() + LOCKOUT_MS;
    failedAttempts.set(key, next);
  }
  return valid;
}

export function adminLockoutSeconds(login: unknown, clientKey = "unknown") {
  const state = failedAttempts.get(attemptKey(login, clientKey));
  if (!state?.lockedUntil || state.lockedUntil <= Date.now()) return 0;
  return Math.ceil((state.lockedUntil - Date.now()) / 1000);
}

export function issueAdminSession(res: Response) {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD || !SESSION_SECRET) throw new Error("Admin credentials are not configured");
  const expires = Date.now() + ADMIN_SESSION_SECONDS * 1000;
  const payload = `${ADMIN_LOGIN}.${expires}`;
  const token = `${payload}.${sign(payload, SESSION_SECRET)}`;
  res.setHeader("Set-Cookie", cookieHeader(token, ADMIN_SESSION_SECONDS));
}

export function clearAdminSession(res: Response) {
  res.setHeader("Set-Cookie", cookieHeader("", 0));
}

export function isAdminRequest(req: Request) {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD || !SESSION_SECRET) return false;
  const token = parse(req.headers.cookie ?? "")[ADMIN_COOKIE];
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [login, expiresText, signature] = parts;
  const payload = `${login}.${expiresText}`;
  const expires = Number(expiresText);
  if (login !== ADMIN_LOGIN || !Number.isSafeInteger(expires) || expires <= Date.now()) return false;
  const expected = Buffer.from(sign(payload, SESSION_SECRET));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function requireAdmin(req: Request, res: Response) {
  if (isAdminRequest(req)) return true;
  res.status(401).json({ error: "Требуется вход в админ-панель" });
  return false;
}
