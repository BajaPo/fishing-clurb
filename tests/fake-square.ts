import { vi } from "vitest";

/** Stands in for Square's API, using the same request and response shapes. */
export function fakeSquare() {
  const orders = new Map<string, { amount: number; paid: boolean; deleted: boolean }>();
  const calls: { method: string; path: string; body?: Record<string, never> }[] = [];
  const state = { down: false };
  const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname, method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (state.down) return json({ errors: [] }, 503);
    if (method === "POST") {
      const id = `order${orders.size + 1}`;
      orders.set(id, { amount: body.quick_pay.price_money.amount, paid: false, deleted: false });
      return json({ payment_link: { id: `link-${id}`, order_id: id, url: `https://square.link/u/${id}` } });
    }
    if (method === "DELETE") { orders.get(path.split("link-")[1]!)!.deleted = true; return json({}); }
    const o = orders.get(path.split("/").pop()!)!;
    // Square says OPEN for paid and unpaid orders alike, so the state must not be trusted.
    return json({ order: { state: "OPEN", total_money: { amount: o.amount }, net_amount_due_money: { amount: o.paid ? 0 : o.amount }, ...(o.paid ? { tenders: [{ card_details: { status: "CAPTURED" } }] } : {}) } });
  }));
  return { orders, calls, state, pay: (id = [...orders.keys()].at(-1)!) => { orders.get(id)!.paid = true; } };
}
