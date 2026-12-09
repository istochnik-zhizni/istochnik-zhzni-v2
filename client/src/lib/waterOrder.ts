export type ContainerChoice = "exchange" | "new" | "";
export type OrderLine = { id: string; title: string; quantity: number; price: number };
export const NEW_CONTAINER_PRICE = 200;
export const NEW_CONTAINER_LINE_ID = "order-new-container-19l";
export const PROMO_HINT = "Акция действует от 3 бутылей";
const exchangeWaterIds = new Set(["water-35", "water-30"]);
// These existing catalog products supply containers at their own catalog price.
const containerIds = new Set(["bottle-handle", "bottle-no-handle", "bottle-returnable"]);

export function minimumQuantity(id: string) { return id === "water-30" ? 3 : 1; }
export function normalizeQuantity(id: string, quantity: number) {
  return Math.max(minimumQuantity(id), Number.isFinite(quantity) ? Math.floor(quantity) : minimumQuantity(id));
}
export function addCartProduct<T extends { id: string }>(cart: Array<T & { quantity: number }>, product: T): Array<T & { quantity: number }> {
  const existing = cart.find((item) => item.id === product.id);
  return existing
    ? cart.map((item) => item.id === product.id ? { ...item, quantity: normalizeQuantity(item.id, item.quantity + 1) } : item)
    : [...cart, { ...product, quantity: minimumQuantity(product.id) }];
}
export function changeCartQuantity<T extends { id: string; quantity: number }>(cart: T[], id: string, delta: number): T[] {
  return cart.flatMap((item) => {
    if (item.id !== id) return [item];
    const next = item.quantity + delta;
    if (id !== "water-30" && next <= 0) return [];
    return [{ ...item, quantity: normalizeQuantity(id, next) }];
  });
}

export function containerSummary(items: OrderLine[], choice: ContainerChoice) {
  const waterQuantity = items.reduce((sum, item) => sum + (exchangeWaterIds.has(item.id) ? normalizeQuantity(item.id, item.quantity) : 0), 0);
  const separateQuantity = items.reduce((sum, item) => sum + (containerIds.has(item.id) ? item.quantity : 0), 0);
  const coveredQuantity = Math.min(waterQuantity, separateQuantity);
  const newQuantity = choice === "new" ? Math.max(0, waterQuantity - coveredQuantity) : 0;
  return { required: waterQuantity > 0, waterQuantity, coveredQuantity, newQuantity, surcharge: newQuantity * NEW_CONTAINER_PRICE };
}

/** Reconstruct only real, available catalog lines; never turn unknown items into water. */
export function repeatCart<T extends { id: string; inStock?: boolean }>(items: Array<{ id?: string; quantity?: number }>, catalog: T[]): Array<T & { quantity: number }> {
  const quantities = new Map<string, number>();
  for (const item of items) {
    if (!item.id || item.id === NEW_CONTAINER_LINE_ID) continue;
    const product = catalog.find((entry) => entry.id === item.id);
    if (!product || product.inStock === false) continue;
    quantities.set(item.id, (quantities.get(item.id) ?? 0) + (item.quantity ?? 1));
  }
  return Array.from(quantities, ([id, quantity]) => ({ ...catalog.find((entry) => entry.id === id)!, quantity: normalizeQuantity(id, quantity) }));
}

export function prepareWaterOrder(items: OrderLine[], choice: ContainerChoice, comment: string) {
  // Never carry a previous calculated surcharge forward into a retry/repeat.
  const lines = items.filter((item) => item.id !== NEW_CONTAINER_LINE_ID).map((item) => ({ ...item, quantity: normalizeQuantity(item.id, item.quantity) }));
  const summary = containerSummary(lines, choice);
  if (summary.required && !choice) throw new Error("Выберите, есть ли пустая бутыль 19 л на обмен.");
  if (summary.newQuantity) lines.push({ id: NEW_CONTAINER_LINE_ID, title: "Новая бутыль 19 л (тара для воды, без повторной оплаты тары из корзины)", quantity: summary.newQuantity, price: NEW_CONTAINER_PRICE });
  const enteredComment = comment.replace(/\n?\[Тара 19 л\][\s\S]*?\[\/Тара 19 л\]/g, "");
  const details = summary.required ? `[Тара 19 л]\n${choice === "exchange" ? "Да, есть оборотная тара на обмен" : "Нет, нужна новая бутыль (+200 руб. за тару)"}. Вода по цене обмена: ${summary.waterQuantity} шт.${choice === "new" ? ` Тара из корзины: ${summary.coveredQuantity} шт. (оплачивается по цене каталога, без повторной доплаты). Дополнительная новая тара: ${summary.newQuantity} × ${NEW_CONTAINER_PRICE} руб. = ${summary.surcharge} руб.` : ""}\n[/Тара 19 л]` : "";
  return { items: lines, total: lines.reduce((sum, item) => sum + item.price * item.quantity, 0), comment: details ? `${enteredComment}${enteredComment ? "\n" : ""}${details}` : enteredComment };
}
