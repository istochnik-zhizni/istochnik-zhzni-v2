import "dotenv/config";
import { createHash } from "node:crypto";
import express, { type Response } from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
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
  if (photoUrl.length > 8_000_000 || (photoUrl && !photoUrl.split("|||").every((item: string) => /^(https?:\/\/|data:image\/[a-zA-Z0-9.+-]+;base64,)/.test(item.trim())))) return null;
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

async function sendTelegramNotification(order: Record<string, any>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const items = Array.isArray(order.items)
    ? order.items.map((item: { title?: string; quantity?: number; price?: number }) => `• ${item.title ?? "Товар"} × ${item.quantity ?? 1} — ${item.price ?? 0} ₽`).join("\n")
    : "• Состав заказа не указан";
  const customer = order.customer ?? {};
  const message = [
    order.type ? `Новая заявка (${order.type}) с сайта «Источник жизни»` : "Новый заказ с сайта «Источник жизни»",
    `Имя: ${customer.name ?? "—"}`, `Телефон: ${customer.phone ?? "—"}`,
    `Организация: ${customer.organization ?? "—"}`, `Город/село: ${customer.city ?? "—"}`,
    `Тип объекта: ${customer.objectType ?? "—"}`, `Район: ${customer.district ?? "—"}`,
    `Адрес: ${customer.address ?? "—"}`, `Оплата: ${order.payment ?? "—"}`,
    `Комментарий: ${customer.comment || "—"}`, "", items, `Итого: ${order.total ?? 0} ₽`,
  ].join("\n");
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text: message }),
    });
    if (!response.ok) console.error("[Orders] Telegram rejected order", await response.text());
  } catch (error) {
    console.error("[Orders] Telegram delivery failed", error);
  }
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Vercel serverless functions reject request bodies above 4.5 MB. Keep a small
  // safety margin for JSON metadata and base64-encoded image payloads.
  app.use(express.json({ limit: "4mb" }));
  app.use(express.urlencoded({ limit: "4mb", extended: true }));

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
    catch (error) { console.error("[Orders] Could not load admin orders", error); return res.status(503).json({ error: "Заказы временно недоступны" }); }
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
   catch (error) { console.error("[Partners] Create failed", error); return res.status(503).json({ error: error instanceof Error ? error.message : "Не удалось сохранить магазин-партнёр" }); }
  });
  app.put("/api/admin/partners/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Некорректный номер магазина" });
    const store = parsePartnerStore(req.body, id);
    if (!store) return res.status(400).json({ error: "Проверьте название, село/город, адрес, фото и координаты магазина" });
    try { return res.json({ ok: true, id: await savePartnerStore(store) }); }
    catch (error) { const missing = error instanceof Error && error.message === "Partner store not found"; return res.status(missing ? 404 : 503).json({ error: missing ? "Магазин не найден" : "Не удалось сохранить магазин-партнёр" }); }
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
      const photos = Array.isArray(item.photoUrls) ? item.photoUrls : [];
      if (photos.some((photo: unknown) => typeof photo !== "string" || photo.length > 2_100_000) || JSON.stringify(photos).length > 3_200_000) return res.status(413).json({ error: "Фотография слишком большая. Сожмите её до разрешённого размера (до 1.5 МБ) перед загрузкой" });
      await saveCatalogItem(item);
      return res.json({ ok: true });
    } catch (error) { console.error("[Catalog] Save failed", error); return res.status(503).json({ error: "Не удалось сохранить товар в базе" }); }
  });
  app.delete("/api/admin/catalog/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try { await deleteCatalogItem(req.params.id); return res.json({ ok: true }); }
    catch (error) { console.error("[Catalog] Delete failed", error); return res.status(503).json({ error: "Не удалось удалить товар" }); }
  });

  app.post("/api/orders", async (req, res) => {
    const order = req.body ?? {};
    if (!order.customer || typeof order.customer !== "object" || !Array.isArray(order.items)) {
      return res.status(400).json({ error: "Проверьте данные заказа и попробуйте снова." });
    }
    try {
      const savedOrder = await saveOrder(order);
      notifyAdminOrderChange(savedOrder.id, savedOrder.status);
      res.status(201).json({ accepted: true, orderId: savedOrder.id, trackingToken: savedOrder.trackingToken, status: savedOrder.status });
      void sendTelegramNotification(order);
    } catch (error) {
      console.error("[Orders] Database save failed; order was not acknowledged", error);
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
