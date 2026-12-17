import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitUntil } from "@vercel/functions";
import { buildTelegramOrderMessage, normalizeOrderPhone, scheduleTelegramOrderAlert, sendTelegramOrderAlert } from "./_core/telegramOrderAlert";

vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));
const order = {
  customer: { name: "Анна", phone: "0777 12-345", address: "ул. Ленина, 1", district: "Рыбница", comment: "После 18:00\n[Тара 19 л]\nДа, есть оборотная тара на обмен. Вода по цене обмена: 3 шт.\n[/Тара 19 л]" },
  items: [{ title: "Вода 19 л", quantity: 3 }], total: 90,
};
let request: ReturnType<typeof vi.fn>;
let logs: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.mocked(waitUntil).mockReset();
  request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal("fetch", request);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "unit-test-token-never-deployed");
  vi.stubEnv("TELEGRAM_CHAT_ID", "unit-test-chat-never-deployed");
  vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", "");
  logs = vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Telegram order formatting", () => {
  it("formats a stock basket without inventing a messenger or exchange choice", () => {
    const payload = buildTelegramOrderMessage(order, 42);
    expect(payload.text.split("\n")[0]).toBe("🆕 НОВЫЙ ЗАКАЗ #42 | #Звонок");
    expect(payload.text).toContain("Не указан — позвонить по телефону");
    expect(payload.text).toContain("Телефон: +37377712345");
    expect(payload).not.toHaveProperty("parse_mode");
    expect(payload).not.toHaveProperty("entities");
    expect(payload.text).not.toMatch(/<\/?(?:b|a|i|code|pre)(?:\s|>)/);
    expect(payload.text).toContain("Анна");
    expect(payload.text).toContain("Район: Рыбница");
    expect(payload.text).toContain("Вода 19 л × 3");
    expect(payload.text).toContain("Да, есть оборотная тара на обмен");
    expect(payload.text).toContain("Комментарий клиента:\nПосле 18:00");
    expect(payload.text).not.toContain("[Тара 19 л]");
    expect(payload.text).toContain("Итого: 90 руб.");
    expect(payload.link_preview_options).toEqual({ is_disabled: true });
    expect(payload.reply_markup.inline_keyboard.flat().every(button => button.url === "https://istochnikzhizni.com/admin?order=42")).toBe(true);
    expect(payload.reply_markup.inline_keyboard.flat()).toHaveLength(1);
  });
  it.each([
    ["0777 12-345", "+37377712345"], ["77712345", "+37377712345"], ["+373 (777) 12-345", "+37377712345"],
    ["00373 77712345", "+37377712345"], ["+44 7911 123456", "+447911123456"], ["abc77712345", null], ["123", null],
  ])("normalizes %s safely", (phone, expected) => { expect(normalizeOrderPhone(phone)).toBe(expected); });
  it.each([
    ["Viber", "#Viber", "https://istochnikzhizni.com/admin?order=42"],
    ["telegram", "#Telegram", "https://t.me/+37377712345"],
    ["WhatsApp", "#WhatsApp", "https://wa.me/37377712345"],
    ["Звонок", "#Звонок", "https://istochnikzhizni.com/admin?order=42"],
  ])("uses the allowlisted explicit %s method", (contactMethod, tag, url) => {
    const payload = buildTelegramOrderMessage({ ...order, customer: { ...order.customer, contactMethod } }, 42);
    expect(payload.text).toContain(tag);
    expect(payload.text).not.toContain("Не указан");
    expect(payload.reply_markup.inline_keyboard[0][0].url).toBe(url);
    const buttons = payload.reply_markup.inline_keyboard.flat();
    expect(buttons).toContainEqual({ text: "Открыть заказ в админке", url: "https://istochnikzhizni.com/admin?order=42" });
    for (const button of buttons) {
      expect(new URL(button.url).protocol).toBe("https:");
      expect([url, "https://istochnikzhizni.com/admin?order=42"]).toContain(button.url);
    }
  });
  it("honors messenger and standalone labels, but not casual mentions or arbitrary values", () => {
    expect(buildTelegramOrderMessage({ ...order, customer: { ...order.customer, messenger: "Viber" } }, 42).text).toContain("#Viber");
    expect(buildTelegramOrderMessage({ ...order, customer: { ...order.customer, comment: "Примечание\nСпособ связи: Viber\nПосле 18" } }, 42).text).toContain("#Viber");
    for (const comment of ["Можно спросить про Viber?", "Текст Способ связи: Viber", "Способ связи: Viber или Telegram"]) {
      expect(buildTelegramOrderMessage({ ...order, customer: { ...order.customer, comment, contactMethod: "https://evil.example" } }, 42).text).toContain("Не указан — позвонить по телефону");
    }
    expect(buildTelegramOrderMessage({ ...order, customer: { ...order.customer, contactMethod: "WhatsApp", comment: "Способ связи: Viber" } }, 42).text).toContain("#WhatsApp");
  });
  it("preserves the new-bottle note separately and marks a missing note as unknown", () => {
    const note = "Нет, нужна новая бутыль (+200 руб. за тару). Тара из корзины: 1 шт. Дополнительная новая тара: 2 × 200 руб. = 400 руб.";
    const payload = buildTelegramOrderMessage({ ...order, customer: { ...order.customer, comment: `До обеда\n[Тара 19 л]\n${note}\n[/Тара 19 л]` } }, 42);
    expect(payload.text).toContain(note);
    expect(payload.text).toContain("Комментарий клиента:\nДо обеда");
    expect(payload.text.split("Комментарий клиента:")[1]).not.toContain(note);
    expect(buildTelegramOrderMessage({ ...order, customer: { ...order.customer, comment: "" } }, 42).text).toContain("Тара 19 л / обмен:\nНе указано");
  });
  it("omits empty comments, including comments containing only the bottle block", () => {
    for (const comment of ["", "   ", "[Тара 19 л]\nЕсть тара на обмен\n[/Тара 19 л]"]) {
      const payload = buildTelegramOrderMessage({ ...order, customer: { ...order.customer, comment } }, 42);
      expect(payload.text).not.toContain("Комментарий клиента:");
    }
    const telegram = buildTelegramOrderMessage({ ...order, customer: { ...order.customer, messenger: "Telegram" } }, 42);
    expect(telegram.reply_markup.inline_keyboard.flat()).toHaveLength(2);
    expect(new Set(telegram.reply_markup.inline_keyboard.flat().map(button => button.url)).size).toBe(2);
  });
  it("preserves literal form punctuation, hashtags and HTML characters without generating HTML", () => {
    const punctuation = '<b>Имя & "кавычки"</b> < > \' * _ ~ ` [текст](https://example.test) #тег | \\';
    const payload = buildTelegramOrderMessage({
      customer: { name: punctuation, phone: "0777 12-345", address: punctuation, district: punctuation, comment: `${punctuation}\n[Тара 19 л]\n${punctuation}\n[/Тара 19 л]` },
      items: [{ title: punctuation, quantity: 2 }], total: 90,
    }, 42);
    expect(payload.text.split("\n")[0]).toBe("🆕 НОВЫЙ ЗАКАЗ #42 | #Звонок");
    for (const label of ["Имя: ", "Адрес: ", "Район: ", "Комментарий клиента:\n", "Тара 19 л / обмен:\n", "Товары / количество:\n"]) {
      expect(payload.text).toContain(`${label}${punctuation}`);
    }
    expect(payload.text).not.toContain("&lt;");
    expect(payload.text).not.toContain("&amp;");
    expect(payload.text).not.toContain('<a href=');
    expect(payload.text).not.toContain("<b>🆕");
    expect(payload).not.toHaveProperty("parse_mode");
    expect(payload).not.toHaveProperty("entities");
  });
  it("bounds plain text to 4096 UTF-16 units and retains total and admin link", () => {
    const long = '<script a="x">&😀'.repeat(2_000);
    const payload = buildTelegramOrderMessage({ customer: { name: long, phone: long, address: long, district: long, comment: `${long}\n[Тара 19 л]${long}[/Тара 19 л]` }, items: Array.from({ length: 1_000 }, () => ({ title: long, quantity: 2 })), total: 1999.5 }, 42);
    expect(payload.text.length).toBeLessThanOrEqual(4096);
    expect(payload.text).toContain('<script a="x">&😀');
    expect(payload.text).not.toContain("&lt;script");
    expect(payload.text).toContain("Итого:");
    expect(payload.text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    for (const button of payload.reply_markup.inline_keyboard.flat()) expect(button.url).toBe("https://istochnikzhizni.com/admin?order=42");
  });
  it.each([0, 1])("does not split emoji at either UTF-16 truncation boundary (offset %s)", offset => {
    const long = "x".repeat(offset) + "😀".repeat(3_000);
    const payload = buildTelegramOrderMessage({
      customer: { name: long, phone: long, address: long, district: long, comment: `${long}\n[Тара 19 л]\n${long}\n[/Тара 19 л]` },
      items: [{ title: long, quantity: 1 }], total: 90,
    }, 42);
    expect(payload.text.length).toBeLessThanOrEqual(4096);
    expect(payload.text).toContain("😀");
    expect(payload.text).not.toContain("�");
    expect(payload.text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });
  it("does not mutate basket input", () => {
    const before = JSON.stringify(order);
    buildTelegramOrderMessage(order, 42);
    expect(JSON.stringify(order)).toBe(before);
  });
});

