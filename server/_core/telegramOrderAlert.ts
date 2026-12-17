import { waitUntil } from "@vercel/functions";

export type TelegramOrderInput = {
  customer?: Record<string, unknown>;
  items?: unknown[];
  total?: unknown;
};
type ContactMethod = "Viber" | "Telegram" | "WhatsApp" | "Звонок";
type HttpsUrl = `https://${string}`;
const ADMIN_URL = "https://istochnikzhizni.com/admin";
const TIMEOUT_MS = 5_000;

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

// Retain ordinary punctuation, but strip control codes and keep Unicode well-formed.
function plainText(value: unknown, limit: number): string {
  const source = text(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
  if (source.length <= limit) return source;
  let result = "";
  for (const char of source) {
    if (result.length + char.length >= limit) break;
    result += char;
  }
  return result + "…";
}

export function normalizeOrderPhone(value: unknown): string | null {
  const raw = text(value);
  if (!raw || !/^[+\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 9 && digits.startsWith("0")) digits = "373" + digits.slice(1);
  else if (digits.length === 8 && !raw.startsWith("+")) digits = "373" + digits;
  if (!/^[1-9]\d{9,14}$/.test(digits)) return null;
  return "+" + digits;
}

function allowedContact(value: unknown): ContactMethod | null {
  switch (text(value).toLowerCase()) {
    case "viber": case "вайбер": return "Viber";
    case "telegram": case "телеграм": return "Telegram";
    case "whatsapp": case "ватсап": return "WhatsApp";
    case "call": case "phone": case "звонок": case "телефон": return "Звонок";
    default: return null;
  }
}

function contactMethod(customer: Record<string, unknown>, comment: string) {
  const explicit = allowedContact(customer.contactMethod) ?? allowedContact(customer.messenger);
  if (explicit) return { method: explicit, specified: true };
  // Only a standalone labelled line counts, never casual mentions in free text.
  const labelled = comment.match(/^\s*Способ связи:\s*([^\r\n]+?)\s*$/im);
  const labelledMethod = allowedContact(labelled?.[1]);
  return { method: labelledMethod ?? "Звонок", specified: Boolean(labelledMethod) };
}

export function buildTelegramOrderMessage(order: TelegramOrderInput, orderId: number) {
  const customer = order.customer ?? {};
  const comment = text(customer.comment);
  const bottleNotes: string[] = [];
  const userComment = comment.replace(/\[Тара 19 л\]([\s\S]*?)\[\/Тара 19 л\]/g, (_block, note: string) => {
    bottleNotes.push(note.trim());
    return "";
  }).trim();
  const contact = contactMethod(customer, userComment);
  const phone = normalizeOrderPhone(customer.phone);
  const adminUrl: HttpsUrl = `${ADMIN_URL}?order=${encodeURIComponent(String(orderId))}`;
  // For Viber, a phone call, or an invalid number, keep only the HTTPS admin button.
  const contactUrl: HttpsUrl = phone && contact.method === "Telegram" ? `https://t.me/${phone}`
    : phone && contact.method === "WhatsApp" ? `https://wa.me/${phone.slice(1)}` : adminUrl;
  const items = (Array.isArray(order.items) ? order.items : []).slice(0, 30).map((value) => {
    const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return `${plainText(item.title, 100) || "Товар"} × ${plainText(item.quantity, 20) || "—"}`;
  }).join("\n");
  const total = Number(order.total ?? 0);
  // Per-section limits keep the entire plain message below Telegram's 4096 limit.
  const commentText = plainText(userComment, 650);
  const message = [
    `🆕 НОВЫЙ ЗАКАЗ #${orderId} | #${contact.method}`,
    `Имя: ${plainText(customer.name, 160) || "—"}`,
    `Телефон: ${plainText(phone ?? customer.phone, 80) || "—"}`,
    `Способ связи: ${contact.specified ? contact.method : "Не указан — позвонить по телефону"}`,
    `Адрес: ${plainText(customer.address, 400) || "—"}`,
    `Район: ${plainText(customer.district, 160) || "—"}`,
    `Товары / количество:\n${plainText(items, 1_000) || "—"}`,
    `Тара 19 л / обмен:\n${plainText(bottleNotes.join("\n"), 650) || "Не указано"}`,
    ...(commentText ? [`Комментарий клиента:\n${commentText}`] : []),
    `Итого: ${Number.isFinite(total) ? plainText(total.toLocaleString("ru-RU", { maximumFractionDigits: 2 }), 80) : "—"} руб.`,
  ].join("\n\n");
  const contactLabel = contact.method === "Telegram" ? "Написать в Telegram" : "Написать в WhatsApp";
  return {
    text: message,
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [
      ...(contactUrl !== adminUrl ? [[{ text: contactLabel, url: contactUrl }]] : []),
      [{ text: "Открыть заказ в админке", url: adminUrl }],
    ] },
  };
}

function logAlert(orderId: number, outcome: string, details: { status?: number; apiCode?: number; description?: string; resolvedChatId?: number } = {}) {
  // Log Telegram's description, not the outgoing payload, raw response, or fetch error.
  console.info("[TelegramOrderAlert]", { orderId, outcome, ...details });
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

async function telegramRequest(token: string, method: "sendMessage" | "getUpdates", payload: Record<string, unknown>, signal: AbortSignal) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
    redirect: "error",
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (response.ok || signal.aborted) throw error;
    // A proxy may reply with non-JSON. Still keep the HTTP status for diagnosis.
  }
  const data = record(body);
  return {
    ok: response.ok && data.ok === true,
    httpOk: response.ok,
    status: response.status,
    apiCode: typeof data.error_code === "number" && Number.isSafeInteger(data.error_code) ? data.error_code : undefined,
    description: typeof data.description === "string" ? data.description : undefined,
    result: data.result,
  };
}

