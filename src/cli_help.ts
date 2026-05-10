import type { Scenario } from "./types";
import { VALID_SCENARIOS } from "./scenarios";

export interface CliFlags {
  wantsHelp: boolean;
  wantsVersion: boolean;
}

export function parseCliArgs(args: string[]): CliFlags {
  return {
    wantsHelp: args.includes("--help") || args.includes("-h"),
    wantsVersion: args.includes("--version") || args.includes("-v"),
  };
}

export function parsePort(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    throw new Error(`Invalid ${name}: "${value}" — expected integer in [0, 65535]`);
  }
  return n;
}

export function parsePositiveInt<F extends number | undefined>(
  value: string | undefined,
  fallback: F,
  name: string,
): number | F {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid ${name}: "${value}" — expected positive integer`);
  }
  return n;
}

export function parseNonNegativeInt<F extends number | undefined>(
  value: string | undefined,
  fallback: F,
  name: string,
): number | F {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid ${name}: "${value}" — expected non-negative integer`);
  }
  return n;
}

export function parseScenario(value: string | undefined, fallback: Scenario): Scenario {
  if (value === undefined) return fallback;
  if ((VALID_SCENARIOS as string[]).includes(value)) {
    return value as Scenario;
  }
  throw new Error(
    `Invalid scenario: "${value}" — expected one of ${VALID_SCENARIOS.join(", ")}`,
  );
}

export function renderHelp(): string {
  return `swish-mock — drop-in mock server for the Swedish Swish Merchant API

Usage:
  swish-mock              Start the mock server
  swish-mock --help       Show this help text
  swish-mock --version    Print the package version

Environment variables:
  PORT, SWISH_MOCK_PORT           Listen port (default: 8586)
  HOST, SWISH_MOCK_HOST           Listen host (default: 127.0.0.1)
  SWISH_MOCK_SCENARIO             Default scenario when no header / phone match
                                  (paid | declined | cancelled | error | timeout)
                                  Default: paid
  SWISH_MOCK_RESOLVE_DELAY_MS     ms before a payment resolves to terminal
                                  Default: 1500
  SWISH_MOCK_ORDER_TTL_MS         Evict payments older than this many ms
                                  Default: unset (no eviction)
  SWISH_MOCK_BODY_LIMIT           Maximum JSON request body size
                                  Default: 100kb

Per-request scenario override:
  Set the HTTP header  x-mock-scenario: <scenario>  on the PUT request.

Phone-number suffix routing (matches MSS convention):
  payerAlias ending in 0 → paid
  payerAlias ending in 1 → declined
  payerAlias ending in 2 → error
  payerAlias ending in 3 → timeout
  payerAlias ending in 4 → cancelled

Endpoints:
  PUT   /api/v2/paymentrequests/{instructionUUID}
  GET   /api/v1/paymentrequests/{id}
  PATCH /api/v1/paymentrequests/{id}

More info: https://github.com/lucasros98/swish-mock
`;
}
