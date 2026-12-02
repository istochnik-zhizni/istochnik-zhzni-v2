import { randomUUID } from "node:crypto";
import { type Pool } from "mysql2/promise";
import { getPool as getSharedPool } from "../db";
import { ensureMediaTable, storePhotoReference } from "./siteMedia";

let initialized = false;
let initialization: Promise<void> | null = null;

function getPool() { return getSharedPool(); }

async function ensureColumn(db: Pool, table: string, column: string, definition: string) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS columnCount FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  if (Number((rows as Array<Record<string, unknown>>)[0]?.columnCount ?? 0) === 0) {
    try { await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`); }
    catch (error) { if ((error as { code?: string }).code !== "ER_DUP_FIELDNAME") throw error; }
  }
}

async function ensureIndex(db: Pool, table: string, index: string, createSql: string, required = false) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS indexCount FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  );
  if (Number((rows as Array<Record<string, unknown>>)[0]?.indexCount ?? 0) === 0) {
    try {
      await db.query(createSql);
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_KEYNAME") return;
      if (required) throw error;
      // Preserve all existing rows if an old installation contains duplicate non-null values.
      console.warn(`[Database] Could not add ${index}; existing data was left untouched.`, error);
    }
  }
}

export async function ensureAdminTables() {
  if (initialized) return;
  const db = getPool();
  if (!db) return;
  if (!initialization) {
    initialization = (async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY, openId VARCHAR(64) NOT NULL UNIQUE, name TEXT NULL,
        email VARCHAR(320) NULL, loginMethod VARCHAR(64) NULL, role ENUM('user','admin') NOT NULL DEFAULT 'user',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        lastSignedIn TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS site_orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        type VARCHAR(80) NOT NULL DEFAULT 'order',
        customer_name VARCHAR(255), phone VARCHAR(64), address TEXT, organization VARCHAR(255), city VARCHAR(255),
        district VARCHAR(120), object_type VARCHAR(120), payment VARCHAR(120), customer_comment TEXT,
        items_json LONGTEXT, total DECIMAL(12,2) NOT NULL DEFAULT 0,
        tracking_token VARCHAR(128), request_key VARCHAR(36) NULL, status VARCHAR(32) NOT NULL DEFAULT 'Новый',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_site_orders_request_key (request_key)
      )`);
      const orderColumns: Array<[string, string]> = [
        ["type", "VARCHAR(80) NOT NULL DEFAULT 'order'"],
        ["customer_name", "VARCHAR(255) NULL"], ["phone", "VARCHAR(64) NULL"],
        ["address", "TEXT NULL"], ["organization", "VARCHAR(255) NULL"], ["city", "VARCHAR(255) NULL"],
        ["district", "VARCHAR(120) NULL"], ["object_type", "VARCHAR(120) NULL"],
        ["payment", "VARCHAR(120) NULL"], ["customer_comment", "TEXT NULL"],
        ["items_json", "LONGTEXT NULL"], ["total", "DECIMAL(12,2) NOT NULL DEFAULT 0"],
        // VARCHAR keeps existing status values intact; the transition SQL below owns the state machine.
        ["status", "VARCHAR(32) NOT NULL DEFAULT 'Новый'"], ["tracking_token", "VARCHAR(128) NULL"],
        ["request_key", "VARCHAR(36) NULL"],
        ["created_at", "TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP"],
      ];
      for (const [column, definition] of orderColumns) await ensureColumn(db, "site_orders", column, definition);
      await ensureIndex(db, "site_orders", "uq_site_orders_tracking_token", "CREATE UNIQUE INDEX uq_site_orders_tracking_token ON site_orders (tracking_token)");
      await ensureIndex(db, "site_orders", "uq_site_orders_request_key", "CREATE UNIQUE INDEX uq_site_orders_request_key ON site_orders (request_key)", true);

      await db.query(`CREATE TABLE IF NOT EXISTS site_settings (
        setting_key VARCHAR(120) PRIMARY KEY, setting_value LONGTEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS site_water_points (
        id INT AUTO_INCREMENT PRIMARY KEY, address VARCHAR(255) NOT NULL, landmark VARCHAR(255) NOT NULL,
        top VARCHAR(20) NOT NULL, left_pos VARCHAR(20) NOT NULL, latitude DECIMAL(10,7) NULL, longitude DECIMAL(10,7) NULL, hours VARCHAR(80) NOT NULL DEFAULT '24/7',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS site_catalog_items (
        id VARCHAR(120) PRIMARY KEY, category_id VARCHAR(120) NOT NULL, title VARCHAR(255) NOT NULL,
        description TEXT, price DECIMAL(12,2) NOT NULL DEFAULT 0, price_text VARCHAR(255),
        unit VARCHAR(80) NOT NULL DEFAULT 'за штуку', tone VARCHAR(80) NOT NULL DEFAULT 'product-blue',
        photo_url TEXT, photo_urls LONGTEXT, in_stock TINYINT(1) NOT NULL DEFAULT 1, deleted TINYINT(1) NOT NULL DEFAULT 0,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS site_visits (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, visitor_key VARCHAR(64) NOT NULL,
        visited_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_site_visits_visited_at (visited_at), INDEX idx_site_visits_visitor_day (visitor_key, visited_at)
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS site_reviews (
        id INT AUTO_INCREMENT PRIMARY KEY, order_id INT, rating TINYINT NOT NULL, review_text TEXT,
        moderation_status VARCHAR(24) NOT NULL DEFAULT 'На проверке',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await ensureColumn(db, "site_reviews", "order_id", "INT NULL");
      await ensureColumn(db, "site_reviews", "rating", "TINYINT NOT NULL DEFAULT 5");
      await ensureColumn(db, "site_reviews", "review_text", "TEXT NULL");
      await ensureColumn(db, "site_reviews", "moderation_status", "VARCHAR(24) NOT NULL DEFAULT 'На проверке'");
      await ensureColumn(db, "site_reviews", "created_at", "TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP");
      await db.query(`CREATE TABLE IF NOT EXISTS site_partner_stores (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        locality VARCHAR(255) NOT NULL,
        address VARCHAR(500) NOT NULL,
        photo_data LONGTEXT,
        latitude DECIMAL(10,7), longitude DECIMAL(10,7),
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`);
      await ensureColumn(db, "site_partner_stores", "map_label", "VARCHAR(255) NULL");
      await ensureColumn(db, "site_water_points", "latitude", "DECIMAL(10,7) NULL");
      await ensureColumn(db, "site_water_points", "longitude", "DECIMAL(10,7) NULL");
      await ensureColumn(db, "site_catalog_items", "photo_urls", "LONGTEXT NULL");
      await ensureColumn(db, "site_catalog_items", "in_stock", "TINYINT(1) NOT NULL DEFAULT 1");
      await ensureMediaTable(db);
      initialized = true;
    })().finally(() => { initialization = null; });
  }
  await initialization;
}

export async function recordSiteVisit(visitorKey: string) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`INSERT INTO site_visits (visitor_key) VALUES (?)`, [visitorKey]);
}

export async function getSiteVisitStats() {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [rows] = await db.query(`
    SELECT COUNT(*) AS totalViews,
      COALESCE(SUM(visited_at >= CURRENT_DATE), 0) AS todayViews,
      COUNT(DISTINCT CASE WHEN visited_at >= CURRENT_DATE THEN visitor_key END) AS todayUnique
    FROM site_visits
  `);
  const row = (rows as Array<Record<string, unknown>>)[0] ?? {};
  return { todayViews: Number(row.todayViews ?? 0), todayUnique: Number(row.todayUnique ?? 0), totalViews: Number(row.totalViews ?? 0) };
}

type CustomerData = Record<string, unknown>;
type OrderInput = { type?: string; customer?: CustomerData; items?: unknown[]; total?: number; payment?: unknown; requestKey?: string };

function optionalText(value: unknown, maxLength: number) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, maxLength) : null;
}

export async function saveOrder(order: OrderInput) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const customer = order.customer ?? {};
  const total = Number(order.total ?? 0);
  if (!Number.isFinite(total) || total < 0) throw new Error("Invalid order total");
  const itemsJson = JSON.stringify(Array.isArray(order.items) ? order.items : []);
  if (itemsJson.length > 500_000) throw new Error("Order items are too large");
  const trackingToken = randomUUID();
  const requestKey = order.requestKey ?? null;
  try {
    const [result] = await db.execute(
      `INSERT INTO site_orders
      (type, customer_name, phone, address, organization, city, district, object_type, payment, customer_comment, items_json, total, tracking_token, request_key, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Новый')`,
      [
      optionalText(order.type, 80) ?? "order",
      optionalText(customer.name, 255), optionalText(customer.phone, 64), optionalText(customer.address, 2000),
      optionalText(customer.organization, 255), optionalText(customer.city, 255), optionalText(customer.district, 120),
      optionalText(customer.objectType, 120), optionalText(order.payment, 120), optionalText(customer.comment, 4000),
      itemsJson, total, trackingToken, requestKey,
      ],
    );
    const id = Number((result as { insertId?: number }).insertId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Database did not return an order id");
    return { id, trackingToken, status: "Новый" as const, created: true };
  } catch (error) {
    // If the browser retries after losing the response, reuse the committed order.
    if (!requestKey || (error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
    const [rows] = await db.execute(`SELECT id, tracking_token AS trackingToken, status FROM site_orders WHERE request_key = ? LIMIT 1`, [requestKey]);
    const existing = (rows as Array<{ id: number; trackingToken: string; status: string }>)[0];
    if (!existing) throw error;
    return { ...existing, id: Number(existing.id), created: false };
  }
}

function parseOrderRow({ itemsJson, ...row }: Record<string, unknown>) {
  let items: unknown[] = [];
  try { const parsed: unknown = JSON.parse(String(itemsJson || "[]")); if (Array.isArray(parsed)) items = parsed.filter((item) => item && typeof item === "object"); } catch { /* Keep a malformed legacy row readable. */ }
  return { ...row, id: Number(row.id), total: Number(row.total ?? 0), items };
}

export async function listOrders() {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [rows] = await db.query(`SELECT id, type, customer_name AS customerName, phone, address, organization, city,
    district, object_type AS objectType, payment, customer_comment AS comment, items_json AS itemsJson, total, status, created_at AS createdAt
    FROM site_orders ORDER BY created_at DESC, id DESC`);
  return (rows as Array<Record<string, unknown>>).map(parseOrderRow);
}

export async function advanceOrderStatus(id: number, expectedStatus: "Новый" | "Принят" | "Отправлен") {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [result] = await db.execute(
    `UPDATE site_orders SET status = CASE status WHEN 'Новый' THEN 'Принят' WHEN 'Принят' THEN 'Отправлен' WHEN 'Отправлен' THEN 'Выполнен' ELSE status END
     WHERE id = ? AND status = ?`,
    [id, expectedStatus],
  );
  const [rows] = await db.execute(`SELECT id, status, tracking_token AS trackingToken FROM site_orders WHERE id = ? LIMIT 1`, [id]);
  const row = (rows as Array<Record<string, unknown>>)[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    status: String(row.status) as "Новый" | "Принят" | "Отправлен" | "Выполнен",
    trackingToken: String(row.trackingToken ?? ""),
    advanced: Number((result as { affectedRows?: number }).affectedRows ?? 0) > 0,
  };
}

export async function getOrderByTrackingToken(trackingToken: string) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [rows] = await db.query(`SELECT id, type, customer_name AS customerName, phone, address, organization, city,
    district, object_type AS objectType, payment, customer_comment AS comment, items_json AS itemsJson, total, status, created_at AS createdAt
    FROM site_orders WHERE tracking_token = ? LIMIT 1`, [trackingToken]);
  const row = (rows as Array<Record<string, unknown>>)[0];
  return row ? parseOrderRow(row) : null;
}

export async function saveReview(review: { orderId: number; trackingToken: string; rating: number; text: string }) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const rating = Number(review.rating);
  const text = String(review.text ?? "").trim().slice(0, 2000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !text) throw new Error("Review requires a 1–5 rating and review text");
  const [orders] = await db.execute(
    `SELECT id FROM site_orders WHERE id = ? AND tracking_token = ? AND status = 'Выполнен' LIMIT 1`,
    [review.orderId, review.trackingToken],
  );
  if ((orders as Array<Record<string, unknown>>).length === 0) throw new Error("Only a completed tracked order can be reviewed");
  const [existing] = await db.execute(`SELECT id FROM site_reviews WHERE order_id = ? ORDER BY id DESC LIMIT 1`, [review.orderId]);
  const existingRow = (existing as Array<Record<string, unknown>>)[0];
  if (existingRow) {
    await db.execute(`UPDATE site_reviews SET rating = ?, review_text = ?, moderation_status = 'На проверке', created_at = CURRENT_TIMESTAMP WHERE id = ?`, [rating, text, Number(existingRow.id)]);
  } else {
    await db.execute(`INSERT INTO site_reviews (order_id, rating, review_text, moderation_status) VALUES (?, ?, ?, 'На проверке')`, [review.orderId, rating, text]);
  }
}

export async function listReviews(limit = 20) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const [rows] = await db.query(`SELECT id, rating, review_text AS text, created_at AS createdAt
    FROM site_reviews WHERE moderation_status = 'Опубликован' AND review_text IS NOT NULL AND TRIM(review_text) <> ''
    ORDER BY created_at DESC, id DESC LIMIT ${safeLimit}`);
  return (rows as Array<Record<string, unknown>>).map((row) => ({ ...row, rating: Math.max(1, Math.min(5, Number(row.rating) || 5)) }));
}

export type ReviewModerationStatus = "На проверке" | "Опубликован" | "Скрыт";

export async function listAdminReviews(limit = 100) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const [rows] = await db.query(`SELECT r.id, r.order_id AS orderId, r.rating, r.review_text AS text,
      r.moderation_status AS status, r.created_at AS createdAt, o.customer_name AS customerName
    FROM site_reviews r LEFT JOIN site_orders o ON o.id = r.order_id
    WHERE r.review_text IS NOT NULL AND TRIM(r.review_text) <> ''
    ORDER BY CASE r.moderation_status WHEN 'На проверке' THEN 0 WHEN 'Опубликован' THEN 1 ELSE 2 END,
      r.created_at DESC, r.id DESC LIMIT ${safeLimit}`);
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    ...row,
    orderId: row.orderId == null ? null : Number(row.orderId),
    rating: Math.max(1, Math.min(5, Number(row.rating) || 5)),
  }));
}

