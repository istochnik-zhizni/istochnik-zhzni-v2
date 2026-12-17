import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { waitUntil } from "@vercel/functions";
import { saveOrder } from "./_core/adminData";

vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));
vi.mock("./_core/adminData", async importOriginal => ({ ...await importOriginal<typeof import("./_core/adminData")>(), saveOrder: vi.fn() }));
let handle: (req: unknown, res: unknown) => Promise<unknown>;
const order = { type: "order", customer: { name: "Тест", phone: "077712345", address: "Тестовый адрес" }, items: [{ title: "Вода", quantity: 3 }], total: 90 };
const saved = { id: 42, created: true, trackingToken: "test-tracking-token", status: "Новый" as const };
let request: ReturnType<typeof vi.fn>;
beforeAll(async () => {
  vi.stubEnv("VERCEL", "1"); // Do not start a listener or static middleware.
  const { appPromise } = await import("./_core/index");
  const app = await appPromise;
  const layer = app._router.stack.find((entry: any) => entry.route?.path === "/api/orders" && entry.route.methods.post);
  handle = layer.route.stack[0].handle;
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.mocked(waitUntil).mockReset();
  vi.mocked(saveOrder).mockReset().mockResolvedValue(saved);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "test-only-token");
  vi.stubEnv("TELEGRAM_CHAT_ID", "test-only-chat");
  request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal("fetch", request);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function response() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), headersSent: false };
}

describe("checkout Telegram hook", () => {
  it("registers only after persistence, before the original response, without awaiting delivery", async () => {
    let resolve!: (value: Response) => void;
    request.mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    const res = response();
    await handle({ body: order }, res);
    expect(saveOrder).toHaveBeenCalledWith(order);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ accepted: true, orderId: 42, trackingToken: saved.trackingToken, status: "Новый" });
    expect(vi.mocked(saveOrder).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(waitUntil).mock.invocationCallOrder[0]);
    expect(vi.mocked(waitUntil).mock.invocationCallOrder[0]).toBeLessThan(res.json.mock.invocationCallOrder[0]);
    resolve(new Response(JSON.stringify({ ok: true })));
    await vi.mocked(waitUntil).mock.calls[0][0];
  });
  it("preserves default checkout type", async () => {
    const res = response();
    const { type: _type, ...defaultOrder } = order;
    await handle({ body: defaultOrder }, res);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await vi.mocked(waitUntil).mock.calls[0][0];
  });
  it("returns the existing tracking response for a duplicate with no second alert", async () => {
    vi.mocked(saveOrder).mockResolvedValue({ ...saved, created: false });
    const res = response();
    await handle({ body: order }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ accepted: true, orderId: 42, trackingToken: saved.trackingToken, status: "Новый" });
    expect(waitUntil).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it.each(["professional", "cooler", "product", "partner-business", "government-institution"])("does not alert for %s", async type => {
    const res = response();
    await handle({ body: { ...order, type } }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it("preserves validation failures and save failures without alerts", async () => {
    const invalid = response();
    await handle({ body: { ...order, items: [] } }, invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    expect(saveOrder).not.toHaveBeenCalled();
    vi.mocked(saveOrder).mockRejectedValue(new Error("test database failure"));
    const failed = response();
    await handle({ body: order }, failed);
    expect(failed.status).toHaveBeenCalledWith(503);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it("still acknowledges persisted order when Telegram or registration fails", async () => {
    request.mockRejectedValue(new Error("private token URL"));
    vi.mocked(waitUntil).mockImplementation(() => { throw new Error("registration failure"); });
    const res = response();
    await handle({ body: order }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ accepted: true, orderId: 42, trackingToken: saved.trackingToken, status: "Новый" });
    await vi.mocked(waitUntil).mock.calls[0][0];
  });
});
