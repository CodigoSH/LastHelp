import { aboutTitle, updateZone } from "./templates";
import { describe, expect, test } from "bun:test";
import { modal } from "./modal";
import { headHtml } from "./pageParts";
import {
  aboutScreen,
  antiabuseScreen,
  appearanceScreen,
  backupScreen,
  notificationsScreen,
  peopleScreen,
  personalizationScreen,
  profileScreen,
  type Text,
} from "./templates";

const text = {
  t: (key: string, p?: Record<string, unknown>) => (p ? `[${key} ${Object.values(p).join(" ")}]` : `[${key}]`),
  number: (n: number) => String(n),
  date: () => "d",
  dateTime: () => "dt",
  bytes: (n: number) => String(n),
  since: () => "s",
} as unknown as Text;

const boxes = (html: string) => [...html.matchAll(/<section class="bento-card set-box"><h2>([^<]*)</g)].map((m) => m[1]);

describe("the panel's pages", () => {
  test("the profile is split into the account and its access, and the head counts the sessions", () => {
    const html = profileScreen({ username: "ana", role: "Admin" }, text, [{} as never], null, null);
    expect(boxes(html)).toEqual(["[profile.boxAccount]", "[profile.boxAccess]"]);
    expect(html).toContain("data-pick-avatar");
    expect(html).toContain('data-tone="ok"');
    expect(html).toContain("Admin · [sessions.count 1]");
  });

  test("the theme is chosen from pictures of it, under a head that names it", () => {
    const html = appearanceScreen([{ code: "en", name: "English" }], "en", "dark", text);
    expect(boxes(html)).toEqual(["[shell.theme]", "[shell.language]"]);
    expect(html).toContain("[appearance.themeNow [shell.themeDark]]");
    expect(html.match(/class="theme-thumb/g)).toHaveLength(3);
  });

  test("notifications count the channels and add one from the head", () => {
    const html = notificationsScreen({ channels: [], updates: false }, null, text);
    expect(html).toContain("<h1>[channels.count 0]</h1>");
    expect(html).toContain('data-tone="warn"');
    expect(html).toContain('href="/panel/notifications/channel/new"');
    expect(html).toContain("[channels.first]");
  });

  test("personalization is rows: the name has its own page and the colour is picked in the row", () => {
    const html = personalizationScreen({ name: "Acme", logo: "", accent: "" }, text);
    expect(html).toContain("<h1>Acme</h1>");
    expect(html).toContain('href="/panel/personalization/name"');
    expect(html).toContain("data-accent-row");
    expect(html).not.toContain("<form");
    const page = personalizationScreen({ name: "Acme", logo: "", accent: "" }, text, "name");
    expect(page).toContain('class="instance-settings"');
  });

  test("the lists say how many they hold", () => {
    const people = peopleScreen(
      [
        { id: 1, username: "a", admin: true, grants: [] } as never,
        { id: 2, username: "b", admin: false, grants: [] } as never,
      ],
      text,
    );
    expect(people).toContain("<h1>[people.count 2]</h1>");
    expect(people).toContain("[people.byKind 1 1]");
    const words = antiabuseScreen({ words: [], layers: [{ count: 3, repo_name: "r", org_name: "o", layer: "l" }], max_words: 5, max_length: 9 } as never, text);
    expect(words).toContain("<h1>[antiabuse.count 0]</h1>");
    expect(words).toContain('href="/panel/antiabuse/words"');
    expect(backupScreen(text).match(/data-backup/g)).toHaveLength(2);
  });

  test("Info is a card across, one box about this server and the links", () => {
    const facts = { version: "v1", host: { cpu_percent: 37, cores: 4, mem_used_bytes: 60, mem_total_bytes: 100 }, disk_free_bytes: 43, disk_total_bytes: 100 };
    const html = aboutScreen(facts as never, [], text);
    expect(boxes(html)).toEqual(["[shell.groupSystem]"]);
    expect(html).toContain("[about.cpu]: 37 % · [about.hostMemory]: 60 % · [about.diskLabel]: 57 %");
    expect(html).toContain('data-open-modal="server-modal"');
  });

  test("a form dialog has one action, and the cross is the way out", () => {
    const html = modal({ id: "x", title: "t", body: "", submit: "go", formClass: "f" }, text);
    expect(html).not.toContain("[action.cancel]");
    expect(html.match(/data-close/g)).toHaveLength(1);
  });

  test("a head's state is said with its tone", () => {
    expect(headHtml({ title: "t", note: "n", tone: "warn" })).toContain('data-tone="warn"');
  });
});

describe("a newer release, on Info", () => {
  const t = { t: (k: string, v?: Record<string, unknown>) => `[${k}${v ? " " + Object.values(v).join(" ") : ""}]`, number: String } as never;
  const found = { current: "v2.0.0", latest: "v2.0.1", available: true };

  test("the card is headed by the release that waits, over the one you have", () => {
    expect(aboutTitle("v2.0.0", found, t)).toContain("[about.ready v2.0.1]");
    expect(updateZone(found, t)).toContain("[about.youHave v2.0.0]");
  });

  test("and by the running one otherwise", () => {
    expect(aboutTitle("v2.0.0", null, t)).toContain('class="about-version">v2.0.0<');
  });
});
