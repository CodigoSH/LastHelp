// The page settings panel: the way a setting of the server is named in a sentence, and the buttons that undo.
import { describe, expect, test } from "bun:test";
import type { LandingModule } from "./landing";
import { panel, type PanelContext, type PanelTab } from "./landingEditor";
import { designDrawing, designsOf } from "./landingThumbs";

const text = {
  t: (k: string) => (k === "landing.shareImageNoURL" ? "Not shown until LASTHELP_PUBLIC_URL is set." : `[${k}]`),
  number: (n: number) => String(n),
  dateTime: () => "when",
  age: () => "1m",
  date: () => "day",
  shortDate: () => "day",
  month: () => "month",
} as never;

const ctx = (shareReady: boolean, tab: PanelTab = "page", open = new Map<string, boolean>()): PanelContext => ({
  boards: [],
  instance: {},
  tab,
  open,
  defaultWords: () => ({ name: "", line: "" }),
  shareReady,
  places: [],
});

const page = (shareReady: boolean, over: Record<string, unknown> = {}, tab: PanelTab = "page") => panel({ page: { ...over } as never }, ctx(shareReady, tab), text);

describe("the page settings", () => {
  test("the name of the server setting in the hint is set in code, not left as bare text", () => {
    expect(page(false)).toContain("<code>LASTHELP_PUBLIC_URL</code>");
  });

  test("a theme is one button with its drawing and its name, and the one the page started from is marked", () => {
    const cards = page(true, { look: "podium" }, "themes").split('role="listitem"').slice(1);
    expect(cards).toHaveLength(12);
    for (const c of cards) {
      expect(c.match(/<button/g)).toHaveLength(1);
      expect(c).toContain("<svg");
    }
    expect(cards.filter((c) => c.includes('aria-pressed="true"'))).toHaveLength(1);
  });

  test("with an address configured the hint does not mention the setting", () => {
    expect(page(true)).not.toContain("<code>");
  });

  test("the buttons that remove or restore are the outlined kind, not a block of red", () => {
    const html = page(true, { share_image: "/x.png" });
    expect(html).toContain('class="button ghost small danger" data-act="drop-share"');
    expect(html).toContain('class="button ghost small danger" data-act="restore"');
  });
});

describe("the options of a module", () => {
  const module = (m: Partial<LandingModule>, tab: PanelTab, open?: Map<string, boolean>, layout = "") =>
    panel({ module: { id: "m", ...m } as LandingModule, layout }, ctx(true, tab, open), text);

  test("every design a kind offers is drawn and named", () => {
    for (const kind of ["heading", "boards", "reports", "roadmap", "statistics", "links"] as const) {
      const html = module({ kind }, "design");
      expect(html.match(/data-set="variant"/g)).toHaveLength(designsOf(kind).length);
      for (const d of designsOf(kind)) expect(designDrawing(kind, d)).toContain("class=");
    }
  });
  test("a kind with one design only has no tab for choosing it", () => {
    expect(module({ kind: "search" }, "content")).not.toContain('data-tab="design"');
    expect(module({ kind: "calendar" }, "content")).not.toContain('data-tab="design"');
    expect(module({ kind: "reports" }, "content")).toContain('data-tab="design"');
  });
  test("a tab the module does not have falls back to its content", () => {
    expect(module({ kind: "search" }, "design")).toContain("[landing.aboutSearch]");
  });
  test("a design is asked only what it reads", () => {
    expect(module({ kind: "reports", variant: "door" }, "design")).not.toContain('data-bind="lead"');
    expect(module({ kind: "reports" }, "design")).toContain('data-bind="lead"');
    expect(module({ kind: "reports", variant: "door" }, "content")).toContain('data-bind="about"');
    expect(module({ kind: "reports" }, "content")).not.toContain('data-bind="about"');
  });
  test("a box stays as the operator left it", () => {
    expect(module({ kind: "text" }, "style")).toMatch(/data-box="style-box" open/);
    expect(module({ kind: "text" }, "style", new Map([["style-box", false]]))).not.toMatch(/data-box="style-box" open/);
  });
  test("a closed box that holds a choice of the operator's says so", () => {
    const border = (html: string) => html.slice(html.indexOf('data-box="style-border"'), html.indexOf('data-box="style-text"'));
    expect(border(module({ kind: "text" }, "style"))).not.toContain("lpe-changed");
    expect(border(module({ kind: "text", border: "thick" }, "style"))).toContain("lpe-changed");
  });
});
