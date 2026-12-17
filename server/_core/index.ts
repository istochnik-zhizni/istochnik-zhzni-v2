import "dotenv/config";
import { createHash } from "node:crypto";
import express, { type Response } from "express";
import { createServer } from "http";
import { getPool } from "../db";
import { addAboutGalleryPhoto, galleryMediaId, listAboutGallery, removeAboutGalleryPhoto } from "./aboutGallery";
import { InvalidPhoto, readMedia, saveMedia } from "./siteMedia";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { scheduleTelegramOrderAlert } from "./telegramOrderAlert";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import {
  clearAdminSession,
  issueAdminSession,
  checkAdminCredentials,
  adminLockoutSeconds,
  requireAdmin,
  isAdminRequest,
} from "./adminAuth";
import {
  advanceOrderStatus,
  deleteCatalogItem,
  deleteWaterPoint,
  ensureAdminTables,
  getOrderByTrackingToken,
  getSiteData,
  getSiteVisitStats,
  listOrders,
  listAdminReviews,
  listReviews,
  recordSiteVisit,
  saveCatalogItem,
  saveOrder,
  saveReview,
  saveSetting,
  saveWaterPoint,
  setReviewModerationStatus,
  deleteReview,
  listPartnerStores,
  savePartnerStore,
  deletePartnerStore,
} from "./adminData";

const adminOrderStreams = new Set<Response>();
const trackingStreams = new Map<string, Set<Response>>();

function sendSse(response: Response, payload: Record<string, unknown>) {
  if (!response.writableEnded && !response.destroyed) response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function attachSseHeartbeat(response: Response, onClose: () => void) {
  response.status(200).set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  response.flushHeaders();
  const heartbeat = setInterval(() => { if (!response.writableEnded && !response.destroyed) response.write(": keep-alive\n\n"); }, 20_000);
  response.on("close", () => { clearInterval(heartbeat); onClose(); });
}

function notifyAdminOrderChange(orderId: number, status?: string) {
  for (const stream of adminOrderStreams) sendSse(stream, { type: "orders-changed", orderId, status });
}

function notifyAdminReviewChange() {
  for (const stream of adminOrderStreams) sendSse(stream, { type: "reviews-changed" });
}

function parsePartnerStore(body: any, id?: number) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const city = typeof body?.city === "string" ? body.city.trim() : "";
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  const photoUrl = typeof body?.photoUrl === "string" ? body.photoUrl : "";
  const mapLabel = typeof body?.mapLabel === "string" ? body.mapLabel.trim() : "";
  const latitude = body?.latitude === "" || body?.latitude == null ? null : Number(body.latitude);
  const longitude = body?.longitude === "" || body?.longitude == null ? null : Number(body.longitude);
  if (!name || name.length > 255 || !city || city.length > 160 || !address || address.length > 500 || mapLabel.length > 255) return null;
  if (photoUrl.length > 4_000_100 || (photoUrl && photoUrl.split("|||").length > 2)) return null;
  if (latitude == null || longitude == null) return null;
  if (latitude != null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) return null;
  if (longitude != null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) return null;
  return { id, name, city, address, photoUrl, latitude, longitude, mapLabel };
}

function notifyCustomerStatus(trackingToken: string, orderId: number, status: string) {
  const streams = trackingStreams.get(trackingToken);
  if (!streams) return;
  for (const stream of streams) sendSse(stream, { type: "status", orderId, status });
}

