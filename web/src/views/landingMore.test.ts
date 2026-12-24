import { describe, expect, test } from "bun:test";
import { module, type LandingContext, type LandingModule, type LandingReport } from "./landing";
import { bubble, seeAll, sheetAsk, sheetAttrs, stateStrip } from "./landingParts";
import { sheetHead, sheetRow, sheetTabs } from "./landingSheet";
import { sheetURL } from "../landingSheet";

const text = {
  t: (k: string, p?: Record<string, string>) => (p?.n ? `${k} ${p.n}` : k),
  markup: (k: string, p: Record<string, string>) => `${k} ${p.n}/${p.total}`,
  number: (n: number) => String(n),
  shortDate: () => "a day",
  date: () => "a day",
  month: () => "a month",
  dateTime: () => "when",
  age: () => "1m",
} as never;

const row = (id: string, status: string): LandingReport => ({ public_id: id, title: id, kind: "idea", votes: 1, board: "Atlas", status });
const draw = (m: Partial<LandingModule>, content: unknown, tally?: object, states = {}) =>
  module({ id: "m", ...m } as LandingModule, { instance: {}, content: { m: content }, tallies: tally ? { m: tally } : {}, states } as unknown as LandingContext, text);

describe("the number on a mark", () => {
  test("nothing to count draws no bubble, and past two figures it says there are more", () => {
    expect(bubble(0, "x", text)).toBe("");
    expect(bubble(7, "", text)).toContain(">7<");
    expect(bubble(99, "", text)).toContain(">99<");
    expect(bubble(1200, "Open", text)).toContain(">99+<");
    expect(bubble(1200, "Open", text)).toContain("Open: 1200");
  });
  test("the road: a mark with reports is a button with its bubble, and one without is neither", () => {
    const html = draw({ kind: "roadmap", variant: "path" }, { open: [row("a", "new")], planned: [], in_progress: [], done: [] }, { new: 12, planned: 0, in_progress: 0, done: 0 });
    expect(html.match(/<button[^>]*lp-stop-mark/g)).toHaveLength(1);
    expect(html.match(/lp-bdg/g)).toHaveLength(1);
    expect(html).toContain("landing.seeAll 12");
  });
});

describe("the way to the whole list", () => {
  test("is there only when there is more than what is shown", () => {
    expect(seeAll({ id: "m" }, 3, 3, text)).toBe("");
    expect(seeAll({ id: "m" }, 3, 4, text)).toContain("<button");
    expect(seeAll({ id: "m" }, 3, 4, text, true)).toContain('href="/list/m"');
  });
  test.each(["podium", "chat", "deck", "bubbles", "notes", "door"] as const)("%s has it, and loses it when the operator hides it", (variant) => {
    const tally = { new: 9, planned: 0, in_progress: 0, done: 0 };
    expect(draw({ kind: "reports", show: "latest", variant }, [row("a", "new"), row("b", "new")], tally)).toContain('data-sheet="m"');
    const hidden = draw({ kind: "reports", show: "latest", variant, hide_more: true }, [row("a", "new"), row("b", "new")], tally);
    expect(hidden).not.toContain("lp-see");
    expect(hidden).not.toContain("landing.more");
  });
  test("what is asked survives the page, whatever a project is called", () => {
    const ask = { id: "m", title: `"><img src=x>`, mark: "projects" as const, board: "a/b", from: 1, to: 2, what: "received" as const };
    const html = sheetAttrs(ask);
    expect(html).not.toContain("<img");
    const dataset = Object.fromEntries(
      [...html.matchAll(/data-([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [
        k!.replace(/-(.)/g, (_, c: string) => c.toUpperCase()),
        v!.replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&lt;", "<"),
      ]),
    );
    expect(sheetAsk({ dataset } as unknown as HTMLElement)).toMatchObject(ask);
  });
});

describe("the states over a design", () => {
  test("one that is empty cannot be chosen, and the one chosen says so", () => {
    const html = stateStrip("m", { new: 3, planned: 0, in_progress: 1, done: 0 }, "new", ["new", "planned", "in_progress"], text);
    expect(html.match(/ disabled/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('data-front-state="new" data-front-of="m" aria-pressed="true"');
  });
  test("the line to the rest counts the state chosen", () => {
    const html = draw({ kind: "reports", show: "latest", variant: "podium" }, [row("a", "new")], { new: 4, planned: 9, in_progress: 0, done: 0 }, { m: "new" });
    expect(html).toContain("landing.seeAll 4");
    expect(html).toContain('data-sheet-state="new"');
  });
});

describe("the panel", () => {
  test("only states with something in them are tabs, and one alone is none", () => {
    expect(sheetTabs({ new: 3, planned: 0, in_progress: 0, done: 0 }, "", text)).toBe("");
    const html = sheetTabs({ new: 3, planned: 0, in_progress: 0, done: 2, declined: 1 }, "done", text);
    expect(html.match(/data-sheet-tab=/g)).toHaveLength(4);
    expect(html).toContain(">6<");
  });
  test("one with no name of its own is called after its state", () => {
    expect(sheetHead({ id: "m" }, "planned", 4, text)).toContain(">status.planned<");
    expect(sheetHead({ id: "m", title: "Ours" }, "planned", 4, text)).toContain(">Ours<");
  });
  test("a report is voted where it can be, and nothing a stranger wrote is markup", () => {
    const html = sheetRow({ ...row("a", "new"), title: "<img src=x>", votable: true }, false, text);
    expect(html).toContain('data-lp-vote="a"');
    expect(html).not.toContain("<img");
    expect(sheetRow({ ...row("a", "done"), votable: false }, false, text)).not.toContain("data-lp-vote");
  });
  test("a page of it is asked for with what narrows it and nothing empty", () => {
    expect(sheetURL({ id: "m" }, { state: "", q: "", offset: 0, limit: 20 })).toBe("/api/landing/sheets/m?limit=20");
    expect(sheetURL({ id: "m", board: "a/b", from: 1, to: 2, what: "received" }, { state: "new", offset: 20 })).toBe(
      "/api/landing/sheets/m?board=a%2Fb&from=1&to=2&what=received&state=new&offset=20",
    );
  });
});
