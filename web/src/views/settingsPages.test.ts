import { describe, expect, test } from "bun:test";
import {
  aboutScreen,
  backupScreen,
  notificationsScreen,
  passkeyRows,
  peopleScreen,
  personScreen,
  personalizationScreen,
  profileScreen,
  twoStepIdle,
  twoStepRows,
  type Text,
} from "./templates";

const text = {
  t: (key: string, p?: Record<string, unknown>) => (p ? `[${key} ${Object.values(p).join(" ")}]` : `[${key}]`),
  number: (n: number) => String(n),
  date: () => "d",
  dateTime: () => "dt",
  bytes: (n: number) => `${n} B`,
  since: () => "s",
} as unknown as Text;

const me = { username: "ana", role: "Admin" };
const facts = {
  version: "v1",
  started_at: 1,
  uptime_seconds: 5,
  host: { cpu_percent: 37, cores: 4, mem_used_bytes: 60, mem_total_bytes: 100 },
  disk_free_bytes: 43,
  disk_total_bytes: 100,
};
const boxes = (html: string) => [...html.matchAll(/<section class="bento-card set-box"><h2>([^<]*)</g)].map((m) => m[1]);
const headAct = (html: string) => html.match(/<div class="set-head__act">([\s\S]*?)<\/header>/)?.[1] ?? "";

describe("every option of the preferences is a page, not a window", () => {
  test("Info holds the server's facts, with no page of their own", () => {
    const html = aboutScreen(facts as never, [], text);
    expect(boxes(html)).toEqual(["[shell.groupSystem]", "[about.machine]", "[about.install]"]);
    expect(html.match(/class="about-kpi[ "]/g)).toHaveLength(4);
    expect(html).toContain('<dl class="about-facts">');
    expect(html).toContain("data-copy-support");
    expect(html).not.toContain("<dialog");
  });

  test("a new account is added under the list", () => {
    const html = peopleScreen([{ id: 1, username: "ana", admin: true, grants: [] } as never], [["en", "English"]], text, "ana");
    expect(html).toContain('<em class="set-tag">[people.you]</em>');
    expect(boxes(html)).toEqual(["[shell.people]", "[people.add]"]);
    expect(html).toContain('class="person-form"');
    expect(html).not.toContain("/panel/people/new");
  });
});

describe("the account's pages are laid out as their subject asks", () => {
  test("the picture is changed and removed from the head, inside the frame", () => {
    const html = profileScreen({ ...me, avatar: "data:image/png;base64,x" }, text);
    expect(html).toContain("set-head__frame");
    expect(headAct(html)).toContain("data-pick-avatar");
    expect(headAct(html)).toContain("data-clear-avatar");
  });

  test("the profile is one page: the name, the password, the ways in and the devices", () => {
    const row = { id: "a", current: true, last_seen: 1, user_agent: "", ip: "192.0.2.1" };
    const html = profileScreen(me, text, [row], twoStepIdle, { canAdd: true, items: [] });
    expect(boxes(html)).toEqual(["[profile.boxAccount]", "[profile.password]", "[profile.boxAccess]", "[sessions.boxDevices]"]);
    expect(html).toContain("set-fields--three");
    expect(html).toContain('<em class="set-tag">[sessions.thisDevice]</em>');
  });

  test("the second step is one row, and what turning it on needs comes under it", () => {
    expect(twoStepRows(twoStepIdle, text)).toContain('data-two-step="start"');
    expect(twoStepRows(twoStepIdle, text)).not.toContain("two-step-code");
    const on = twoStepRows({ ...twoStepIdle, enabled: true, recoveryLeft: 8 }, text);
    expect(on).toContain('data-two-step="new-codes"');
    expect(on).toContain('data-two-step="off"');
    const setup = twoStepRows({ ...twoStepIdle, step: "setup", secret: "ABCD", qr: "<svg></svg>" }, text);
    expect(setup).toContain("two-step-code");
    expect(setup).not.toContain('data-two-step="start"');
  });

  test("a passkey is added from its row, which says why when it cannot be", () => {
    expect(passkeyRows({ canAdd: true, items: [] }, text)).toContain("data-add-passkey>");
    const plain = passkeyRows({ canAdd: false, items: [] }, text);
    expect(plain).toContain("data-add-passkey disabled");
    expect(plain).toContain("[passkey.needHttps]");
  });
});

describe("the server's pages", () => {
  test("the channels are listed on Notifications, with the next one filled in under them", () => {
    const server = { channels: [{ id: 7, kind: "ntfy" }], updates: false };
    const html = notificationsScreen(server, null, text);
    expect(html).toContain('href="/panel/notifications/channel/7"');
    expect(boxes(html)).toEqual(["[notifications.serverChannels]", "[notifications.tellOf]"]);
    expect(html).toContain("data-channel-test");
    const saved = notificationsScreen(server, null, text, "7");
    expect(headAct(saved)).toContain("data-channel-test");
    expect(boxes(saved)).toEqual(["[channels.connection]"]);
  });

  test("the panel's name is a box with its button beside it, and the logo is in the head", () => {
    const html = personalizationScreen({ name: "Acme", logo: "", accent: "" }, text);
    expect(headAct(html)).toContain("data-pick-logo");
    expect(html).toContain("set-head__logo");
    expect(html).toContain("set-form");
  });

  test("backups are one page: create, restore and what the copy carries", () => {
    const html = backupScreen(text, { database_bytes: 9, contents: { accounts: 3, projects: 4, reports: 12, images: 8 } });
    expect(boxes(html)).toEqual(["[backups.take]", "[backups.restore]", "[backups.contents]"]);
    expect(html).toContain("backup-create");
    expect(html).toContain("data-pick-restore");
    expect(html).not.toContain("/panel/backups/");
    // A server that could not count says nothing, rather than zero.
    expect(boxes(backupScreen(text))).toEqual(["[backups.take]", "[backups.restore]"]);
  });

  test("an account is its fields in a row and its roles", () => {
    const html = personScreen({ id: 2, username: "bo", grants: [] } as never, [], text);
    expect(boxes(html)).toEqual(["[profile.boxAccount]", "[people.roles]"]);
    expect(html).toContain("set-fields");
    expect(html).toContain("data-delete-person");
  });
});