describe("safe background delivery", () => {
  it("POSTs plain JSON without parse_mode or entities, with a timeout and disabled previews", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0];
    expect(url).toBe("https://api.telegram.org/botunit-test-token-never-deployed/sendMessage");
    expect(options).toMatchObject({ method: "POST", redirect: "error" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(5000);
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ chat_id: "unit-test-chat-never-deployed", link_preview_options: { is_disabled: true } });
    expect(body).not.toHaveProperty("parse_mode");
    expect(body).not.toHaveProperty("entities");
    expect(body.text.split("\n")[0]).toBe("🆕 НОВЫЙ ЗАКАЗ #42 | #Звонок");
    expect(body.text).toContain("Телефон: +37377712345");
    expect(body.reply_markup.inline_keyboard.flat()).toEqual([{ text: "Открыть заказ в админке", url: "https://istochnikzhizni.com/admin?order=42" }]);
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "sent" });
  });
  it("trims the token and configured chat id before the primary send", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", " \tunit-test-token-never-deployed\n");
    vi.stubEnv("TELEGRAM_CHAT_ID", " \t-1001234567890\n");
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe("https://api.telegram.org/botunit-test-token-never-deployed/sendMessage");
    expect(JSON.parse(request.mock.calls[0][1].body).chat_id).toBe("-1001234567890");
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "sent" });
  });
  it.each(["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"])("skips missing %s without network", async key => {
    vi.stubEnv(key, "");
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "skipped_missing_config" });
  });
  it.each([
    [400, "http_error", { status: 400 }],
    [200, "api_error", {}],
  ] as const)("logs the full original API description for HTTP %s without logging payload or response", async (status, outcome, httpDetails) => {
    const description = "Bad Request: can't parse entities: Can't find end of the entity starting at byte offset 117. " + "Diagnostic detail & < > # _ * ".repeat(100) + "END OF ORIGINAL DESCRIPTION";
    request.mockResolvedValue(new Response(JSON.stringify({ ok: false, error_code: 400, description, raw_response_marker: "DO NOT LOG THIS RESPONSE" }), { status }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(logs.mock.calls).toEqual([["[TelegramOrderAlert]", { orderId: 42, outcome, ...httpDetails, apiCode: 400, description }]]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([400, 200])("redacts reflected token, URI-encoded token and chat id in API descriptions (HTTP %s)", async status => {
    const token = "123456:unit/test+token?never=deployed";
    const chatId = "-1001234567890";
    vi.stubEnv("TELEGRAM_BOT_TOKEN", token);
    vi.stubEnv("TELEGRAM_CHAT_ID", chatId);
    const description = `Bad Request: token ${token}; encoded ${encodeURIComponent(token)}; chat ${chatId}; again ${token} / ${chatId}; preserve < > & # * _ and final detail`;
    request.mockResolvedValue(new Response(JSON.stringify({ ok: false, error_code: 400, description }), { status }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(logs.mock.calls).toEqual([["[TelegramOrderAlert]", {
      orderId: 42, outcome: status === 400 ? "http_error" : "api_error",
      ...(status === 400 ? { status: 400 } : {}), apiCode: 400,
      description: "Bad Request: token [скрыто]; encoded [скрыто]; chat [скрыто]; again [скрыто] / [скрыто]; preserve < > & # * _ and final detail",
    }]]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each(["http", "network", "invalid_json"])("isolates raw %s failures and logs no secrets/PII", async failure => {
    const secret = "https://api.telegram.org/botunit-test-token-never-deployed/sendMessage Анна 0777 12-345 unit-test-chat-never-deployed";
    if (failure === "http") request.mockResolvedValue(new Response(secret, { status: 400 }));
    if (failure === "network") request.mockRejectedValue(new Error(secret));
    if (failure === "invalid_json") request.mockResolvedValue(new Response(secret));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(logs.mock.calls).toEqual([["[TelegramOrderAlert]", failure === "http"
      ? { orderId: 42, outcome: "http_error", status: 400 }
      : { orderId: 42, outcome: "request_failed" }]]);
    const output = JSON.stringify(logs.mock.calls);
    for (const privateValue of ["unit-test-token", "unit-test-chat", "Анна", "0777", "https://"]) expect(output).not.toContain(privateValue);
    expect(request).toHaveBeenCalledTimes(1); // No retry / duplicate delivery attempt.
  });
  it("aborts and handles timeout without rejecting", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    request.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("token-bearing URL must stay private")));
    }));
    const pending = sendTelegramOrderAlert(order, 42);
    controller.abort();
    await expect(pending).resolves.toBeUndefined();
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "timeout" });
  });
  it("registers during the current call without awaiting Telegram", async () => {
    let resolve!: (value: Response) => void;
    request.mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    expect(scheduleTelegramOrderAlert(order, { id: 42, created: true }, "order")).toBeUndefined();
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(vi.mocked(waitUntil).mock.calls[0][0]).toBeInstanceOf(Promise);
    resolve(new Response(JSON.stringify({ ok: true })));
    await vi.mocked(waitUntil).mock.calls[0][0];
  });
  it("does not register or send duplicate checkouts or any inquiry", () => {
    scheduleTelegramOrderAlert(order, { id: 42, created: false }, "order");
    for (const type of ["professional", "cooler", "product", "partner-business", "government-institution"]) scheduleTelegramOrderAlert(order, { id: 42, created: true }, type);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it("isolates synchronous waitUntil failures", async () => {
    vi.mocked(waitUntil).mockImplementation(() => { throw new Error("private runtime error"); });
    expect(() => scheduleTelegramOrderAlert(order, { id: 42, created: true }, "order")).not.toThrow();
    await vi.mocked(waitUntil).mock.calls[0][0];
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "registration_failed" });
  });
});