function logTelegramFailure(orderId: number, reply: Awaited<ReturnType<typeof telegramRequest>>, secrets: string[], prefix = "") {
  let description = reply.description;
  for (const secret of secrets) {
    if (secret) description = description?.replaceAll(secret, "[скрыто]").replaceAll(encodeURIComponent(secret), "[скрыто]");
  }
  logAlert(orderId, `${prefix}${reply.httpOk ? "api_error" : "http_error"}`, {
    ...(reply.httpOk ? {} : { status: reply.status }),
    ...(reply.apiCode === undefined ? {} : { apiCode: reply.apiCode }),
    ...(description === undefined ? {} : { description }),
  });
}

function confirmedPrivateChats(updates: unknown, linkSecret: string) {
  const chats = new Set<number>();
  if (!Array.isArray(updates)) return chats;
  for (const update of updates) {
    const message = record(record(update).message);
    const chat = record(message.chat);
    const from = record(message.from);
    // A public /start and group commands must never authorize access to order data.
    if (message.text === `/start ${linkSecret}` && chat.type === "private" && from.id === chat.id && from.is_bot === false
        && typeof chat.id === "number" && Number.isSafeInteger(chat.id) && chat.id > 0) {
      chats.add(chat.id);
    }
  }
  return chats;
}

export async function sendTelegramOrderAlert(order: TelegramOrderInput, orderId: number): Promise<void> {
  let signal: AbortSignal | undefined;
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim() ?? "";
    const linkSecret = process.env.TELEGRAM_CHAT_LINK_SECRET?.trim() ?? "";
    const canDiscoverChat = /^[A-Za-z0-9_-]{43,64}$/.test(linkSecret);
    if (!token || (!chatId && !canDiscoverChat)) { logAlert(orderId, "skipped_missing_config"); return; }
    signal = AbortSignal.timeout(TIMEOUT_MS);
    const payload = buildTelegramOrderMessage(order, orderId);
    const secrets = [token, linkSecret, chatId];
    if (chatId) {
      const primary = await telegramRequest(token, "sendMessage", { chat_id: chatId, ...payload }, signal);
      if (primary.ok) { logAlert(orderId, "sent"); return; }
      logTelegramFailure(orderId, primary, secrets);
      // Retry only after a definite rejection. A timeout or unknown error may have delivered the message.
      if (!(primary.status === 400 || (primary.httpOk && primary.apiCode === 400))
          || !/^(?:bad request:\s*)?chat not found[.!]?$/i.test(primary.description?.trim() ?? "")) return;
    }
    if (!canDiscoverChat) { logAlert(orderId, "fallback_not_configured"); return; }

    // Read one queued batch without advancing the bot's offset or altering its update subscriptions.
    const updates = await telegramRequest(token, "getUpdates", { limit: 100, timeout: 0 }, signal);
    if (!updates.ok) { logTelegramFailure(orderId, updates, secrets, "updates_"); return; }
    const chats = confirmedPrivateChats(updates.result, linkSecret);
    if (chats.size > 1) { logAlert(orderId, "fallback_chat_ambiguous"); return; }
    const resolvedChatId = chats.values().next().value;
    if (resolvedChatId === undefined || String(resolvedChatId) === chatId) {
      logAlert(orderId, "fallback_chat_not_found"); return;
    }
    const fallback = await telegramRequest(token, "sendMessage", { chat_id: String(resolvedChatId), ...payload }, signal);
    if (!fallback.ok) { logTelegramFailure(orderId, fallback, [...secrets, String(resolvedChatId)], "fallback_"); return; }
    logAlert(orderId, "sent_via_fallback", { resolvedChatId });
  } catch {
    logAlert(orderId, signal?.aborted ? "timeout" : "request_failed");
  }
}

// Call synchronously inside the active checkout request, after saveOrder resolves
// and before sending its unchanged response. No timers, detached callbacks, or await.
export function scheduleTelegramOrderAlert(order: TelegramOrderInput, savedOrder: { id: number; created: boolean }, type: string): void {
  if (type !== "order" || !savedOrder.created) return;
  try {
    waitUntil(sendTelegramOrderAlert(order, savedOrder.id));
  } catch {
    // Even a runtime registration failure must never enter checkout's DB catch.
    logAlert(savedOrder.id, "registration_failed");
  }
}
