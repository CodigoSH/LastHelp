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
  test("is a head and one row per subject, each leading to its own address", () => {
    const html = profileScreen(me, text, [], two, passkeys);
    for (const page of ["name", "password", "two-step", "passkeys", "sessions"]) {
      expect(html).toContain(`href="/panel/account/${page}"`);
    }
    expect(html).toContain("&lt;ana&gt;");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("set-back");
  });

  test("leaves out a row it could not read", () => {
    const html = profileScreen(me, text, null, null, null);
    expect(html).not.toContain("/panel/account/sessions");
    expect(html).not.toContain("/panel/account/two-step");
    expect(html).not.toContain("/panel/account/passkeys");
  });

  test("an inner page carries only its subject and the way back", () => {
    const html = profileScreen(me, text, [], two, passkeys, "password");
    expect(html).toContain('class="set-back" href="/panel/account"');
    expect(html).toContain("profile-password");
    expect(html).not.toContain("profile-username");
    expect(profileScreen(me, text, [], two, passkeys, "name")).toContain("profile-username");
  });
});