// All Telegram traffic is intercepted by the fetch mock above; these fixtures are not credentials.
const linkSecret = "A".repeat(41) + "_-";
const fallbackChatId = 123456789;
const apiResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const linkedUpdate = (id = fallbackChatId, message: Record<string, unknown> = {}) => ({
  update_id: id,
  message: {
    text: `/start ${linkSecret}`,
    chat: { id, type: "private" },
    from: { id, is_bot: false },
    ...message,
  },
});
const chatNotFound = () => apiResponse({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, 400);
const expectOutcome = (outcome: string) => expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", expect.objectContaining({ orderId: 42, outcome }));

function expectUpdatesRequest(index: number) {
  const [url, options] = request.mock.calls[index];
  expect(url).toBe("https://api.telegram.org/botunit-test-token-never-deployed/getUpdates");
  expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { "Content-Type": "application/json" } });
  // No offset (which could consume updates for another worker) or allowed_updates.
  expect(JSON.parse(options.body)).toEqual({ limit: 100, timeout: 0 });
  expect(options.signal).toBeInstanceOf(AbortSignal);
}

function expectFallbackSend(index: number, id = fallbackChatId) {
  const [url, options] = request.mock.calls[index];
  expect(url).toBe("https://api.telegram.org/botunit-test-token-never-deployed/sendMessage");
  expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { "Content-Type": "application/json" } });
  expect(JSON.parse(options.body)).toEqual({ chat_id: String(id), ...buildTelegramOrderMessage(order, 42) });
  expect(options.signal).toBe(request.mock.calls[index - 1][1].signal);
  expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", { orderId: 42, outcome: "sent_via_fallback", resolvedChatId: id });
}

