import { waitUntil } from "@vercel/functions";

export type TelegramOrderInput = {
  customer?: Record<string, unknown>;
  items?: unknown[];
  total?: unknown;
};
type ContactMethod = "Viber" | "Telegram" | "WhatsApp" | "Звонок";
const ADMIN_URL = "https://istochnikzhizni.com/admin";
const TIMEOUT_MS = 5_000;

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

// Bound the encoded HTML, not only the source text. Never cut an entity or emoji.
function html(value: unknown, limit: number): string {
  const source = text(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  let result = "";
  for (const char of source) {
    const escaped = char === "&" ? "&amp;" : char === "<" ? "&lt;" : char === ">" ? "&gt;" : char === '"' ? "&quot;" : char === "'" ? "&#39;" : char;
    if (result.length + escaped.length > limit - 1) return result + "…";
    result += escaped;
  }
  return result;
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
  const adminUrl = `${ADMIN_URL}?order=${encodeURIComponent(String(orderId))}`;
  const contactUrl = phone && contact.method === "Telegram" ? `https://t.me/${phone}`
    : phone && contact.method === "WhatsApp" ? `https://wa.me/${phone.slice(1)}` : adminUrl;
  const items = (Array.isArray(order.items) ? order.items : []).slice(0, 30).map((value) => {
    const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return `${text(item.title).slice(0, 100) || "Товар"} × ${text(item.quantity).slice(0, 20) || "—"}`;
  }).join("\n");
  const total = Number(order.total ?? 0);
  // Per-section encoded limits keep the entire valid HTML below Telegram's
  // 4096-character limit, even before entity parsing. Full details stay in admin.
  const message = [
    `<b>🆕 НОВЫЙ ЗАКАЗ #${orderId} | #${contact.method}</b>`,
    `Имя: ${html(customer.name, 160) || "—"}`,
    // Telegram inline buttons do not support tel:/viber: protocols. For those
    // methods use the authenticated order page, where the operator can call.
    `${contactUrl === adminUrl ? "Телефон в заказе" : "Телефон"}: <a href="${contactUrl}">${html(phone ?? customer.phone, 80) || "—"}</a>`,
    `Способ связи: ${contact.specified ? contact.method : "Не указан — позвонить по телефону"}`,
    `Адрес: ${html(customer.address, 400) || "—"}`,
    `Район: ${html(customer.district, 160) || "—"}`,
    `Товары / количество:\n${html(items, 1_000) || "—"}`,
    `Тара 19 л / обмен:\n${html(bottleNotes.join("\n"), 650) || "Не указано"}`,
    ...(userComment ? [`Комментарий клиента:\n${html(userComment, 650)}`] : []),
    `<b>Итого: ${Number.isFinite(total) ? html(total.toLocaleString("ru-RU", { maximumFractionDigits: 2 }), 80) : "—"} руб.</b>`,
    `<a href="${adminUrl}">Полный заказ в админке</a>`,
  ].join("\n\n");
  const contactLabel = contact.method === "Telegram" ? "Написать в Telegram" : "Написать в WhatsApp";
  return {
    text: message,
    parse_mode: "HTML" as const,
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [
      ...(contactUrl !== adminUrl ? [[{ text: contactLabel, url: contactUrl }]] : []),
      [{ text: "Открыть заказ в админке", url: adminUrl }],
    ] },
  };
}

function logAlert(orderId: number, outcome: string, details: { status?: number; apiCode?: number } = {}) {
  // Never log URLs, token, chat id, customer data, response descriptions, or errors.
  console.info("[TelegramOrderAlert]", { orderId, outcome, ...details });
}

export async function sendTelegramOrderAlert(order: TelegramOrderInput, orderId: number): Promise<void> {
  let signal: AbortSignal | undefined;
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
    if (!token || !chatId) { logAlert(orderId, "skipped_missing_config"); return; }
    signal = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, ...buildTelegramOrderMessage(order, orderId) }),
      signal,
      redirect: "error",
    });
    if (!response.ok) { logAlert(orderId, "http_error", { status: response.status }); return; }
    const body: unknown = await response.json();
    const result = body && typeof body === "object" ? body as Record<string, unknown> : {};
    if (result.ok !== true) {
      logAlert(orderId, "api_error", typeof result.error_code === "number" && Number.isSafeInteger(result.error_code) ? { apiCode: result.error_code } : {});
      return;
    }
    logAlert(orderId, "sent");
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
