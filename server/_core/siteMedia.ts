import { createHash } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";

export const MAX_MEDIA_BYTES = 1_500_000;
export type MediaMime = "image/jpeg" | "image/png" | "image/webp";
/** Binary result for GET /api/media/:id; bytes is a compatibility alias of buffer. */
export type StoredMedia = { mime: MediaMime; buffer: Buffer; bytes: Buffer };

/** Validation errors can be exposed by the authenticated upload route as HTTP 400/413/415. */
export class SiteMediaError extends Error {
  constructor(message: string, public readonly statusCode: 400 | 413 | 415 = 400) {
    super(message);
    this.name = "SiteMediaError";
  }
}

/** Alias for integrations using `error instanceof InvalidPhoto`. */
export { SiteMediaError as InvalidPhoto };

const initialization = new WeakMap<Pool, Promise<void>>();

/** ensureMediaTable(db: Pool): Promise<void>. Creates only site_media; no legacy data changes. */
export async function ensureMediaTable(db: Pool): Promise<void> {
  let pending = initialization.get(db);
  if (!pending) {
    pending = db.query(`CREATE TABLE IF NOT EXISTS site_media (
      id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      mime VARCHAR(32) NOT NULL,
      data MEDIUMBLOB NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).then(() => undefined).catch((error: unknown) => {
      initialization.delete(db);
      throw error;
    });
    initialization.set(db, pending);
  }
  await pending;
}

function detectMime(buffer: Buffer): MediaMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer.length >= 16 && buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP" &&
      ["VP8 ", "VP8L", "VP8X"].includes(buffer.toString("ascii", 12, 16)) &&
      buffer.readUInt32LE(4) + 8 === buffer.length) return "image/webp";
  return null;
}

/**
 * saveMedia(db: Pool, buffer: Buffer, mime: string): Promise<string>.
 * Validates 1..1,500,000 bytes and JPEG/PNG/WebP magic bytes matching the declared MIME.
 * Stores bytes in MySQL (never the filesystem); SHA-256 content ID deduplicates concurrent saves.
 * Returns the stable root-relative URL /api/media/<64 lowercase hex>.
 */
export async function saveMedia(db: Pool, buffer: Buffer, mime: string): Promise<string> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new SiteMediaError("Фотография пуста или повреждена.");
  if (buffer.length > MAX_MEDIA_BYTES) throw new SiteMediaError("Фотография превышает допустимый размер 1,5 МБ.", 413);
  const actualMime = detectMime(buffer);
  const declaredMime = mime.split(";", 1)[0].trim().toLowerCase();
  if (!actualMime || actualMime !== declaredMime) {
    throw new SiteMediaError("Допустимы только фотографии JPEG, PNG и WebP с корректным типом файла.", 415);
  }
  const id = createHash("sha256").update(buffer).digest("hex");
  await ensureMediaTable(db);
  await db.execute(
    "INSERT INTO site_media (id, mime, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE id = id",
    [id, actualMime, buffer],
  );
  return `/api/media/${id}`;
}

/** readMedia(db: Pool, id: string): Promise<StoredMedia | null>. Invalid/missing IDs return null. */
export async function readMedia(db: Pool, id: string): Promise<StoredMedia | null> {
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) return null;
  await ensureMediaTable(db);
  const [rows] = await db.execute<RowDataPacket[]>("SELECT mime, data FROM site_media WHERE id = ? LIMIT 1", [id]);
  const row = rows[0];
  if (!row) return null;
  const buffer = row.data as unknown;
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_MEDIA_BYTES || detectMime(buffer) !== row.mime) return null;
  return { mime: row.mime as MediaMime, buffer, bytes: buffer };
}

function safeReference(raw: string): string {
  if (raw.length > 4096 || /[\s\\\u0000-\u001f\u007f]/.test(raw) || raw.includes("|||")) {
    throw new SiteMediaError("Некорректная ссылка на фотографию.");
  }
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname && !url.username && !url.password) return raw;
    } catch { /* Reject malformed URLs below. */ }
  } else if (raw.startsWith("/") && !raw.startsWith("//")) {
    try {
      const decoded = decodeURIComponent(raw.split(/[?#]/, 1)[0]);
      if (!decoded.startsWith("//") && !/[\\\u0000-\u0020\u007f]/.test(decoded) &&
          !decoded.split("/").some((part) => part === "." || part === "..")) return raw;
    } catch { /* Reject invalid percent encoding below. */ }
  }
  throw new SiteMediaError("Укажите HTTP(S)-ссылку или безопасный локальный путь, начинающийся с /.");
}

/**
 * storePhotoReference(db: Pool, raw: string): Promise<string>.
 * Empty input stays empty. HTTP(S) URLs without credentials and safe root-relative local paths
 * are retained without fetching them. A legacy base64 JPEG/PNG/WebP data URL is decoded,
 * validated and stored via saveMedia. No existing catalog/partner rows are migrated or edited.
 * Rejects other schemes, protocol-relative URLs, traversal and malformed/oversized data URLs.
 */
export async function storePhotoReference(db: Pool, raw: string): Promise<string> {
  if (typeof raw !== "string") throw new SiteMediaError("Некорректная фотография.");
  const value = raw.trim();
  if (!value) return "";
  if (!/^data:/i.test(value)) return safeReference(value);
  if (value.length > Math.ceil(MAX_MEDIA_BYTES / 3) * 4 + 64) {
    throw new SiteMediaError("Фотография превышает допустимый размер 1,5 МБ.", 413);
  }
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match || match[2].length % 4 !== 0) throw new SiteMediaError("Некорректный формат фотографии: ожидается JPEG, PNG или WebP в base64.");
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.toString("base64") !== match[2]) throw new SiteMediaError("Фотография содержит повреждённые данные base64.");
  return saveMedia(db, buffer, match[1]);
}
