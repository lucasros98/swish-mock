import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaymentStore } from "../src/store";

const ID = "11A86BE70EA346E4B1C39C874173F088";

function makeArgs(overrides: Partial<Parameters<PaymentStore["create"]>[0]> = {}) {
  return {
    id: ID,
    payeeAlias: "1231181189",
    amount: "100",
    currency: "SEK",
    message: "",
    scenario: "paid" as const,
    ...overrides,
  };
}

describe("PaymentStore TTL eviction", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("evicts payments older than the TTL when a new one is created", () => {
    const store = new PaymentStore({ orderTtlMs: 60_000 });
    store.create(makeArgs());
    vi.advanceTimersByTime(61_000);
    store.create(makeArgs({ id: "22BB86BE70EA346E4B1C39C874173F0A" }));
    expect(store.get(ID)).toBeUndefined();
  });

  it("retains payments younger than the TTL", () => {
    const store = new PaymentStore({ orderTtlMs: 60_000 });
    store.create(makeArgs());
    vi.advanceTimersByTime(30_000);
    store.create(makeArgs({ id: "22BB86BE70EA346E4B1C39C874173F0A" }));
    expect(store.get(ID)).toBeDefined();
  });
});

describe("PaymentStore state transitions", () => {
  it("resolveToTerminal moves CREATED → PAID for paid scenario", () => {
    const store = new PaymentStore();
    store.create(makeArgs());
    const updated = store.resolveToTerminal(ID);
    expect(updated?.status).toBe("PAID");
    expect(updated?.paymentReference).toBeTruthy();
    expect(updated?.datePaid).toBeTruthy();
  });

  it("resolveToTerminal is idempotent", () => {
    const store = new PaymentStore();
    store.create(makeArgs());
    store.resolveToTerminal(ID);
    expect(store.resolveToTerminal(ID)).toBeUndefined();
    expect(store.get(ID)?.status).toBe("PAID");
  });

  it("cancel from CREATED → CANCELLED", () => {
    const store = new PaymentStore();
    store.create(makeArgs());
    expect(store.cancel(ID)).toBe(true);
    expect(store.get(ID)?.status).toBe("CANCELLED");
  });

  it("cancel from PAID returns false (terminal)", () => {
    const store = new PaymentStore();
    store.create(makeArgs());
    store.resolveToTerminal(ID);
    expect(store.cancel(ID)).toBe(false);
  });
});
