import type { PaymentRequest } from "./types";

/**
 * Posts a terminal-state payment to its `callbackUrl` using fetch (Node 18+).
 *
 * Errors are swallowed — Swish's real callback delivery offers no retry
 * guarantee, so dropping a failed callback is faithful behavior. Set
 * `onCallback` in MockServerOptions to capture callbacks in tests instead.
 */
export async function postCallback(
  url: string,
  payment: PaymentRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(serializeCallbackPayload(payment)),
    });
  } catch {
    // Real Swish offers no retry guarantee — swallow.
  }
}

/**
 * Shapes the payment object into the terminal-state body Swish posts to the
 * merchant. Internal mock fields like `scenario` and `callbackFired` are
 * stripped.
 */
export function serializeCallbackPayload(payment: PaymentRequest) {
  return {
    id: payment.id,
    payeePaymentReference: payment.payeePaymentReference,
    paymentReference: payment.paymentReference,
    callbackUrl: payment.callbackUrl,
    payerAlias: payment.payerAlias,
    payeeAlias: payment.payeeAlias,
    amount: payment.amount,
    currency: payment.currency,
    message: payment.message,
    status: payment.status,
    dateCreated: payment.dateCreated,
    datePaid: payment.datePaid,
    errorCode: payment.errorCode,
    errorMessage: payment.errorMessage,
  };
}
