import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createMockServer, SCENARIO_HEADER, type MockServer } from "../src";

const VALID_UUID = "11A86BE70EA346E4B1C39C874173F088";
const ALT_UUID = "22BB86BE70EA346E4B1C39C874173F0A";
const PAYEE = "1231181189"; // sample merchant Swish number
const PAYER_PAID = "46701112230"; // ends in 0 → paid
const PAYER_DECLINED = "46701112231"; // ends in 1 → declined

function makeBody(extra: Record<string, unknown> = {}) {
  return {
    payeeAlias: PAYEE,
    amount: "100",
    currency: "SEK",
    message: "Test payment",
    ...extra,
  };
}

describe("PUT /api/v2/paymentrequests/:id", () => {
  let mock: MockServer;

  beforeEach(() => {
    mock = createMockServer({ resolveDelayMs: 5_000 });
  });
  afterEach(() => mock.store.clear());

  it("returns 201 with Location and PaymentRequestToken headers", async () => {
    const res = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody());

    expect(res.status).toBe(201);
    expect(res.headers.location).toContain(`/api/v2/paymentrequests/${VALID_UUID}`);
    expect(res.headers.paymentrequesttoken).toBeTruthy();
    expect(res.text).toBe("");
  });

  it("rejects invalid instructionUUID format", async () => {
    const res = await request(mock.app)
      .put("/api/v2/paymentrequests/lowercase-not-uuid")
      .send(makeBody());

    expect(res.status).toBe(422);
    expect(res.body[0].errorCode).toBe("FF08");
  });

  it("rejects duplicate instructionUUID", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    const dup = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody());

    expect(dup.status).toBe(422);
    expect(dup.body[0].errorCode).toBe("RP06");
  });

  it("rejects missing payeeAlias", async () => {
    const res = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send({ amount: "100", currency: "SEK" });

    expect(res.status).toBe(422);
    expect(res.body.some((e: { errorCode: string }) => e.errorCode === "RP01")).toBe(true);
  });

  it("rejects amount below 1 SEK", async () => {
    const res = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ amount: "0.5" }));

    expect(res.status).toBe(422);
    expect(res.body.some((e: { errorCode: string }) => e.errorCode === "AM06")).toBe(true);
  });

  it("rejects non-SEK currency", async () => {
    const res = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ currency: "EUR" }));

    expect(res.status).toBe(422);
    expect(res.body.some((e: { errorCode: string }) => e.errorCode === "AM03")).toBe(true);
  });

  it("rejects non-HTTPS callback URL", async () => {
    const res = await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ callbackUrl: "http://example.com/cb" }));

    expect(res.status).toBe(422);
    expect(res.body.some((e: { errorCode: string }) => e.errorCode === "RP03")).toBe(true);
  });
});

describe("GET /api/v1/paymentrequests/:id", () => {
  let mock: MockServer;

  beforeEach(() => {
    mock = createMockServer({ resolveDelayMs: 5_000 });
  });
  afterEach(() => mock.store.clear());

  it("returns the payment in CREATED state immediately after creation", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("CREATED");
    expect(res.body.id).toBe(VALID_UUID);
    expect(res.body.amount).toBe("100");
    expect(res.body.payeeAlias).toBe(PAYEE);
  });

  it("returns 404 for unknown id", async () => {
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);
    expect(res.status).toBe(404);
    expect(res.body[0].errorCode).toBe("FF08");
  });
});

describe("State machine via flush()", () => {
  let mock: MockServer;

  beforeEach(() => {
    mock = createMockServer({ resolveDelayMs: 60_000 });
  });
  afterEach(() => mock.store.clear());

  it("resolves to PAID with default scenario", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    await mock.flush();
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.body.status).toBe("PAID");
    expect(res.body.datePaid).toBeTruthy();
    expect(res.body.paymentReference).toMatch(/^[0-9A-F]{32}$/);
  });

  it("phone-suffix '1' routes to DECLINED", async () => {
    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ payerAlias: PAYER_DECLINED }));
    await mock.flush();
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.body.status).toBe("DECLINED");
  });

  it("phone-suffix takes precedence over header", async () => {
    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .set(SCENARIO_HEADER, "error")
      .send(makeBody({ payerAlias: PAYER_PAID }));
    await mock.flush();
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.body.status).toBe("PAID");
  });

  it("header overrides default when no payerAlias", async () => {
    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .set(SCENARIO_HEADER, "declined")
      .send(makeBody());
    await mock.flush();
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.body.status).toBe("DECLINED");
  });

  it("error scenario produces an errorCode", async () => {
    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .set(SCENARIO_HEADER, "error")
      .send(makeBody());
    await mock.flush();
    const res = await request(mock.app).get(`/api/v1/paymentrequests/${VALID_UUID}`);

    expect(res.body.status).toBe("ERROR");
    expect(res.body.errorCode).toBeTruthy();
  });
});