export async function setReviewModerationStatus(id: number, status: ReviewModerationStatus) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`UPDATE site_reviews SET moderation_status = ? WHERE id = ?`, [status, id]);
}

export async function deleteReview(id: number) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`DELETE FROM site_reviews WHERE id = ?`, [id]);
}

export async function getSiteData() {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [settings] = await db.query(`SELECT setting_key AS settingKey, setting_value AS settingValue FROM site_settings`);
  const [points] = await db.query("SELECT id, address, landmark, top, left_pos AS `left`, latitude, longitude, hours FROM site_water_points ORDER BY id");
  const [catalog] = await db.query(`SELECT id, category_id AS categoryId, title, description, price, price_text AS priceText, unit, tone, photo_url AS photoUrl, photo_urls AS photoUrls, in_stock AS inStock FROM site_catalog_items WHERE deleted = 0 ORDER BY updated_at DESC`);
  return {
    settings: Object.fromEntries((settings as Array<{ settingKey: string; settingValue: string }>).map((row) => [row.settingKey, row.settingValue])),
    points,
    catalog,
  };
}

export async function saveSetting(key: string, value: string) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [key, value]);
}

export async function saveWaterPoint(point: { id?: number; address: string; landmark: string; top: string; left: string; latitude?: number | null; longitude?: number | null; hours?: string }) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [result] = await db.execute(`INSERT INTO site_water_points (address, landmark, top, left_pos, latitude, longitude, hours) VALUES (?, ?, ?, ?, ?, ?, ?)`, [point.address, point.landmark, point.top, point.left, point.latitude ?? null, point.longitude ?? null, point.hours ?? "24/7"]);
  return (result as { insertId: number }).insertId;
}

