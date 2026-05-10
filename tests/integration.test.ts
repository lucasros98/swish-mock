import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Swish = require("swish-merchant");
import { createMockServer, type MockServer } from "../src";

/**
 * End-to-end test: a real `swish-merchant` client (the only Swish Merchant
 * client published on npm) talking to our mock over HTTP.
 *
 * The client mandates mTLS material in the constructor — we satisfy that by
 * passing 1264+ char dummy strings (its threshold for "treat as inline cert,
 * don't read from disk"). The actual httpsAgent it builds is silently ignored
 * by node-fetch when the URL is plain http://.
 */

const DUMMY_CERT = "x".repeat(1300);

describe("Integration: swish-merchant client → swish-mock", () => {
  let mock: MockServer;
  let server: Server;
  let baseUrl: string;
  let client: InstanceType<typeof Swish>;
  const callbacks: Array<{ url: string; status: string; id: string }> = [];

  beforeAll(async () => {
    mock = createMockServer({
      resolveDelayMs: 100,
      onCallback: (url, payload) =>
        callbacks.push({ url, status: payload.status, id: payload.id }),
    });
    await new Promise<void>(resolve => {
      server = mock.app.listen(0, "127.0.0.1", () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;

    client = new Swish({
      alias: "1231181189",
      paymentRequestCallback: "https://merchant.example/cb",
      cert: DUMMY_CERT,
      key: DUMMY_CERT,
    });
    // Override the hard-coded prod URL to point at the mock.
    client.url = baseUrl;
    // node-fetch v2 honors `agent` for plain http://, and the client's
    // https.Agent with a dummy cert breaks the connection. Drop it.
    client.httpsAgent = undefined;
  });

  afterAll(() => {
    mock.store.clear();
    server?.close();
  });

  it("createPaymentRequest returns success: true and a 32-hex id", async () => {
    const res = await client.createPaymentRequest({
      phoneNumber: "46701112230", // ends in 0 → paid
      amount: 100,
      message: "Integration test",
    });
    expect(res.success).toBe(true);
    expect(res.id).toMatch(/^[0-9A-F]{32}$/);
  });

  it("retrievePaymentRequest sees the payment in CREATED then PAID", async () => {
    const created = await client.createPaymentRequest({
      phoneNumber: "46701112230",
      amount: 50,
      message: "Polling test",
    });

    const initial = await client.retrievePaymentRequest({ id: created.id });
    expect(initial.success).toBe(true);
    expect(initial.data.id).toBe(created.id);
    expect(["CREATED", "PAID"]).toContain(initial.data.status);

    await mock.flush();

    const final = await client.retrievePaymentRequest({ id: created.id });
    expect(final.data.status).toBe("PAID");
    expect(final.data.paymentReference).toMatch(/^[0-9A-F]{32}$/);
    expect(final.data.datePaid).toBeTruthy();
  });

  it("DECLINED scenario via phone-suffix '1' surfaces in retrieve", async () => {
    const created = await client.createPaymentRequest({
      phoneNumber: "46701112231", // ends in 1 → declined
      amount: 25,
      message: "Decline test",
    });
    await mock.flush();
    const final = await client.retrievePaymentRequest({ id: created.id });
    expect(final.data.status).toBe("DECLINED");
  });

  it("the mock fires a callback with the terminal status for each resolved payment", () => {
    expect(callbacks.length).toBeGreaterThan(0);
    expect(callbacks.every(c => c.url === "https://merchant.example/cb")).toBe(true);
    expect(callbacks.some(c => c.status === "PAID")).toBe(true);
    expect(callbacks.some(c => c.status === "DECLINED")).toBe(true);
  });

  it("validation error from mock is surfaced as a SwishError", async () => {
    // amount below 1 SEK — caught client-side and surfaced as PA02 in errors.
    await expect(
      client.createPaymentRequest({
        phoneNumber: "46701112230",
        amount: 0.5,
        message: "Below min",
      }),
    ).rejects.toMatchObject({
      errors: expect.arrayContaining([expect.objectContaining({ errorCode: "PA02" })]),
    });
  });
});
