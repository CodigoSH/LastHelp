import { describe, expect, test } from "bun:test";
import { setupDone, setupReview, setupWizard, signInForm, type Text } from "./templates";

const text = { t: (key: string) => `[${key}]`, markup: (key: string) => `[${key}]` } as unknown as Text;

describe("the entrance", () => {
  test("remembers by default, and says both ways back from a forgotten password", () => {
    const html = signInForm(text);
    expect(html).toMatch(/id="auth-remember"[^>]*checked/);
    expect(html).toContain("[auth.forgotUsers]");
    expect(html).toContain("lasthelp password reset");
  });

  test("offers a passkey only when some account has one", () => {
    expect(signInForm(text)).not.toContain("data-passkey-signin");
    expect(signInForm(text, undefined, true)).toContain("data-passkey-signin");
  });
});

describe("the first run", () => {
  test("shows what will be made before making it, and never the password", () => {
    const html = setupReview(text, { username: "<ana>", instance: "Acme", language: "English", theme: "system", picture: "", logo: "" });
    expect(html).toContain("&lt;ana&gt;");
    expect(html).toContain("Acme");
    expect(html).toContain("setup-review");
    expect(html).not.toContain('type="password"');
  });

  test("going back keeps what was typed", () => {
    const account = setupWizard(2, text, { languages: [], language: "en", theme: "system", username: "ana", password: "a long passphrase" });
    expect(account).toContain('value="ana"');
    expect(account).toContain('value="a long passphrase"');
    const name = setupWizard(3, text, { languages: [], language: "en", theme: "system", instance: "Acme" });
    expect(name).toContain('value="Acme"');
  });

  test("ends offering the first organization or the panel", () => {
    const html = setupDone(text);
    expect(html).toContain('href="/panel/new"');
    expect(html).toContain('href="/panel"');
  });
});
