import { describe, expect, test } from "bun:test";
import {
  aboutScreen,
  backupScreen,
  needsScreen,
  notificationsScreen,
  passkeysPage,
  peopleScreen,
  personNewScreen,
  personScreen,
  personalizationScreen,
  profileScreen,
  serverScreen,
  twoStepIdle,
  twoStepPage,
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
  test("Info leads to the server's facts and to what needs you", () => {
    const html = aboutScreen(facts as never, [], text);
    expect(html).toContain('href="/panel/about/server"');
    expect(html).toContain('href="/panel/about/needs"');
    expect(html).not.toContain("<dialog");
  });

  test("the server's facts are figures and two columns, with the copy in the head", () => {
    const html = serverScreen(facts as never, text);
    expect(boxes(html)).toEqual(["[about.machine]", "[about.install]"]);
    expect(html.match(/class="about-kpi[ "]/g)).toHaveLength(4);
    expect(html).toContain('<dl class="about-facts">');
    expect(headAct(html)).toContain("data-copy-support");
    expect(html).toContain('class="set-back" href="/panel/about"');
  });

  test("what needs you is its own page, also with nothing to say", () => {
    const html = needsScreen([], text);
    expect(html).toContain("[about.nothing]");
    expect(html).toContain('class="set-back" href="/panel/about"');
  });

  test("a new account is added on its own page", () => {
    const list = peopleScreen([{ id: 1, username: "ana", admin: true, grants: [] } as never], text, "ana");
    expect(headAct(list)).toContain('href="/panel/people/new"');
    expect(list).toContain('<em class="set-tag">[people.you]</em>');
    const page = personNewScreen([["en", "English"]], text);
    expect(boxes(page)).toEqual(["[profile.boxAccount]"]);
    expect(page).toContain("set-fields--three");
    expect(page).toContain("set-foot");
    expect(page).not.toContain("<dialog");
  });
});

describe("the account's pages are laid out as their subject asks", () => {
  test("the picture is changed and removed from the head, inside the frame", () => {
    const html = profileScreen({ ...me, avatar: "data:image/png;base64,x" }, text);
    expect(html).toContain("set-head__frame");
    expect(headAct(html)).toContain("data-pick-avatar");
    expect(headAct(html)).toContain("data-clear-avatar");
    const name = profileScreen(me, text, null, null, null, "name");
    expect(name).not.toContain("data-pick-avatar");
    expect(name).toContain("set-form");
    expect(boxes(name)).toEqual(["[profile.boxName]"]);
  });

  test("the password is three boxes in a row over the button that changes it", () => {
    const html = profileScreen(me, text, null, null, null, "password");
    expect(html).toContain("set-fields--three");
    expect(html).toContain("set-foot");
  });

  test("the second step is turned on from the head, with no box around one sentence", () => {
    const html = twoStepPage(twoStepIdle, text);
    expect(headAct(html)).toContain('data-two-step="start"');
    expect(boxes(html)).toEqual([]);
    expect(boxes(twoStepPage({ ...twoStepIdle, enabled: true, recoveryLeft: 8 }, text))).toEqual(["[profile.boxAccess]"]);
  });

  test("passkeys are added from the head", () => {
    const html = passkeysPage({ canAdd: true, items: [] }, text);
    expect(headAct(html)).toContain("data-add-passkey");
    expect(boxes(html)).toEqual([]);
  });

  test("each device signed in is a row", () => {
    const row = { id: "a", current: true, last_seen: 1, user_agent: "", ip: "192.0.2.1" };
    const html = profileScreen(me, text, [row], null, null, "sessions");
    expect(boxes(html)).toEqual(["[sessions.boxDevices]"]);
    expect(html).toContain('<em class="set-tag">[sessions.thisDevice]</em>');
  });
});

describe("the server's pages", () => {
  test("the channels are listed on Notifications itself and tried from the head", () => {
    const server = { channels: [{ id: 7, kind: "ntfy" }], updates: false };
    const html = notificationsScreen(server, null, text);
    expect(html).toContain('href="/panel/notifications/channel/7"');
    expect(headAct(html)).toContain('href="/panel/notifications/channel/new"');
    const page = notificationsScreen(server, null, text, "new");
    expect(headAct(page)).toContain("data-channel-test");
    expect(boxes(page)).toEqual(["[channels.connection]"]);
    expect(page).toContain("set-foot");
  });

  test("the panel's name has one box with its button beside it, and the logo is in the head", () => {
    const html = personalizationScreen({ name: "Acme", logo: "", accent: "" }, text);
    expect(headAct(html)).toContain("data-pick-logo");
    expect(html).toContain("set-head__logo");
    const page = personalizationScreen({ name: "Acme", logo: "", accent: "" }, text, "name");
    expect(boxes(page)).toEqual(["[profile.boxName]"]);
    expect(page).toContain("set-form");
  });

  test("backups are two rows, each with its page", () => {
    const html = backupScreen(text);
    expect(html).toContain('href="/panel/backups/save"');
    expect(html).toContain('href="/panel/backups/restore"');
    expect(headAct(backupScreen(text, "save"))).toContain("data-backup");
    expect(headAct(backupScreen(text, "restore"))).toContain("data-pick-restore");
  });

  test("an account is its fields in a row and its roles", () => {
    const html = personScreen({ id: 2, username: "bo", grants: [] } as never, [], text);
    expect(boxes(html)).toEqual(["[profile.boxAccount]", "[people.roles]"]);
    expect(html).toContain("set-fields");
    expect(html).toContain("data-delete-person");
  });
});