describe("secret-authenticated Telegram fallback", () => {
  beforeEach(() => { vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", linkSecret); });

  it.each(["", " \t\n"])("resolves an absent chat id (%j) with a trimmed token and secret", async chatId => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", " \tunit-test-token-never-deployed\n");
    vi.stubEnv("TELEGRAM_CHAT_ID", chatId);
    vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", ` \t${linkSecret}\n`);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate()] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(2);
    expectUpdatesRequest(0);
    expectFallbackSend(1);
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(5000);
  });

  it("tries the configured id first and resolves the authorized chat despite later unrelated starts and groups", async () => {
    request.mockResolvedValueOnce(chatNotFound())
      .mockResolvedValueOnce(apiResponse({ ok: true, result: [
        linkedUpdate(),
        linkedUpdate(222, { text: "/start" }),
        linkedUpdate(333, { text: "/start wrong-secret" }),
        linkedUpdate(444, { chat: { id: 444, type: "group" } }),
        linkedUpdate(555, { chat: { id: 555, type: "supergroup" } }),
      ] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(3);
    expect(JSON.parse(request.mock.calls[0][1].body).chat_id).toBe("unit-test-chat-never-deployed");
    expectUpdatesRequest(1);
    expect(request.mock.calls[1][1].signal).toBe(request.mock.calls[0][1].signal);
    expectFallbackSend(2);
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", {
      orderId: 42, outcome: "http_error", status: 400, apiCode: 400, description: "Bad Request: chat not found",
    });
  });

  it("does not look up a fallback after a successful primary send even when a secret is configured", async () => {
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("sent");
  });

  it.each([
    [400, { ok: false, error_code: 400, description: "Bad Request: message is too long" }],
    [400, { ok: false, error_code: 400, description: "Bad Request: can't parse entities" }],
    [400, { ok: false, error_code: 400 }],
    [403, { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }],
    [500, { ok: false, error_code: 500, description: "Internal Server Error" }],
    [200, { ok: false, error_code: 400, description: "Bad Request: message is too long" }],
  ])("does not retry unrelated or uncertain primary API errors (HTTP %s, %j)", async (status, body) => {
    request.mockResolvedValueOnce(apiResponse(body, status));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome(status === 200 ? "api_error" : "http_error");
  });

  it.each(["non-json 400", "network", "invalid JSON"])("does not perform fallback after an uncertain %s failure", async failure => {
    if (failure === "network") request.mockRejectedValueOnce(new Error("private token-bearing error"));
    else request.mockResolvedValueOnce(new Response("not JSON", { status: failure === "non-json 400" ? 400 : 200 }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not start fallback after the primary timeout", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    request.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("private timeout")));
    }));
    const pending = sendTelegramOrderAlert(order, 42);
    controller.abort();
    await expect(pending).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("timeout");
  });

  it.each(["", " \t\n", "A".repeat(42), "A".repeat(65), "A".repeat(42) + "+", "A".repeat(42) + "/", "A".repeat(42) + "=", "A".repeat(21) + " " + "A".repeat(21)])("does not call getUpdates without a valid secret (%j)", async secret => {
    vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", secret);
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    await sendTelegramOrderAlert(order, 42);
    expect(request).not.toHaveBeenCalled();
    expectOutcome("skipped_missing_config");
  });

  it.each(["", "A".repeat(42), "A".repeat(65), "A".repeat(42) + "+"])("keeps the primary JSON error and skips unconfigured fallback (%j)", async secret => {
    vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", secret);
    request.mockResolvedValueOnce(chatNotFound());
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expect(logs.mock.calls).toEqual([
      ["[TelegramOrderAlert]", { orderId: 42, outcome: "http_error", status: 400, apiCode: 400, description: "Bad Request: chat not found" }],
      ["[TelegramOrderAlert]", { orderId: 42, outcome: "fallback_not_configured" }],
    ]);
  });

  it("still skips all requests when the token is absent, even with an authorized fallback secret", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", " \n");
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    await sendTelegramOrderAlert(order, 42);
    expect(request).not.toHaveBeenCalled();
    expectOutcome("skipped_missing_config");
  });

  it.each([43, 64])("accepts the valid secret length boundary %s", async length => {
    const secret = "aB9_-".repeat(13).slice(0, length);
    vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", secret);
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate(fallbackChatId, { text: `/start ${secret}` })] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(2);
    expectFallbackSend(1);
  });

  it.each([
    ["ordinary start", { text: "/start" }],
    ["wrong secret", { text: `/start ${"B".repeat(43)}` }],
    ["leading whitespace", { text: ` /start ${linkSecret}` }],
    ["trailing whitespace", { text: `/start ${linkSecret} ` }],
    ["newline", { text: `/start ${linkSecret}\n` }],
    ["extra argument", { text: `/start ${linkSecret} extra` }],
    ["bot-qualified command", { text: `/start@unit_test_bot ${linkSecret}` }],
    ["double separator", { text: `/start  ${linkSecret}` }],
    ["caption only", { text: undefined, caption: `/start ${linkSecret}` }],
    ["group", { chat: { id: fallbackChatId, type: "group" } }],
    ["supergroup", { chat: { id: fallbackChatId, type: "supergroup" } }],
    ["channel", { chat: { id: fallbackChatId, type: "channel" } }],
    ["missing type", { chat: { id: fallbackChatId } }],
    ["sender mismatch", { from: { id: fallbackChatId + 1, is_bot: false } }],
    ["string sender id", { from: { id: String(fallbackChatId), is_bot: false } }],
    ["bot sender", { from: { id: fallbackChatId, is_bot: true } }],
    ["missing bot flag", { from: { id: fallbackChatId } }],
    ["non-boolean bot flag", { from: { id: fallbackChatId, is_bot: 0 } }],
    ["missing sender", { from: undefined }],
    ["missing chat", { chat: undefined }],
  ])("ignores %s even when it is the only update", async (_label, message) => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate(fallbackChatId, message)] }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expectUpdatesRequest(0);
    expectOutcome("fallback_chat_not_found");
  });

  it.each([0, -123, 1.5, Number.MAX_SAFE_INTEGER + 1, "123456789", null])("rejects a non-positive or non-safe-integer chat id %j", async id => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate(fallbackChatId, {
      chat: { id, type: "private" }, from: { id, is_bot: false },
    })] }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("fallback_chat_not_found");
  });

  it("ignores edited messages, channel posts and malformed update entries", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    const message = linkedUpdate().message;
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [null, {}, { message: null }, { edited_message: message }, { channel_post: message }] }));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("fallback_chat_not_found");
  });

  it("reports no match for an empty updates result", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [] }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("fallback_chat_not_found");
  });

  it("rejects two distinct authorized private chats instead of picking the newest", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate(), linkedUpdate(fallbackChatId + 1), linkedUpdate()] }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("fallback_chat_ambiguous");
  });

  it("deduplicates multiple authorized starts from the same chat and sends only once", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate(), linkedUpdate()] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(2);
    expectFallbackSend(1);
  });

  it("never resends to the configured id already rejected as chat not found", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", ` \t${fallbackChatId}\n`);
    request.mockResolvedValueOnce(chatNotFound())
      .mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate()] }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(2);
    expectUpdatesRequest(1);
    expect(logs.mock.calls.some(([, details]) => details.outcome === "sent_via_fallback")).toBe(false);
  });

  it.each(["missing id", "rejected id"])("does not follow up or retry a getUpdates 409 (%s)", async mode => {
    if (mode === "missing id") vi.stubEnv("TELEGRAM_CHAT_ID", "");
    else request.mockResolvedValueOnce(chatNotFound());
    request.mockResolvedValueOnce(apiResponse({ ok: false, error_code: 409, description: "Conflict: terminated by other getUpdates request" }, 409));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(mode === "missing id" ? 1 : 2);
    expectUpdatesRequest(mode === "missing id" ? 0 : 1);
    expect(logs.mock.calls.some(([, details]) => details.outcome === "sent_via_fallback")).toBe(false);
  });

  it.each(["HTTP", "API", "network", "invalid JSON"])("does not retry a failed fallback send (%s)", async failure => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate()] }));
    if (failure === "network") request.mockRejectedValueOnce(new Error("private fallback failure"));
    else if (failure === "invalid JSON") request.mockResolvedValueOnce(new Response("invalid"));
    else request.mockResolvedValueOnce(apiResponse({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, failure === "HTTP" ? 400 : 200));
    await expect(sendTelegramOrderAlert(order, 42)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(2);
    expect(logs.mock.calls.some(([, details]) => details.outcome === "sent_via_fallback")).toBe(false);
  });

  it("does not disclose the linking secret, token or customer data in successful fallback logs or order text", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    request.mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate()] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(2);
    const output = JSON.stringify(logs.mock.calls);
    for (const value of [linkSecret, "unit-test-token", "Анна", "0777", "/start"]) expect(output).not.toContain(value);
    expect(JSON.parse(request.mock.calls[1][1].body).text).not.toContain(linkSecret);
  });
});

