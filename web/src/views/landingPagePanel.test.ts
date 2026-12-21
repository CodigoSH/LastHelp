// The page settings panel: the way a setting of the server is named in a sentence, and the buttons that undo.
import { describe, expect, test } from "bun:test";
import { panel, type PanelContext } from "./landingEditor";

const text = {
  t: (k: string) => (k === "landing.shareImageNoURL" ? "Not shown until LASTHELP_PUBLIC_URL is set." : `[${k}]`),
  number: (n: number) => String(n),
  dateTime: () => "when",
  age: () => "1m",
  date: () => "day",
  shortDate: () => "day",
  month: () => "month",
} as never;

const ctx = (shareReady: boolean): PanelContext =>
  ({ boards: [], content: {}, instance: {}, tab: "content", defaultName: () => "", shareReady, places: [] }) as PanelContext;

const page = (shareReady: boolean, over: Record<string, unknown> = {}) => panel({ page: { ...over } as never }, ctx(shareReady), text);

describe("the page settings", () => {
  test("the name of the server setting in the hint is set in code, not left as bare text", () => {
    expect(page(false)).toContain("<code>LASTHELP_PUBLIC_URL</code>");
  });

  test("a theme's picture holds no button: it is inside one, and the parser would end the card there", () => {
    const cards = page(true).split('role="listitem"').slice(1);
    expect(cards).toHaveLength(10);
    for (const c of cards) expect(c.slice(0, c.indexOf("</button>")).includes("lpe-theme-about")).toBe(true);
    expect(page(true)).toContain("lp-tab");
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
