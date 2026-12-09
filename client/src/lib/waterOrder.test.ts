// Run without changing the repository's server-only Vitest configuration:
// node --import tsx --test client/src/lib/waterOrder.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { addCartProduct, changeCartQuantity, containerSummary, NEW_CONTAINER_LINE_ID, prepareWaterOrder, repeatCart, type OrderLine } from "./waterOrder";
const line = (id: string, quantity: number, price: number): OrderLine => ({ id, title: id, quantity, price });

test("promo starts at 3, increments normally and cannot decrement below 3", () => {
  const cart = addCartProduct<OrderLine>([], line("water-30", 1, 30));
  assert.equal(cart[0].quantity, 3);
  assert.equal(changeCartQuantity(cart, "water-30", -1)[0].quantity, 3);
  assert.equal(addCartProduct(cart, line("water-30", 1, 30))[0].quantity, 4);
  assert.equal(changeCartQuantity(cart, "water-30", -99)[0].quantity, 3);
  assert.deepEqual(cart.filter((item) => item.id !== "water-30"), []);
});
test("unrelated items still start at one and decrement to removal", () => {
  const cart = addCartProduct<OrderLine>([], line("pump-1", 1, 110));
  assert.equal(cart[0].quantity, 1);
  assert.deepEqual(changeCartQuantity(cart, "pump-1", -1), []);
});
test("required selection depends on stable IDs, not catalog prices/titles", () => {
  assert.equal(containerSummary([line("water-30", 3, 44)], "").required, true);
  assert.equal(containerSummary([line("water-35", 2, 51)], "").required, true);
  assert.equal(containerSummary([line("pump-1", 1, 35)], "").required, false);
  assert.throws(() => prepareWaterOrder([line("water-35", 1, 99)], "", ""), /Выберите/);
});
test("no exchange adds 200 for every exchange-priced water unit, not once per row", () => {
  const order = prepareWaterOrder([line("water-30", 3, 30), line("water-35", 2, 35), line("pump-1", 1, 110)], "new", "Домофон 12");
  assert.equal(order.total, 1270);
  assert.equal(order.items.find((item) => item.id === NEW_CONTAINER_LINE_ID)?.quantity, 5);
  assert.ok(order.comment.startsWith("Домофон 12\n"));
  assert.match(order.comment, /5 × 200 руб. = 1000 руб./);
});
test("exchange adds no surcharge and preserves entered comment verbatim", () => {
  const order = prepareWaterOrder([line("water-30", 3, 42)], "exchange", "  Домофон\nВечером  ");
  assert.equal(order.total, 126);
  assert.ok(order.comment.startsWith("  Домофон\nВечером  \n"));
  assert.match(order.comment, /Да, есть оборотная тара/);
  assert.equal(order.items.length, 1);
});
test("separate containers offset water units using actual catalog prices", () => {
  for (const id of ["bottle-handle", "bottle-no-handle", "bottle-returnable"]) {
    const order = prepareWaterOrder([line("water-30", 3, 30), line(id, 2, 240)], "new", "");
    assert.equal(order.total, 770);
    assert.equal(order.items.at(-1)?.quantity, 1);
    assert.match(order.comment, /Тара из корзины: 2 шт./);
  }
});
test("excess separate bottles never create a negative surcharge", () => {
  const order = prepareWaterOrder([line("water-35", 1, 35), line("bottle-handle", 3, 230)], "new", "");
  assert.equal(order.total, 725);
  assert.equal(order.items.length, 2);
});
test("first-order bundle includes its own bottle and does not cover another water line", () => {
  assert.equal(prepareWaterOrder([line("water-first", 2, 235)], "", "Привет").total, 470);
  const order = prepareWaterOrder([line("water-first", 2, 235), line("water-35", 2, 35)], "new", "");
  assert.equal(order.total, 940);
  assert.equal(order.items.at(-1)?.quantity, 2);
});
test("retry/re-normalization never duplicates generated charge or comment", () => {
  const first = prepareWaterOrder([line("water-30", 1, 30)], "new", "Позвонить");
  const second = prepareWaterOrder(first.items, "new", first.comment);
  assert.deepEqual(second, first);
  const exchange = prepareWaterOrder(second.items, "exchange", second.comment);
  assert.equal(exchange.total, 90);
  assert.equal(exchange.comment.split("[Тара 19 л]").length, 2);
  assert.ok(exchange.comment.startsWith("Позвонить\n"));
});
test("repeat uses current dynamic catalog, normalizes old promo and drops virtual/unknown lines", () => {
  const catalog = [line("water-30", 1, 47), line("pump-1", 1, 150), { ...line("old", 1, 25), inStock: false }];
  const repeated = repeatCart([{ id: "water-30", quantity: 1 }, { id: NEW_CONTAINER_LINE_ID, quantity: 3 }, { id: "missing", quantity: 9 }, { id: "old", quantity: 1 }, { quantity: 2 }, { id: "pump-1", quantity: 2 }], catalog);
  assert.deepEqual(repeated.map(({ id, price, quantity }) => ({ id, price, quantity })), [{ id: "water-30", price: 47, quantity: 3 }, { id: "pump-1", price: 150, quantity: 2 }]);
  assert.equal(prepareWaterOrder(repeated, "new", "").total, 1041);
});
test("non-water checkout is unchanged", () => {
  const order = prepareWaterOrder([line("pump-1", 2, 110)], "", "Комментарий");
  assert.deepEqual(order, { items: [line("pump-1", 2, 110)], total: 220, comment: "Комментарий" });
});