describe("fallback API confirmation and secret redaction", () => {
  beforeEach(() => { vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", linkSecret); });

  it("allows fallback for a JSON API 400 chat-not-found error even with HTTP 200", async () => {
    request.mockResolvedValueOnce(apiResponse({ ok: false, error_code: 400, description: "Bad Request: chat not found" }))
      .mockResolvedValueOnce(apiResponse({ ok: true, result: [linkedUpdate()] }))
      .mockResolvedValueOnce(apiResponse({ ok: true }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(3);
    expectUpdatesRequest(1);
    expectFallbackSend(2);
    expect(logs).toHaveBeenCalledWith("[TelegramOrderAlert]", {
      orderId: 42, outcome: "api_error", apiCode: 400, description: "Bad Request: chat not found",
    });
  });

  it("does not accept chat-not-found text without either HTTP 400 or a JSON API 400", async () => {
    request.mockResolvedValueOnce(apiResponse({ ok: false, description: "Bad Request: chat not found" }));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expectOutcome("api_error");
  });

  it("redacts the trimmed linking secret from an API error while preserving the existing JSON error format", async () => {
    vi.stubEnv("TELEGRAM_CHAT_LINK_SECRET", ` \t${linkSecret}\n`);
    request.mockResolvedValueOnce(apiResponse({ ok: false, error_code: 400,
      description: `Bad Request: diagnostic secret ${linkSecret}; repeated ${linkSecret}; preserve final detail`,
    }, 400));
    await sendTelegramOrderAlert(order, 42);
    expect(request).toHaveBeenCalledTimes(1);
    expect(logs.mock.calls).toEqual([["[TelegramOrderAlert]", {
      orderId: 42, outcome: "http_error", status: 400, apiCode: 400,
      description: "Bad Request: diagnostic secret [скрыто]; repeated [скрыто]; preserve final detail",
    }]]);
  });
});
