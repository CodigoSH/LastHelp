import { describe, expect, test } from "bun:test";
import { lifeOf } from "./services/toastLife";

describe("how long a toast stays", () => {
  test("a failure has to be read, so it stays longer than a success", () => {
    expect(lifeOf({ kind: "error" })).toBeGreaterThanOrEqual(8000);
    expect(lifeOf({ kind: "warning" })).toBeGreaterThanOrEqual(6000);
    expect(lifeOf({ kind: "success" })).toBe(3000);
  });
  test("one with something to press stays long enough to reach it, and a length asked for wins", () => {
    expect(lifeOf({ kind: "success", action: true })).toBe(6000);
    expect(lifeOf({ kind: "error", duration: 1000 })).toBe(1000);
  });
});
