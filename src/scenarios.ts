import type { Scenario, SwishError, SwishStatus } from "./types";

export const VALID_SCENARIOS: Scenario[] = [
  "paid",
  "declined",
  "cancelled",
  "error",
  "timeout",
];

/**
 * MSS-style phone-suffix mapping. The Swish Merchant Simulator uses the
 * payer alias suffix to drive outcomes; we mirror that convention so devs
 * familiar with MSS feel at home. Suffix is matched against the last digit(s)
 * of `payerAlias` after stripping leading `46`/`+46` and non-digits.
 */
export const PHONE_SCENARIO_MAP: Record<string, Scenario> = {
  "0": "paid",
  "1": "declined",
  "2": "error",
  "3": "timeout",
  "4": "cancelled",
};

export function pickScenario(
  defaultScenario: Scenario,
  headerScenario: string | undefined,
  payerAlias: string | undefined,
): Scenario {
  const fromPhone = scenarioFromPhone(payerAlias);
  if (fromPhone) return fromPhone;

  if (headerScenario && (VALID_SCENARIOS as string[]).includes(headerScenario)) {
    return headerScenario as Scenario;
  }

  return defaultScenario;
}

export function scenarioFromPhone(payerAlias: string | undefined): Scenario | undefined {
  if (!payerAlias) return undefined;
  const digits = payerAlias.replace(/\D/g, "");
  if (digits.length === 0) return undefined;
  const lastDigit = digits[digits.length - 1];
  return PHONE_SCENARIO_MAP[lastDigit];
}

/**
 * Maps a scenario to the (status, errorCode, errorMessage) tuple a payment
 * request lands in once it reaches its terminal state.
 *
 * `timeout` and `error` both end in ERROR but with different error codes,
 * matching what real Swish returns for those situations.
 */
export function terminalStateFor(scenario: Scenario): {
  status: SwishStatus;
  errorCode?: string;
  errorMessage?: string;
} {
  switch (scenario) {
    case "paid":
      return { status: "PAID" };
    case "declined":
      return { status: "DECLINED" };
    case "cancelled":
      return { status: "CANCELLED" };
    case "error":
      return {
        status: "ERROR",
        errorCode: "BANKIDCL",
        errorMessage: "BankID issue (mock)",
      };
    case "timeout":
      return {
        status: "ERROR",
        errorCode: "TM01",
        errorMessage: "Transaction timed out (mock)",
      };
  }
}

/**
 * Validates a PUT /paymentrequests body against Swish's documented constraints.
 * Returns an array of errors in Swish's documented shape, or an empty array if
 * the body is valid.
 */
export function validateCreatePayment(body: {
  payeeAlias?: unknown;
  amount?: unknown;
  currency?: unknown;
  callbackUrl?: unknown;
  message?: unknown;
  payerAlias?: unknown;
}): SwishError[] {
  const errors: SwishError[] = [];

  if (typeof body.payeeAlias !== "string" || !/^\d{10,12}$/.test(body.payeeAlias)) {
    errors.push({
      errorCode: "RP01",
      errorMessage: "Missing or invalid Merchant Swish Number (payeeAlias)",
    });
  }

  if (body.payerAlias !== undefined) {
    if (typeof body.payerAlias !== "string" || !/^\d{8,15}$/.test(body.payerAlias)) {
      errors.push({
        errorCode: "BE18",
        errorMessage: "Payer alias is invalid",
      });
    }
  }

  const amountNum = typeof body.amount === "number" ? body.amount : Number(body.amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    errors.push({
      errorCode: "PA02",
      errorMessage: "Amount value missing or out of bounds",
    });
  } else if (amountNum < 1) {
    errors.push({
      errorCode: "AM06",
      errorMessage: "Amount below minimum (1 SEK)",
    });
  } else if (amountNum > 999999999999.99) {
    errors.push({
      errorCode: "AM02",
      errorMessage: "Amount value too large",
    });
  }

  if (body.currency !== "SEK") {
    errors.push({
      errorCode: "AM03",
      errorMessage: "Invalid or non-supported currency",
    });
  }

  if (body.callbackUrl !== undefined) {
    if (typeof body.callbackUrl !== "string" || !/^https:\/\//.test(body.callbackUrl)) {
      errors.push({
        errorCode: "RP03",
        errorMessage: "Callback URL missing or invalid (must be HTTPS)",
      });
    }
  }

  if (body.message !== undefined) {
    if (typeof body.message !== "string" || body.message.length > 50) {
      errors.push({
        errorCode: "RP02",
        errorMessage: "Message wrong-formatted (max 50 chars)",
      });
    }
  }

  return errors;
}

export function isValidInstructionUUID(id: string): boolean {
  return /^[0-9A-F]{32}$/.test(id);
}
