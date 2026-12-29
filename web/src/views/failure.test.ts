import { expect, test } from "bun:test";
import { failureScreen } from "./templates";

const text = { t: (k: string) => k } as never;

test("a failure that may pass offers to try again, and one that will not does not", () => {
  expect(failureScreen("x", text, true)).toContain("data-retry");
  expect(failureScreen("x", text)).not.toContain("data-retry");
});
