import { describe, expect, test } from "bun:test";
import { profileScreen, twoStepIdle, type Text } from "./templates";

const text = {
  t: (key: string) => `[${key}]`,
  number: (n: number) => String(n),
  date: () => "a date",
  dateTime: () => "a date and time",
} as unknown as Text;
const me = { username: "<ana>", role: "" };
const passkeys = { canAdd: true, items: [] };
const two = { ...twoStepIdle, enabled: true };

describe("the profile", () => {
  test("is one page, with no pages of its own under it", () => {
    const html = profileScreen(me, text, [], two, passkeys);
    expect(html).not.toContain('href="/panel/account/');
    expect(html).toContain("profile-name");
    expect(html).toContain("profile-password");
    expect(html).toContain("&lt;ana&gt;");
    expect(html).not.toContain("set-back");
  });

  test("leaves out what it could not read", () => {
    const html = profileScreen(me, text, null, null, null);
    expect(html).not.toContain("data-sessions-host");
    expect(html).not.toContain("data-two-step-host");
    expect(html).not.toContain("data-passkeys-host");
  });
});