export async function deleteWaterPoint(id: number) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`DELETE FROM site_water_points WHERE id = ?`, [id]);
}

export async function saveCatalogItem(item: { id: string; categoryId: string; title: string; description?: string; price?: number; priceText?: string; unit?: string; tone?: string; photoUrl?: string; photoUrls?: string[]; inStock?: boolean }) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const photos: string[] = [];
  for (const photo of item.photoUrls ?? (item.photoUrl ? [item.photoUrl] : [])) photos.push(await storePhotoReference(db, photo));
  await db.execute(`INSERT INTO site_catalog_items (id, category_id, title, description, price, price_text, unit, tone, photo_url, photo_urls, in_stock, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0) ON DUPLICATE KEY UPDATE category_id=VALUES(category_id), title=VALUES(title), description=VALUES(description), price=VALUES(price), price_text=VALUES(price_text), unit=VALUES(unit), tone=VALUES(tone), photo_url=VALUES(photo_url), photo_urls=VALUES(photo_urls), in_stock=VALUES(in_stock), deleted=0`, [item.id, item.categoryId, item.title, item.description ?? "", item.price ?? 0, item.priceText ?? null, item.unit ?? "за штуку", item.tone ?? "product-blue", photos[0] ?? null, JSON.stringify(photos), item.inStock === false ? 0 : 1]);
}