function logDbFailure(operation: string, error: unknown) {
  // mysql2 errors can contain the submitted SQL and its personal data.
  const code = (error as { code?: string } | null)?.code;
  console.error(operation, typeof code === "string" && /^[A-Z0-9_]+$/.test(code) ? code : "DB_ERROR");
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Vercel serverless functions reject request bodies above 4.5 MB. Keep a small
  // safety margin for JSON metadata and base64-encoded image payloads.
  app.use(express.json({ limit: "4mb" }));
  app.use(express.urlencoded({ limit: "4mb", extended: true }));
  app.use(["/api/admin", "/api/orders", "/api/site-data", "/api/partners"], (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });

  app.get("/api/about-gallery", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try { return res.json(await listAboutGallery()); }
    catch (error) { logDbFailure("[AboutGallery] List failed", error); return res.status(503).json({ error: "Галерея цеха временно недоступна." }); }
  });
  app.post("/api/admin/about-gallery", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = req.body?.id;
    if (typeof id !== "string" || !galleryMediaId.test(id)) return res.status(400).json({ error: "Сначала загрузите фотографию." });
    try {
      const photo = await addAboutGalleryPhoto(id);
      if (!photo) return res.status(404).json({ error: "Файл фотографии не найден. Загрузите его снова." });
      return res.status(201).json({ photo });
    } catch (error) { logDbFailure("[AboutGallery] Add failed", error); return res.status(503).json({ error: "Не удалось добавить фотографию в галерею." }); }
  });
  app.delete("/api/admin/about-gallery/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    if (!galleryMediaId.test(req.params.id)) return res.status(400).json({ error: "Некорректный номер фотографии." });
    try { await removeAboutGalleryPhoto(req.params.id); return res.status(204).end(); }
    catch (error) { logDbFailure("[AboutGallery] Remove failed", error); return res.status(503).json({ error: "Не удалось удалить фотографию из галереи." }); }
  });

  app.post("/api/admin/media", (req, res, next) => {
    if (requireAdmin(req, res)) next();
  }, express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: 1_500_000 }), async (req, res) => {
    try {
      const mime = req.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
      if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: "Загрузите фото в формате JPEG, PNG или WebP." });
      const db = getPool();
      if (!db) throw new Error("Database is not available");
      await ensureAdminTables();
      return res.status(201).json({ url: await saveMedia(db, req.body, mime) });
    } catch (error) {
      if (error instanceof InvalidPhoto) return res.status(400).json({ error: error.message });
      logDbFailure("[Media] Save failed", error);
      return res.status(503).json({ error: "Не удалось сохранить фотографию. Попробуйте снова." });
    }
  });
  app.get("/api/media/:id", async (req, res) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{64}$/.test(id)) return res.status(404).end();
    try {
      const db = getPool();
      if (!db) throw new Error("Database is not available");
      const photo = await readMedia(db, id);
      if (!photo) return res.status(404).end();
      return res.set({ "Content-Type": photo.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" }).send(photo.bytes);
    } catch (error) {
      logDbFailure("[Media] Read failed", error);
      return res.status(503).end();
    }
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/geocode", async (req, res) => {
    const address = typeof req.query.address === "string" ? req.query.address.trim() : "";
    if (!address || address.length > 500) return res.status(400).json({ error: "Укажите адрес" });
    try {
      const query = address.match(/рыбниц|каменк|ершов|белоч|молокиш/i) ? address : `${address}, Рыбницкий район, Молдова`;
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=md&q=${encodeURIComponent(query)}`, { headers: { "User-Agent": "Istochnik-Zhizni/1.0 contact@istochnik.md", Accept: "application/json" } });
      if (!response.ok) return res.status(502).json({ error: "Сервис геокодирования временно недоступен" });
      const results = await response.json() as Array<{ lat: string; lon: string; display_name: string }>;
      const first = results.find((item) => Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)));
      if (!first) return res.status(404).json({ error: "Координаты по адресу не найдены" });
      return res.json({ latitude: Number(first.lat), longitude: Number(first.lon), label: first.display_name, results: results.slice(0, 5).map((item) => ({ latitude: Number(item.lat), longitude: Number(item.lon), label: item.display_name })) });
    } catch (error) { console.error("[Geocode] failed", error); return res.status(502).json({ error: "Не удалось выполнить геокодирование" }); }
  });
  app.get("/api/site-data", async (req, res) => {
    if (req.method === "GET" && !isAdminRequest(req)) {
      const forwardedFor = req.headers["x-forwarded-for"];
      const clientAddress = Array.isArray(forwardedFor) ? forwardedFor[0] : String(forwardedFor ?? req.ip ?? req.socket.remoteAddress ?? "unknown").split(",")[0].trim();
      const visitorKey = createHash("sha256").update(`${clientAddress}|${req.get("user-agent") ?? ""}`).digest("hex");
      try { await recordSiteVisit(visitorKey); } catch (error) { console.error("[Visits] Failed to record visit", error); }
    }
    try {
      return res.json(await getSiteData());
    } catch (error) {
      console.error("[SiteData] Could not load site data", error);
      return res.status(503).json({ error: "Данные сайта временно недоступны" });
    }
  });

  app.post("/api/admin/login", (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || "unknown";
    if (!checkAdminCredentials(req.body?.login, req.body?.password, clientKey)) {
      const retryAfter = adminLockoutSeconds(req.body?.login, clientKey);
      if (retryAfter > 0) res.setHeader("Retry-After", String(retryAfter));
      return res.status(retryAfter > 0 ? 429 : 401).json({ error: retryAfter > 0 ? `Слишком много попыток. Повторите через ${Math.ceil(retryAfter / 60)} минут.` : "Неверный логин или пароль" });
    }
    issueAdminSession(res);
    return res.json({ authenticated: true, login: req.body?.login });
  });
  app.get("/api/admin/session", (req, res) => res.json({ authenticated: isAdminRequest(req) }));
  app.get("/api/admin/stats", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { return res.json(await getSiteVisitStats()); }
    catch (error) { console.error("[Stats] Could not load stats", error); return res.status(503).json({ error: "Статистика временно недоступна" }); }
  });
  app.post("/api/admin/logout", (req, res) => { clearAdminSession(res); res.json({ authenticated: false }); });
  app.get("/api/admin/orders", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { return res.json(await listOrders()); }
    catch (error) { logDbFailure("[Orders] Could not load admin orders", error); return res.status(503).json({ error: "Заказы временно недоступны" }); }
  });
  app.get("/api/admin/reviews", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { return res.json(await listAdminReviews()); }
    catch (error) { console.error("[Reviews] Could not load admin reviews", error); return res.status(503).json({ error: "Отзывы временно недоступны" }); }
  });
  app.patch("/api/admin/reviews/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    const status = req.body?.status;
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер отзыва" });
    if (status !== "Опубликован" && status !== "Скрыт") return res.status(400).json({ error: "Некорректный статус отзыва" });
    try {
      await setReviewModerationStatus(id, status);
      notifyAdminReviewChange();
      return res.json({ ok: true, id, status });
    } catch (error) { console.error("[Reviews] Moderation update failed", error); return res.status(503).json({ error: "Не удалось изменить статус отзыва" }); }
  });
  app.delete("/api/admin/reviews/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер отзыва" });
    try {
      await deleteReview(id);
      notifyAdminReviewChange();
      return res.json({ ok: true, id });
    } catch (error) { console.error("[Reviews] Delete failed", error); return res.status(503).json({ error: "Не удалось удалить отзыв" }); }
  });
  app.get("/api/admin/partners", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { return res.json(await listPartnerStores()); }
    catch (error) { console.error("[Partners] Could not load stores", error); return res.status(503).json({ error: "Магазины-партнёры временно недоступны" }); }
  });
  app.post("/api/admin/partners", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const store = parsePartnerStore(req.body);
    if (!store) return res.status(400).json({ error: "Проверьте название, село/город, адрес, фото и координаты магазина" });
    try { return res.status(201).json({ ok: true, id: await savePartnerStore(store) }); }
    catch (error) { if (error instanceof InvalidPhoto) return res.status(400).json({ error: error.message }); logDbFailure("[Partners] Create failed", error); return res.status(503).json({ error: "Не удалось сохранить магазин-партнёр" }); }
  });
  app.put("/api/admin/partners/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер магазина" });
    const store = parsePartnerStore(req.body, id);
    if (!store) return res.status(400).json({ error: "Проверьте название, село/город, адрес, фото и координаты магазина" });
    try { return res.json({ ok: true, id: await savePartnerStore(store) }); }
    catch (error) { if (error instanceof InvalidPhoto) return res.status(400).json({ error: error.message }); const missing = error instanceof Error && error.message === "Partner store not found"; if (!missing) logDbFailure("[Partners] Update failed", error); return res.status(missing ? 404 : 503).json({ error: missing ? "Магазин не найден" : "Не удалось сохранить магазин-партнёр" }); }
  });
  app.delete("/api/admin/partners/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер магазина" });
    try { await deletePartnerStore(id); return res.json({ ok: true, id }); }
    catch (error) { console.error("[Partners] Delete failed", error); return res.status(503).json({ error: "Не удалось удалить магазин-партнёр" }); }
  });
  app.get("/api/admin/orders/events", (req, res) => {
    if (!requireAdmin(req, res)) return;
    adminOrderStreams.add(res);
    attachSseHeartbeat(res, () => adminOrderStreams.delete(res));
    sendSse(res, { type: "ready" });
  });
  app.patch("/api/admin/orders/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    const expectedStatus = req.body?.expectedStatus;
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер заказа" });
    if (!["Новый", "Принят", "Отправлен"].includes(expectedStatus)) return res.status(400).json({ error: "Некорректный исходный статус заказа" });
    try {
      const order = await advanceOrderStatus(id, expectedStatus);
      if (!order) return res.status(404).json({ error: "Заказ не найден" });
      if (order.advanced) {
        notifyAdminOrderChange(order.id, order.status);
        notifyCustomerStatus(order.trackingToken, order.id, order.status);
      }
      return res.json({ ok: true, id: order.id, status: order.status, advanced: order.advanced });
    } catch (error) {
      console.error("[Orders] Status transition failed", error);
      return res.status(503).json({ error: "Не удалось обновить статус заказа" });
    }
  });
  app.put("/api/admin/settings", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      for (const [key, value] of Object.entries(req.body ?? {})) {
        if (key.length > 120) return res.status(400).json({ error: "Некорректный ключ настройки" });
        const serialized = String(value);
        if (serialized.length > 3_000_000) return res.status(413).json({ error: "Файл настройки слишком большой" });
        await saveSetting(key, serialized);
      }
      return res.json(await getSiteData());
    } catch (error) { console.error("[Settings] Save failed", error); return res.status(503).json({ error: "Не удалось сохранить настройки сайта" }); }
  });
  app.post("/api/admin/water-points", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = req.body ?? {};
    const latitude = Number(body.latitude), longitude = Number(body.longitude);
    if (!body.address || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return res.status(400).json({ error: "Укажите адрес и точные координаты водомата" });
    try { const id = await saveWaterPoint({ ...body, latitude, longitude }); return res.status(201).json({ id }); }
    catch (error) { console.error("[WaterPoints] Save failed", error); return res.status(503).json({ error: "Не удалось сохранить адрес водомата" }); }
  });
  app.delete("/api/admin/water-points/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { await deleteWaterPoint(Number(req.params.id)); return res.json({ ok: true }); }
    catch (error) { console.error("[WaterPoints] Delete failed", error); return res.status(503).json({ error: "Не удалось удалить адрес водомата" }); }
  });
  app.post("/api/admin/catalog", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const item = req.body ?? {};
      if (typeof item.id !== "string" || typeof item.categoryId !== "string" || typeof item.title !== "string" || item.title.trim().length > 255) return res.status(400).json({ error: "Проверьте раздел, название и описание товара" });
      const photos = item.photoUrls ?? (item.photoUrl ? [item.photoUrl] : []);
      if (!Array.isArray(photos) || photos.length > 4 || photos.some((photo: unknown) => typeof photo !== "string" || photo.length > 2_000_050)) return res.status(400).json({ error: "Можно сохранить до 4 фотографий размером до 1.5 МБ каждая." });
      await saveCatalogItem(item);
      return res.json({ ok: true });
    } catch (error) { if (error instanceof InvalidPhoto) return res.status(400).json({ error: error.message }); logDbFailure("[Catalog] Save failed", error); return res.status(503).json({ error: "Не удалось сохранить товар в базе" }); }
  });
  app.delete("/api/admin/catalog/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { await deleteCatalogItem(req.params.id); return res.json({ ok: true }); }
    catch (error) { console.error("[Catalog] Delete failed", error); return res.status(503).json({ error: "Не удалось удалить товар" }); }
  });

  app.post("/api/orders", async (req, res) => {
    const order = req.body ?? {};
    const requiredText = (value: unknown) => typeof value === "string" && value.trim().length > 0;
    const type = order.type ?? "order";
    if (!order.customer || typeof order.customer !== "object" || !Array.isArray(order.items)
      || !requiredText(order.customer.name) || !requiredText(order.customer.phone)
      || !["order", "professional", "cooler", "product", "partner-business", "government-institution"].includes(type)
      || (type === "order" && (!order.items.length || !requiredText(order.customer.address)))
      || (order.requestKey != null && (typeof order.requestKey !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(order.requestKey)))) {
      return res.status(400).json({ error: "Проверьте данные заказа и попробуйте снова." });
    }
    try {
      const savedOrder = await saveOrder(order);
      scheduleTelegramOrderAlert(order, savedOrder, type);
      if (savedOrder.created) {
        console.info("[Orders] Persisted", { orderId: savedOrder.id, type });
        notifyAdminOrderChange(savedOrder.id, savedOrder.status);
      }
      return res.status(savedOrder.created ? 201 : 200).json({ accepted: true, orderId: savedOrder.id, trackingToken: savedOrder.trackingToken, status: savedOrder.status });
    } catch (error) {
      logDbFailure("[Orders] Database save failed; order was not acknowledged", error);
      if (!res.headersSent) res.status(503).json({ error: "Не удалось сохранить заказ. Проверьте соединение и отправьте его ещё раз — корзина сохранена." });
    }
  });
  app.get("/api/orders/track/:token", async (req, res) => {
    try {
      const order = await getOrderByTrackingToken(req.params.token);
      if (!order) return res.status(404).json({ error: "Заказ не найден" });
      return res.json(order);
    } catch (error) { console.error("[Orders] Tracking lookup failed", error); return res.status(503).json({ error: "Отслеживание заказа временно недоступно" }); }
  });
  app.get("/api/orders/track/:token/events", async (req, res) => {
    const token = req.params.token;
    let order;
    try { order = await getOrderByTrackingToken(token); }
    catch (error) { console.error("[Orders] Tracking stream lookup failed", error); return res.status(503).json({ error: "Отслеживание заказа временно недоступно" }); }
    if (!order) return res.status(404).json({ error: "Заказ не найден" });
    let streams = trackingStreams.get(token);
    if (!streams) { streams = new Set<Response>(); trackingStreams.set(token, streams); }
    const listenerSet = streams;
    listenerSet.add(res);
    attachSseHeartbeat(res, () => {
      listenerSet.delete(res);
      if (listenerSet.size === 0) trackingStreams.delete(token);
    });
    sendSse(res, { type: "snapshot", order });
  });
  app.get("/api/reviews", async (_req, res) => {
    try { res.json(await listReviews()); }
    catch (error) { console.error("[Reviews] Could not load reviews", error); res.status(503).json({ error: "Отзывы временно недоступны" }); }
  });
  app.get("/api/partners", async (_req, res) => {
    try { res.json(await listPartnerStores()); }
    catch (error) { console.error("[Partners] Could not load stores", error); res.status(503).json({ error: "Магазины-партнёры временно недоступны" }); }
  });
  app.post("/api/reviews", async (req, res) => {
    try {
      await saveReview({ orderId: Number(req.body?.orderId), trackingToken: String(req.body?.trackingToken ?? ""), rating: Number(req.body?.rating), text: String(req.body?.text ?? "") });
      notifyAdminReviewChange();
      return res.status(201).json({ ok: true });
    } catch (error) {
      console.error("[Reviews] Save failed", error);
      const message = error instanceof Error ? error.message : "Review save failed";
      const status = message === "Database is not available" ? 503 : message.includes("completed tracked order") ? 403 : 400;
      return res.status(status).json({ error: status === 503 ? "Не удалось сохранить отзыв. Попробуйте позже." : "Не удалось принять отзыв: оцените выполненный заказ и заполните текст." });
    }
  });

  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  registerOAuthRoutes(app);
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  app.use("/api", (error: { type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (error.type === "entity.too.large") return res.status(413).json({ error: "Файл слишком большой. Максимальный размер фотографии — 1.5 МБ." });
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Не удалось прочитать данные запроса." });
    return next(error);
  });
  app.use("/api", (_req, res) => res.status(404).json({ error: "Маршрут API не найден" }));
  if (process.env.NODE_ENV === "development") await setupVite(app, server);
  else if (!process.env.VERCEL) serveStatic(app);

  if (!process.env.VERCEL) {
    const port = Number(process.env.PORT || "3000");
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
    server.on("error", (error) => { console.error("Server failed:", error.message); process.exit(1); });
    server.listen(port, "0.0.0.0", () => console.log("Server listening on port " + port));
  }

  return app;
}

export const appPromise = startServer();
