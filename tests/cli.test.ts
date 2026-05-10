import { describe, expect, it } from "vitest";
import {
  parseCliArgs,
  parseNonNegativeInt,
  parsePort,
  parsePositiveInt,
  parseScenario,
  renderHelp,
} from "../src/cli_help";

describe("renderHelp", () => {
  it("documents all environment variables and the phone-suffix mapping", () => {
    const help = renderHelp();
    expect(help).toContain("swish-mock");
    expect(help).toContain("SWISH_MOCK_PORT");
    expect(help).toContain("SWISH_MOCK_SCENARIO");
    expect(help).toContain("SWISH_MOCK_RESOLVE_DELAY_MS");
    expect(help).toContain("payerAlias ending in 0");
  });
});

describe("parseCliArgs", () => {
  it("identifies --help / -h", () => {
    expect(parseCliArgs(["--help"])).toEqual({ wantsHelp: true, wantsVersion: false });
    expect(parseCliArgs(["-h"])).toEqual({ wantsHelp: true, wantsVersion: false });
  });

  it("identifies --version / -v", () => {
    expect(parseCliArgs(["--version"])).toEqual({ wantsHelp: false, wantsVersion: true });
    expect(parseCliArgs(["-v"])).toEqual({ wantsHelp: false, wantsVersion: true });
  });
});

describe("parsePort", () => {
  it("returns fallback when undefined", () => {
    expect(parsePort(undefined, 8586, "PORT")).toBe(8586);
  });
  it("rejects out-of-range", () => {
    expect(() => parsePort("70000", 8586, "PORT")).toThrow(/PORT/);
  });
  it("rejects non-integer", () => {
    expect(() => parsePort("3.14", 8586, "PORT")).toThrow(/PORT/);
  });
});

describe("parsePositiveInt", () => {
  it("rejects zero", () => {
    expect(() => parsePositiveInt("0", 1, "X")).toThrow(/X/);
  });
  it("accepts positive ints", () => {
    expect(parsePositiveInt("5", 1, "X")).toBe(5);
  });
});

describe("parseNonNegativeInt", () => {
  it("accepts zero", () => {
    expect(parseNonNegativeInt("0", 100, "X")).toBe(0);
  });
  it("rejects negatives", () => {
    expect(() => parseNonNegativeInt("-1", 100, "X")).toThrow(/X/);
  });
});

describe("parseScenario", () => {
  it("returns fallback when undefined", () => {
    expect(parseScenario(undefined, "paid")).toBe("paid");
  });
  it.each(["paid", "declined", "cancelled", "error", "timeout"])("accepts %s", s => {
    expect(parseScenario(s, "paid")).toBe(s);
  });
  it("throws on unknown scenario", () => {
    expect(() => parseScenario("nope", "paid")).toThrow(/scenario/i);
  });
});