describe("PATCH /api/v1/paymentrequests/:id (merchant cancel)", () => {
  let mock: MockServer;

  beforeEach(() => {
    mock = createMockServer({ resolveDelayMs: 60_000 });
  });
  afterEach(() => mock.store.clear());

  it("cancels a CREATED payment", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    const res = await request(mock.app)
      .patch(`/api/v1/paymentrequests/${VALID_UUID}`)
      .send([{ op: "replace", path: "/status", value: "cancelled" }]);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("CANCELLED");
  });

  it("rejects cancel of an already-resolved payment", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    await mock.flush();
    const res = await request(mock.app)
      .patch(`/api/v1/paymentrequests/${VALID_UUID}`)
      .send([{ op: "replace", path: "/status", value: "cancelled" }]);

    expect(res.status).toBe(422);
    expect(res.body[0].errorCode).toBe("RP09");
  });

  it("rejects non-cancellation patches", async () => {
    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    const res = await request(mock.app)
      .patch(`/api/v1/paymentrequests/${VALID_UUID}`)
      .send([{ op: "replace", path: "/amount", value: "200" }]);

    expect(res.status).toBe(422);
  });

  it("returns 404 for unknown id", async () => {
    const res = await request(mock.app)
      .patch(`/api/v1/paymentrequests/${ALT_UUID}`)
      .send([{ op: "replace", path: "/status", value: "cancelled" }]);

    expect(res.status).toBe(404);
  });
});

describe("Callback emitter", () => {
  it("invokes onCallback with the URL and terminal payload", async () => {
    const onCallback = vi.fn();
    const mock = createMockServer({ resolveDelayMs: 60_000, onCallback });

    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ callbackUrl: "https://merchant.example/cb" }));
    await mock.flush();

    expect(onCallback).toHaveBeenCalledTimes(1);
    const [url, payload] = onCallback.mock.calls[0];
    expect(url).toBe("https://merchant.example/cb");
    expect(payload.status).toBe("PAID");
    expect(payload.id).toBe(VALID_UUID);
  });

  it("does not invoke onCallback when callbackUrl is missing", async () => {
    const onCallback = vi.fn();
    const mock = createMockServer({ resolveDelayMs: 60_000, onCallback });

    await request(mock.app).put(`/api/v2/paymentrequests/${VALID_UUID}`).send(makeBody());
    await mock.flush();

    expect(onCallback).not.toHaveBeenCalled();
  });

  it("fires the callback exactly once even if flush is called twice", async () => {
    const onCallback = vi.fn();
    const mock = createMockServer({ resolveDelayMs: 60_000, onCallback });

    await request(mock.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .send(makeBody({ callbackUrl: "https://merchant.example/cb" }));
    await mock.flush();
    await mock.flush();

    expect(onCallback).toHaveBeenCalledTimes(1);
  });
});

describe("Payload size limit", () => {
  it("rejects requests larger than the configured jsonBodyLimit with 413", async () => {
    const small = createMockServer({ jsonBodyLimit: "1kb", resolveDelayMs: 60_000 });
    const oversized = "x".repeat(2000);

    const res = await request(small.app)
      .put(`/api/v2/paymentrequests/${VALID_UUID}`)
      .set("Content-Type", "application/json")
      .send(makeBody({ message: oversized }));

    expect(res.status).toBe(413);
    expect(res.body[0].errorCode).toBe("RP02");
  });
});

describe("SCENARIO_HEADER constant", () => {
  it("is exported as 'x-mock-scenario'", () => {
    expect(SCENARIO_HEADER).toBe("x-mock-scenario");
  });
});
