#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createMockServer } from "./server";
import {
  parseCliArgs,
  parseNonNegativeInt,
  parsePort,
  parsePositiveInt,
  parseScenario,
  renderHelp,
} from "./cli_help";

const flags = parseCliArgs(process.argv.slice(2));

if (flags.wantsHelp) {
  process.stdout.write(renderHelp());
  process.exit(0);
}

if (flags.wantsVersion) {
  const pkg = JSON.parse(
    readFileSync(join(__dirname, "..", "package.json"), "utf8"),
  ) as { version: string };
  process.stdout.write(`${pkg.version}\n`);
  process.exit(0);
}

let PORT: number;
let RESOLVE_DELAY_MS: number;
let ORDER_TTL_MS: number | undefined;
let DEFAULT_SCENARIO: ReturnType<typeof parseScenario>;

try {
  PORT = parsePort(process.env.PORT ?? process.env.SWISH_MOCK_PORT, 8586, "PORT");
  RESOLVE_DELAY_MS = parseNonNegativeInt(
    process.env.SWISH_MOCK_RESOLVE_DELAY_MS,
    1500,
    "SWISH_MOCK_RESOLVE_DELAY_MS",
  );
  ORDER_TTL_MS = parsePositiveInt(
    process.env.SWISH_MOCK_ORDER_TTL_MS,
    undefined,
    "SWISH_MOCK_ORDER_TTL_MS",
  );
  DEFAULT_SCENARIO = parseScenario(process.env.SWISH_MOCK_SCENARIO, "paid");
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const HOST = process.env.HOST ?? process.env.SWISH_MOCK_HOST ?? "127.0.0.1";
const BODY_LIMIT = process.env.SWISH_MOCK_BODY_LIMIT ?? "100kb";

const { app } = createMockServer({
  defaultScenario: DEFAULT_SCENARIO,
  resolveDelayMs: RESOLVE_DELAY_MS,
  orderTtlMs: ORDER_TTL_MS,
  jsonBodyLimit: BODY_LIMIT,
});

const server = app.listen(PORT, HOST, () => {
  const baseUrl = `http://${HOST}:${PORT}`;
  console.log(`swish-mock listening on ${baseUrl}`);
  console.log(`  default scenario: ${DEFAULT_SCENARIO}`);
  console.log(`  resolve delay: ${RESOLVE_DELAY_MS}ms`);
  console.log(`  body limit: ${BODY_LIMIT}`);
  if (ORDER_TTL_MS !== undefined) {
    console.log(`  order TTL: ${ORDER_TTL_MS}ms`);
  }
  console.log("");
  console.log("Endpoints:");
  console.log(`  PUT   ${baseUrl}/api/v2/paymentrequests/{instructionUUID}`);
  console.log(`  GET   ${baseUrl}/api/v1/paymentrequests/{id}`);
  console.log(`  PATCH ${baseUrl}/api/v1/paymentrequests/{id}`);
  console.log("");
  console.log("Override per-request scenario with header: x-mock-scenario: declined");
  console.log("Or use payerAlias suffix: ...0=paid, ...1=declined, ...2=error, ...3=timeout, ...4=cancelled");
  console.log("Run `swish-mock --help` for full usage.");
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
