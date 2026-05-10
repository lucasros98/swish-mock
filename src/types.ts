/**
 * Status values used in Swish Merchant API for both payment requests and refunds.
 *
 * - `CREATED`: initial state, awaiting customer in the Swish app
 * - `PAID`: terminal — payment successful
 * - `DECLINED`: terminal — customer declined in the app
 * - `CANCELLED`: terminal — merchant cancelled via PATCH
 * - `ERROR`: terminal — system/timeout/validation error
 */
export type SwishStatus = "CREATED" | "PAID" | "DECLINED" | "CANCELLED" | "ERROR";

/**
 * Five scenarios drive the mock's terminal-state outcome. The default is `paid`.
 *
 * Selection precedence (highest first):
 *   1. `payerAlias` suffix matching the MSS-style mapping (see PHONE_SCENARIO_MAP)
 *   2. The `x-mock-scenario` HTTP header
 *   3. The server's configured `defaultScenario`
 */
export type Scenario = "paid" | "declined" | "cancelled" | "error" | "timeout";

export interface PaymentRequestBody {
  payeeAlias: string;
  payerAlias?: string;
  amount: string | number;
  currency: string;
  callbackUrl?: string;
  message?: string;
  payeePaymentReference?: string;
  payeeSSN?: string;
  ageLimit?: string;
}

export interface PaymentRequest {
  id: string;
  payeeAlias: string;
  payerAlias?: string;
  amount: string;
  currency: string;
  message: string;
  callbackUrl?: string;
  payeePaymentReference?: string;
  paymentReference?: string;
  status: SwishStatus;
  errorCode?: string;
  errorMessage?: string;
  dateCreated: string;
  datePaid?: string;
  scenario: Scenario;
  callbackFired: boolean;
}

export interface SwishError {
  errorCode: string;
  errorMessage: string;
  additionalInformation?: string;
}

export interface MockServerOptions {
  /** Default scenario when no header or phone-suffix match. */
  defaultScenario?: Scenario;
  /**
   * Delay in ms from request creation until the order resolves to its
   * terminal state (and the callback fires). Default: 1500.
   */
  resolveDelayMs?: number;
  /** Maximum JSON body size accepted by the server. Default: "100kb". */
  jsonBodyLimit?: string;
  /**
   * If set, payment requests older than this many ms are evicted on the next
   * mutating call. Useful for long-running processes. Default: undefined.
   */
  orderTtlMs?: number;
  /**
   * Hook invoked when the mock would POST to a callback URL. Useful for tests
   * that want to assert callback contents without spinning up an HTTP listener.
   * If provided, the mock does NOT make a real HTTP request.
   */
  onCallback?: (url: string, payload: PaymentRequest) => void | Promise<void>;
}
