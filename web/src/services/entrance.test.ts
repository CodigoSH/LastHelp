import { describe, expect, test } from "bun:test";
import { accountProblem, lockTime } from "./entrance";

describe("the account about to be made", () => {
  test("is checked here, since the server only sees it at the end", () => {
    expect(accountProblem("a", "a long passphrase", "a long passphrase")).toBe("error.username_required");
    expect(accountProblem("a<b", "a long passphrase", "a long passphrase")).toBe("error.username_chars");
    expect(accountProblem("ana", "short", "short")).toBe("error.password_too_short");
    expect(accountProblem("ana", "a long passphrase", "a long passphrasf")).toBe("error.password_mismatch");
    expect(accountProblem("ana", "a long passphrase", "a long passphrase")).toBeNull();
    // Letters of every script, and bytes as the server counts them.
    expect(accountProblem("ñu", "ññññññ", "ññññññ")).toBeNull();
  });
});

describe("how long a lock has left", () => {
  test("is never zero, and counts the started minute", () => {
    expect(lockTime(1, "en")).toBe("1 minute");
    expect(lockTime(61, "en")).toBe("2 minutes");
    expect(lockTime(300, "es")).toBe("5 minutos");
  });
});
