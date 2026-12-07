/**
 * The foot a visitor meets away from the front page: the same one, drawn from
 * the one place every screen outside the panel goes through.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { pageFooter } from "./landing";
import type { Text } from "./templates";

const text = { t: (key: string) => `[${key}]`, markup: (key: string) => `[${key}]` } as unknown as Text;
const instance = { name: "Acme", logo: "" };
const privacy = { label: "Privacy", to: "url" as const, url: "https://example.com/privacy" };

describe("pageFooter", () => {
  test("carries the installation's name and the operator's links", () => {
    const html = pageFooter({ footer: [privacy] }, instance, text);
    expect(html).toContain('class="lp-footer"');
    expect(html).toContain("Acme");
    expect(html).toContain('href="https://example.com/privacy" target="_blank" rel="noopener noreferrer"');
  });

  test("draws nothing when the operator has emptied it", () => {
    expect(pageFooter({ footer_hide_brand: true, footer_hide_credit: true }, instance, text)).toBe("");
  });

  test("escapes what the operator typed", () => {
    const html = pageFooter({ footer: [{ ...privacy, label: "<b>x</b>" }] }, instance, text);
    expect(html).not.toContain("<b>x</b>");
  });
});

test("every screen outside the panel ends with it, and the panel does not", () => {
  const main = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
  expect(main).toContain('drawFoot(location.pathname === "/" ? "" : landingViews.pageFooter(');
  expect(main).toContain('drawFoot("");');
});

// The server allows so many requests a minute from one address, so the foot
// travels with what every page already asks for.
test("the foot costs a page no request of its own", () => {
  const main = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
  const start = main.indexOf("async function loadInstance(");
  const body = main.slice(start, main.indexOf("\n}", start));
  expect(start).toBeGreaterThan(0);
  expect(body).toContain("instance.foot");
  expect(body).not.toContain("fetchLanding");
  expect(body).not.toContain("/api/landing");
});
