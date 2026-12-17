import { strict as assert } from "node:assert";
import { test } from "vitest";
import { adminOrderNotification, adminOrderPhoneHref, createAdminOrderTracker, parseAdminOrderId } from "../client/src/lib/adminOrderAlerts";

const order = (id: number) => ({ id, total: 90 });

test("first successful snapshot is silent, even with historical new orders", () => {
  const tracker = createAdminOrderTracker();
  assert.deepEqual(tracker.collect([order(20), order(19)]), []);
  assert.deepEqual(tracker.collect([order(20), order(21), order(22)]).map(item => item.id), [22, 21]);
  assert.deepEqual(tracker.collect([order(22), order(21)]), []);
});

test("shifting lists, status updates, empty lists and older reappearing IDs do not repeat alerts", () => {
  const tracker = createAdminOrderTracker();
  tracker.collect([order(90), order(100)]);
  assert.deepEqual(tracker.collect([order(101)]).map(item => item.id), [101]);
  assert.deepEqual(tracker.collect([]), []);
  assert.deepEqual(tracker.collect([order(90), order(100), order(101)]), []);
  assert.deepEqual(tracker.collect([{ ...order(101), status: "Новый" }]), []);
  assert.deepEqual(tracker.collect([order(102), order(102)]).map(item => item.id), [102]);
});

test("empty initial baseline detects the first order and reset makes reauthentication silent", () => {
  const tracker = createAdminOrderTracker();
  assert.deepEqual(tracker.collect([]), []);
  assert.deepEqual(tracker.collect([order(1)]), [order(1)]);
  tracker.reset();
  assert.deepEqual(tracker.collect([order(1), order(2)]), []);
  assert.deepEqual(tracker.collect([order(3)]), [order(3)]);
});

test("deep link accepts positive safe integer IDs only", () => {
  assert.equal(parseAdminOrderId("12"), 12);
  for (const value of [null, "", "0", "-1", "1.2", "2e3", " 2", "01", "1x", "9007199254740992"]) assert.equal(parseAdminOrderId(value), null);
});

test("OS notification includes only number and total, never customer details", () => {
  const customerOrder = { id: 123, total: 95, customerName: "PRIVATE NAME", phone: "PRIVATE PHONE", address: "PRIVATE ADDRESS", items: [{ title: "PRIVATE ITEM" }], comment: "PRIVATE COMMENT" };
  const notification = adminOrderNotification(customerOrder);
  const serialized = JSON.stringify(notification);
  assert.ok(!serialized.includes("PRIVATE"));
  assert.match(notification.options.body, /123/);
  assert.match(notification.options.body, /95/);
});

test("parallel inserts becoming visible out of ID order are each detected once", () => {
  const tracker = createAdminOrderTracker();
  tracker.collect([order(100)]);
  assert.deepEqual(tracker.collect([order(102), order(100)]).map(item => item.id), [102]);
  assert.deepEqual(tracker.collect([order(102), order(101), order(100)]).map(item => item.id), [101]);
  assert.deepEqual(tracker.collect([order(102), order(101)]), []);
});

test("admin phone action allows normal numbers but not arbitrary URLs or text", () => {
  assert.equal(adminOrderPhoneHref("+373 (777) 07-094"), "tel:+37377707094");
  assert.equal(adminOrderPhoneHref("0 777 07 094"), "tel:077707094");
  for (const phone of [undefined, "", "123", "+1javascript:alert(1)", "call me", "77707094 ext 2", "+373+77707094"]) assert.equal(adminOrderPhoneHref(phone), null);
});