export async function deleteCatalogItem(id: string) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`UPDATE site_catalog_items SET deleted = 1 WHERE id = ?`, [id]);
}

export type PartnerStoreInput = {
  id?: number;
  name: string;
  city: string;
  address: string;
  photoUrl?: string;
  latitude?: number | null;
  longitude?: number | null;
  mapLabel?: string;
};

const partnerStoreSelect = `SELECT id, name, locality AS city, address, photo_data AS photoUrl,
  latitude, longitude, map_label AS mapLabel, created_at AS createdAt, updated_at AS updatedAt
  FROM site_partner_stores`;

export async function listPartnerStores() {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const [rows] = await db.query(`${partnerStoreSelect} ORDER BY city, name, id`);
  return rows as Array<Record<string, unknown>>;
}

export async function savePartnerStore(store: PartnerStoreInput) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  const photos: string[] = [];
  for (const photo of (store.photoUrl ?? "").split("|||").map((photo) => photo.trim()).filter(Boolean)) photos.push(await storePhotoReference(db, photo));
  const fields = [store.name.trim(), store.city.trim(), store.address.trim(), photos.join("|||") || null,
    store.latitude ?? null, store.longitude ?? null, store.mapLabel?.trim() || null];
  if (store.id) {
    await db.execute(`UPDATE site_partner_stores SET name=?, locality=?, address=?, photo_data=?, latitude=?, longitude=?, map_label=? WHERE id=?`, [...fields, store.id]);
    const [rows] = await db.execute(`SELECT id FROM site_partner_stores WHERE id=? LIMIT 1`, [store.id]);
    if (!(rows as unknown[]).length) throw new Error("Partner store not found");
    return store.id;
  }
  const [result] = await db.execute(`INSERT INTO site_partner_stores (name, locality, address, photo_data, latitude, longitude, map_label) VALUES (?, ?, ?, ?, ?, ?, ?)`, fields);
  return Number((result as { insertId: number }).insertId);
}

export async function deletePartnerStore(id: number) {
  await ensureAdminTables();
  const db = getPool();
  if (!db) throw new Error("Database is not available");
  await db.execute(`DELETE FROM site_partner_stores WHERE id=?`, [id]);
}
