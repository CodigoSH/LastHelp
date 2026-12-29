import { describe, expect, test } from "bun:test";
import { deviceName, profileScreen, sessionsPage, type SessionRow, type Text } from "./templates";

const text: Text = {
  t: (key, params) => (params ? `[${key} ${JSON.stringify(params)}]` : `[${key}]`),
  markup: (key) => `[${key}]`,
  date: () => "a date",
  dateTime: (value) => `at:${String(value)}`,
  number: (value) => String(value),
  bytes: (value) => `${value} bytes`,
  since: (seconds) => `${seconds}s ago`,
  age: (seconds) => `${seconds}s`,
  month: (value) => `month:${value}`,
  monthName: (value) => `month:${value}`,
  weekday: (value) => `day:${value}`,
  weekStart: () => 1,
  shortDate: (value) => `day:${value}`,
};

const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const row = (over: Partial<SessionRow>): SessionRow => ({ id: "0123456789abcdef", current: false, last_seen: 100, user_agent: firefox, ip: "192.0.2.7", ...over });

describe("the sessions page", () => {
  test("is a page of rows, not a window", () => {
    const html = sessionsPage([row({ current: true }), row({ id: "aaaaaaaaaaaaaaaa" })], text);
    expect(html).toContain("data-sessions-host");
    expect(html).not.toContain("<dialog");
  });

  test("this browser comes first, marked and without a button; the others as the server gave them", () => {
    const html = sessionsPage(
      [row({ id: "aaaaaaaaaaaaaaaa", last_seen: 90 }), row({ id: "bbbbbbbbbbbbbbbb", last_seen: 10, current: true }), row({ id: "cccccccccccccccc", last_seen: 50 })],
      text,
    );
    const order = [...html.matchAll(/data-session="([a-f0-9]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(["bbbbbbbbbbbbbbbb", "aaaaaaaaaaaaaaaa", "cccccccccccccccc"]);
    expect(html).not.toContain('data-session-close="bbbbbbbbbbbbbbbb"');
    expect(html).toContain('data-session-close="aaaaaaaaaaaaaaaa"');
    expect(html.match(/\[sessions\.thisDevice\]/g)?.length).toBe(1);
    expect(html).toContain("data-sessions-close-others");
  });

  test("alone, there is nothing else to close", () => {
    const html = sessionsPage([row({ current: true })], text);
    expect(html).not.toContain("data-session-close=");
    expect(html).not.toContain("data-sessions-close-others");
  });

  test("a session in use in the last minutes has the green dot; one from hours ago does not", () => {
    const now = Math.floor(Date.now() / 1000);
    expect(sessionsPage([row({ last_seen: now - 30 })], text)).toContain("set-dot--ok");
    expect(sessionsPage([row({ last_seen: now - 3 * 3600 })], text)).not.toContain("set-dot--ok");
  });

  test("what the browser and the network said is written as text, not markup", () => {
    const html = sessionsPage([row({ ip: '<img src=x onerror="1">', user_agent: "<b>" })], text);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b><b>");
  });

  test("a session without an address shows a dash, and its confirmation names it without one", () => {
    const html = sessionsPage([row({ ip: "" })], text);
    expect(html).toContain("\u2066—\u2069");
    expect(html).toContain('data-device="Firefox · Linux"');
    expect(sessionsPage([row({})], text)).toContain('data-device="Firefox · Linux (192.0.2.7)"');
  });

  test("the row is on the profile only when the list could be read", () => {
    expect(profileScreen({ username: "ana", role: "" }, text, null)).not.toContain("/panel/account/sessions");
    expect(profileScreen({ username: "ana", role: "" }, text, [row({ current: true })])).toContain("[sessions.title]");
  });
});

describe("the name of a device", () => {
  test("browser and system, which are names and are not translated", () => {
    expect(deviceName(firefox, text)).toBe("Firefox · Linux");
  });
  test("a description that says nothing is an unknown device, and an unknown browser keeps its system", () => {
    expect(deviceName("", text)).toBe("[sessions.unknownDevice]");
    expect(deviceName("curl/8 (Windows)", text)).toBe("[sessions.unknownBrowser] · Windows");
  });
});
