import { describe, expect, it } from "vitest";
import {
  isValidInstructionUUID,
  pickScenario,
  scenarioFromPhone,
  terminalStateFor,
  validateCreatePayment,
} from "../src/scenarios";

describe("scenarioFromPhone", () => {
  it.each([
    ["46701112230", "paid"],
    ["46701112231", "declined"],
    ["46701112232", "error"],
    ["46701112233", "timeout"],
    ["46701112234", "cancelled"],
  ])("maps %s → %s", (phone, expected) => {
    expect(scenarioFromPhone(phone)).toBe(expected);
  });

  it("strips non-digits before matching", () => {
    expect(scenarioFromPhone("+46 70-111 22 31")).toBe("declined");
  });

  it("returns undefined for unmapped suffix (5-9)", () => {
    expect(scenarioFromPhone("46701112235")).toBeUndefined();
  });

  it("returns undefined for empty/missing input", () => {
    expect(scenarioFromPhone(undefined)).toBeUndefined();
    expect(scenarioFromPhone("")).toBeUndefined();
  });
});

describe("pickScenario precedence", () => {
  it("phone-suffix wins over header", () => {
    expect(pickScenario("paid", "error", "46701112231")).toBe("declined");
  });

  it("header wins over default when no phone match", () => {
    expect(pickScenario("paid", "declined", undefined)).toBe("declined");
  });

  it("falls back to default when neither phone nor header matches", () => {
    expect(pickScenario("paid", undefined, undefined)).toBe("paid");
  });

  it("ignores invalid header", () => {
    expect(pickScenario("paid", "bogus", undefined)).toBe("paid");
  });
});

describe("terminalStateFor", () => {
  it("paid → PAID with no error", () => {
    expect(terminalStateFor("paid")).toEqual({ status: "PAID" });
  });

  it("error → ERROR with errorCode", () => {
    const t = terminalStateFor("error");
    expect(t.status).toBe("ERROR");
    expect(t.errorCode).toBeTruthy();
  });

  it("timeout → ERROR with TM01", () => {
    expect(terminalStateFor("timeout")).toMatchObject({ status: "ERROR", errorCode: "TM01" });
  });
});

describe("isValidInstructionUUID", () => {
  it("accepts 32 uppercase hex chars", () => {
    expect(isValidInstructionUUID("11A86BE70EA346E4B1C39C874173F088")).toBe(true);
  });

  it("rejects lowercase", () => {
    expect(isValidInstructionUUID("11a86be70ea346e4b1c39c874173f088")).toBe(false);
  });

  it("rejects with hyphens", () => {
    expect(isValidInstructionUUID("11A86BE7-0EA3-46E4-B1C3-9C874173F088")).toBe(false);
  });

  it("rejects wrong length", () => {
    expect(isValidInstructionUUID("11A86BE70EA346E4B1C39C874173F08")).toBe(false);
  });
});

describe("validateCreatePayment", () => {
  const ok = {
    payeeAlias: "1231181189",
    amount: "100",
    currency: "SEK",
  };

  it("returns no errors for a valid body", () => {
    expect(validateCreatePayment(ok)).toEqual([]);
  });

  it("flags missing payeeAlias", () => {
    const errs = validateCreatePayment({ ...ok, payeeAlias: undefined });
    expect(errs.some(e => e.errorCode === "RP01")).toBe(true);
  });

  it("flags amount above max", () => {
    const errs = validateCreatePayment({ ...ok, amount: "1e15" });
    expect(errs.some(e => e.errorCode === "AM02")).toBe(true);
  });

  it("flags message > 50 chars", () => {
    const errs = validateCreatePayment({ ...ok, message: "x".repeat(51) });
    expect(errs.some(e => e.errorCode === "RP02")).toBe(true);
  });

  it("flags invalid payerAlias when present", () => {
    const errs = validateCreatePayment({ ...ok, payerAlias: "abc" });
    expect(errs.some(e => e.errorCode === "BE18")).toBe(true);
  });
});
