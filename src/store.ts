import { randomBytes } from "node:crypto";
import { terminalStateFor } from "./scenarios";
import type { PaymentRequest, Scenario, SwishStatus } from "./types";

export interface PaymentStoreOptions {
  /**
   * Orders older than this many ms are evicted on the next mutating call.
   * Default: undefined (no eviction).
   */
  orderTtlMs?: number;
}

const VALID_TRANSITIONS: Record<SwishStatus, SwishStatus[]> = {
  CREATED: ["PAID", "DECLINED", "CANCELLED", "ERROR"],
  PAID: [],
  DECLINED: [],
  CANCELLED: [],
  ERROR: [],
};

export class PaymentStore {
  private payments = new Map<string, PaymentRequest>();
  private readonly orderTtlMs?: number;

  constructor(options: PaymentStoreOptions = {}) {
    this.orderTtlMs = options.orderTtlMs;
  }

  create(opts: {
    id: string;
    payeeAlias: string;
    payerAlias?: string;
    amount: string;
    currency: string;
    message: string;
    callbackUrl?: string;
    payeePaymentReference?: string;
    scenario: Scenario;
  }): PaymentRequest {
    this.evictExpired();
    const payment: PaymentRequest = {
      id: opts.id,
      payeeAlias: opts.payeeAlias,
      payerAlias: opts.payerAlias,
      amount: opts.amount,
      currency: opts.currency,
      message: opts.message,
      callbackUrl: opts.callbackUrl,
      payeePaymentReference: opts.payeePaymentReference,
      status: "CREATED",
      dateCreated: new Date().toISOString(),
      scenario: opts.scenario,
      callbackFired: false,
    };
    this.payments.set(payment.id, payment);
    return payment;
  }

  get(id: string): PaymentRequest | undefined {
    return this.payments.get(id);
  }

  /**
   * Transitions a payment to its scenario-driven terminal state. Returns the
   * updated payment, or undefined if the payment was missing or already
   * terminal. Idempotent — safe to call multiple times.
   */
  resolveToTerminal(id: string): PaymentRequest | undefined {
    const payment = this.payments.get(id);
    if (!payment) return undefined;
    if (payment.status !== "CREATED") return undefined;

    const terminal = terminalStateFor(payment.scenario);
    if (!VALID_TRANSITIONS.CREATED.includes(terminal.status)) return undefined;

    payment.status = terminal.status;
    payment.errorCode = terminal.errorCode;
    payment.errorMessage = terminal.errorMessage;
    if (terminal.status === "PAID") {
      payment.datePaid = new Date().toISOString();
      payment.paymentReference = randomBytes(16).toString("hex").toUpperCase();
    }
    return payment;
  }

  /**
   * Merchant-initiated cancel via PATCH. Only valid from CREATED — returns
   * false if the payment is in a terminal state.
   */
  cancel(id: string): boolean {
    const payment = this.payments.get(id);
    if (!payment) return false;
    if (!VALID_TRANSITIONS[payment.status].includes("CANCELLED")) return false;
    payment.status = "CANCELLED";
    return true;
  }

  markCallbackFired(id: string): void {
    const payment = this.payments.get(id);
    if (payment) payment.callbackFired = true;
  }

  delete(id: string): boolean {
    return this.payments.delete(id);
  }

  clear(): void {
    this.payments.clear();
  }

  size(): number {
    return this.payments.size;
  }

  ids(): string[] {
    return Array.from(this.payments.keys());
  }

  private evictExpired(): void {
    if (this.orderTtlMs === undefined) return;
    const cutoff = Date.now() - this.orderTtlMs;
    for (const [id, payment] of this.payments) {
      if (new Date(payment.dateCreated).getTime() < cutoff) {
        this.payments.delete(id);
      }
    }
  }
}
