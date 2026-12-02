import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool } from "../db";
import { ensureMediaTable } from "./siteMedia";

const pending = new WeakMap<Pool, Promise<void>>();
export const galleryMediaId = /^[a-f0-9]{64}$/;
export type GalleryPhoto = { id: string; url: string };
const photo = (id: string): GalleryPhoto => ({ id, url: `/api/media/${id}` });

async function galleryPool(): Promise<Pool> {
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  let ready = pending.get(db);
  if (!ready) {
    ready = db.query(`CREATE TABLE IF NOT EXISTS site_about_gallery (
      sort_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      media_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE
    )`).then(() => undefined).catch((error: unknown) => {
      pending.delete(db);
      throw error;
    });
    pending.set(db, ready);
  }
  await ready;
  return db;
}

export async function listAboutGallery(): Promise<GalleryPhoto[]> {
  const db = await galleryPool();
  const [rows] = await db.query<RowDataPacket[]>("SELECT media_id FROM site_about_gallery ORDER BY sort_id");
  return rows.map((row) => photo(row.media_id));
}

export async function addAboutGalleryPhoto(id: string): Promise<GalleryPhoto | null> {
  const db = await galleryPool();
  await ensureMediaTable(db);
  const [rows] = await db.execute<RowDataPacket[]>("SELECT id FROM site_media WHERE id = ?", [id]);
  if (!rows.length) return null;
  await db.execute("INSERT INTO site_about_gallery (media_id) VALUES (?) ON DUPLICATE KEY UPDATE media_id = VALUES(media_id)", [id]);
  return photo(id);
}

export async function removeAboutGalleryPhoto(id: string): Promise<void> {
  const db = await galleryPool();
  // The same file can be used elsewhere, so only remove its gallery entry.
  await db.execute("DELETE FROM site_about_gallery WHERE media_id = ?", [id]);
}
