import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { PaymentStore } from "./store";
import { isValidInstructionUUID, pickScenario, validateCreatePayment } from "./scenarios";
import { postCallback, serializeCallbackPayload } from "./callback";
import type { MockServerOptions, PaymentRequest, PaymentRequestBody, SwishError } from "./types";

/**
 * Per-request HTTP header used to override the default scenario for a single
 * payment. Phone-suffix matching takes precedence; this is the fallback for
 * tests that don't want to encode a scenario in the payer alias.
 */
export const SCENARIO_HEADER = "x-mock-scenario";

const DEFAULT_OPTIONS = {
  defaultScenario: "paid" as const,
  resolveDelayMs: 1500,
  jsonBodyLimit: "100kb",
} satisfies Omit<MockServerOptions, "orderTtlMs" | "onCallback">;

export interface MockServer {
  app: Express;
  store: PaymentStore;
  /** Resolves all pending payments synchronously, bypassing resolveDelayMs. */
  flush: () => Promise<void>;
}

export function createMockServer(options: MockServerOptions = {}): MockServer {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const store = new PaymentStore({ orderTtlMs: opts.orderTtlMs });
  const app = express();

  const pendingTimers = new Set<NodeJS.Timeout>();

  app.use(express.json({ limit: opts.jsonBodyLimit }));

  // PUT /api/v2/paymentrequests/{instructionUUID}
  app.put("/api/v2/paymentrequests/:id", (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidInstructionUUID(id)) {
      return sendErrors(res, 422, [
        {
          errorCode: "FF08",
          errorMessage: "instructionUUID invalid (expect 32 uppercase hex chars)",
        },
      ]);
    }

    if (store.get(id)) {
      return sendErrors(res, 422, [
        {
          errorCode: "RP06",
          errorMessage: "Another active payment request exists with this id",
        },
      ]);
    }

    const body = (req.body ?? {}) as PaymentRequestBody;
    const errors = validateCreatePayment(body);
    if (errors.length > 0) {
      return sendErrors(res, 422, errors);
    }

    const headerScenario = req.header(SCENARIO_HEADER);
    const scenario = pickScenario(opts.defaultScenario, headerScenario, body.payerAlias);

    const payment = store.create({
      id,
      payeeAlias: body.payeeAlias,
      payerAlias: body.payerAlias,
      amount: String(body.amount),
      currency: body.currency,
      message: body.message ?? "",
      callbackUrl: body.callbackUrl,
      payeePaymentReference: body.payeePaymentReference,
      scenario,
    });

    scheduleResolution(payment.id);

    res.setHeader("Location", `${baseUrl(req)}/api/v2/paymentrequests/${payment.id}`);
    res.setHeader("PaymentRequestToken", paymentRequestToken(payment.id));
    res.status(201).end();
  });

  // GET /api/v1/paymentrequests/{id}
  app.get("/api/v1/paymentrequests/:id", (req: Request, res: Response) => {
    const payment = store.get(req.params.id);
    if (!payment) {
      return sendErrors(res, 404, [
        { errorCode: "FF08", errorMessage: "Payment request not found" },
      ]);
    }
    res.json(serializeCallbackPayload(payment));
  });

  // PATCH /api/v1/paymentrequests/{id} — merchant cancel
  app.patch("/api/v1/paymentrequests/:id", (req: Request, res: Response) => {
    const payment = store.get(req.params.id);
    if (!payment) {
      return sendErrors(res, 404, [
        { errorCode: "FF08", errorMessage: "Payment request not found" },
      ]);
    }

    const patches = Array.isArray(req.body) ? req.body : [];
    const cancelPatch = patches.find(
      (p: { op?: string; path?: string; value?: string }) =>
        p?.op === "replace" && p?.path === "/status" && String(p?.value).toLowerCase() === "cancelled",
    );
    if (!cancelPatch) {
      return sendErrors(res, 422, [
        {
          errorCode: "RP02",
          errorMessage: "Only cancellation patches are supported (replace /status with cancelled)",
        },
      ]);
    }

    const ok = store.cancel(payment.id);
    if (!ok) {
      return sendErrors(res, 422, [
        {
          errorCode: "RP09",
          errorMessage: `Cannot cancel payment in status ${payment.status}`,
        },
      ]);
    }
    res.json(serializeCallbackPayload(payment));
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === "object" && "type" in err && err.type === "entity.too.large") {
      return sendErrors(res, 413, [
        { errorCode: "RP02", errorMessage: "Request payload too large" },
      ]);
    }
    next(err);
  });

  function scheduleResolution(id: string): void {
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      void resolveAndCallback(id);
    }, opts.resolveDelayMs);
    pendingTimers.add(timer);
    // Don't keep the event loop alive solely for pending callbacks.
    if (typeof timer.unref === "function") timer.unref();
  }

  async function resolveAndCallback(id: string): Promise<void> {
    const payment = store.get(id);
    if (!payment) return;
    // Skip if already resolved by a merchant cancel.
    if (payment.status !== "CREATED") {
      return fireCallbackOnce(payment);
    }
    const resolved = store.resolveToTerminal(id);
    if (resolved) await fireCallbackOnce(resolved);
  }

  async function fireCallbackOnce(payment: PaymentRequest): Promise<void> {
    if (payment.callbackFired) return;
    if (!payment.callbackUrl) {
      store.markCallbackFired(payment.id);
      return;
    }
    store.markCallbackFired(payment.id);
    if (opts.onCallback) {
      await opts.onCallback(payment.callbackUrl, payment);
      return;
    }
    await postCallback(payment.callbackUrl, payment);
  }

  async function flush(): Promise<void> {
    for (const timer of pendingTimers) clearTimeout(timer);
    pendingTimers.clear();
    for (const id of store.ids()) {
      await resolveAndCallback(id);
    }
  }

  function sendErrors(res: Response, status: number, errors: SwishError[]) {
    res.status(status).json(errors);
  }

  function baseUrl(req: Request): string {
    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "http";
    const host = req.headers.host ?? "localhost";
    return `${proto}://${host}`;
  }

  function paymentRequestToken(id: string): string {
    // Swish issues opaque base64-ish tokens for M-commerce QR/deep-link.
    // We derive deterministically from id so QR tests can predict it.
    return Buffer.from(id).toString("base64url");
  }

  return { app, store, flush };
}
