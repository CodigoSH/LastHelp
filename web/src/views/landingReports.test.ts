// The lists of reports on the front page: every row says which project it is about, whichever list it is in.
import { describe, expect, test } from "bun:test";
import { LANDING_THEMES, themed } from "./landingThemes";
import { themeDrawing } from "./landingThumbs";
import { landingList, listStatuses } from "./landingList";
import { columnCount, module, type LandingBoard, type LandingContext, type LandingModule, type LandingReport } from "./landing";

const text = {
  t: (k: string) => `[${k}]`,
  number: (n: number) => String(n),
  date: () => "a day",
  dateTime: () => "when",
  age: () => "1m",
} as never;

const rows: LandingReport[] = [
  { public_id: "a1", title: "Dark mode", kind: "idea", votes: 31, board: "Atlas", closed_at: 100 },
  { public_id: "b2", title: "Crash on import", kind: "bug", votes: 0, board: "Orbit", closed_at: 90 },
];

/** What the whole list holds, which is more than the rows drawn. */
const NINE = { new: 9, planned: 0, in_progress: 0, done: 0 };

const draw = (show: LandingModule["show"]): string => {
  const m = { id: "m", kind: "reports", show } as LandingModule;
  return module(m, { instance: {}, content: { m: rows }, tallies: { m: NINE } } as unknown as LandingContext, text);
};

describe("the lists of reports on the front page", () => {
  test.each(["most_voted", "recently_done", "latest", "planned"] as const)("%s: each row names its project under the title", (show) => {
    const html = draw(show);
    expect(html).toContain('<span class="brief-project">Atlas</span>');
    expect(html).toContain('<span class="brief-project">Orbit</span>');
  });

  test("the date closes what was resolved and no other list", () => {
    expect(draw("recently_done")).toContain('<span class="when">a day</span>');
    expect(draw("most_voted")).not.toContain('class="when"');
  });

  test("each list ends in the way to all of it, which has an address of its own", () => {
    expect(draw("most_voted")).toContain('<a class="lp-see" href="/list/m"');
    expect(draw("most_voted")).toContain('data-sheet="m">[landing.seeAll]');
  });
});

describe("a list of reports draws what its operator chose", () => {
  const row = { public_id: "a1", title: "Dark mode", kind: "idea", status: "planned", votes: 31, board: "Atlas", closed_at: 100, changed_at: 90 };
  const draw = (over: Partial<LandingModule>) =>
    module({ id: "m", kind: "reports", show: "latest", ...over } as LandingModule, { instance: {}, content: { m: [row] }, tallies: { m: NINE } } as unknown as LandingContext, text);

  test("by itself: a mark of the kind, the project, no state and no day", () => {
    const html = draw({});
    expect(html).toContain("kind-mark");
    expect(html).toContain("brief-project");
    expect(html).not.toContain("status-planned");
    expect(html).not.toContain('class="when"');
  });

  test("the lead is the operator's: votes, the kind, or nothing", () => {
    expect(draw({ lead: "votes" })).toContain('class="score small"');
    expect(draw({ lead: "none" })).toContain("no-lead");
    expect(draw({ lead: "none" })).not.toContain("kind-mark");
    expect(draw({ show: "most_voted", lead: "kind" })).toContain("kind-mark");
  });

  test("the project, the state, the day and the link to the whole list each come and go", () => {
    expect(draw({ hide_project: true })).not.toContain("brief-project");
    expect(draw({ show_status: true })).toContain("status-planned");
    expect(draw({ date: "show" })).toContain('class="when"');
    expect(draw({ show: "recently_done", date: "hide" })).not.toContain('class="when"');
    expect(draw({ hide_more: true })).not.toContain("lp-more");
    expect(draw({})).toContain("lp-more");
  });

  test("an icon the operator picked replaces the module's own, and a compact list says so", () => {
    expect(draw({ icon: "bug" })).not.toBe(draw({}));
    expect(draw({ density: "compact" })).toContain("dense-compact");
    expect(draw({})).not.toContain("dense-");
  });
});

describe("a list of projects that holds more than it shows", () => {
  const board = (org: string, slug: string, total: number) =>
    ({ org, org_name: org, slug, name: slug, accepts_bugs: true, accepts_ideas: true, org_total: total }) as LandingBoard;
  const draw = (over: Partial<LandingModule>, rows: LandingBoard[]) => module({ id: "w", kind: "boards", ...over } as LandingModule, { instance: {}, content: { w: rows } } as unknown as LandingContext, text);

  test("under an organisation with more than what is shown, and nowhere else, is the way to all of its own", () => {
    const html = draw({}, [board("a", "x", 9), board("a", "y", 9), board("b", "z", 1)]);
    expect(html).toContain('href="/list/w"');
    expect(html).toContain('data-sheet-board="a"');
    expect(html.match(/lp-more/g)?.length).toBe(1);
  });
  test("says nothing when everything is shown or the link was turned off", () => {
    expect(draw({}, [board("a", "x", 1)])).not.toContain("lp-more");
    expect(draw({ hide_more: true }, [board("a", "x", 9)])).not.toContain("lp-more");
  });
});

describe("the page a list opens onto", () => {
  const projects = [
    { org: "acme", slug: "atlas", name: "Atlas" },
    { org: "acme", slug: "orbit", name: "Orbit" },
  ];
  const groups = [
    { ...projects[0]!, total: 9, items: [{ ...rows[0]!, status: "planned", changed_at: 100 }] },
    { ...projects[1]!, total: 1, items: [{ ...rows[1]!, status: "closed", changed_at: 90 }] },
  ];
  const view = (over: Partial<Parameters<typeof landingList>[0]> = {}) =>
    landingList(
      { show: "recently_done", sort: "new", projects, groups, total: 10, query: "", board: "", kind: "", status: "", ...over },
      text,
    );

  test("a column for each project, with its count and its rows' state", () => {
    const html = view();
    expect(html.match(/class="bd-box"/g)?.length).toBe(2);
    expect(html).toContain('data-ll-group="acme/orbit"');
    expect(html).toContain("status-planned");
    expect(html).toContain('data-fb-value="acme/orbit"');
  });

  test("a column asks for more only while it holds more than it shows", () => {
    const html = view();
    expect(html).toContain('data-ll-more="acme/atlas"');
    expect(html).not.toContain('data-ll-more="acme/orbit"');
  });

  test("a list of ideas has no choice of kind, and what narrows the list is said", () => {
    expect(view({ show: "most_voted" })).not.toContain("fb-seg");
    expect(view()).toContain("fb-seg");
    const html = view({ board: "acme/atlas", query: "dark", status: "done" });
    for (const what of ["board", "status", "q"]) expect(html).toContain(`data-fb-undo="${what}"`);
  });

  test("with one project there is no project to choose", () => {
    expect(view({ projects: [projects[0]!], groups: [groups[0]!] })).not.toContain('data-fb-group="board"');
    expect(view()).toContain('data-fb-value="acme/orbit"');
  });

  test("a single emoji is not a search, and does not say it is", () => {
    expect(view({ query: "🔥" })).not.toContain('data-fb-undo="q"');
    expect(view({ query: "🔥🔥" })).toContain('data-fb-undo="q"');
  });

  test("a list the operator narrowed to one kind has no kind to choose", () => {
    expect(view({ type: "bug" })).not.toContain("fb-seg");
  });

  test("only the states a list can hold are offered", () => {
    expect(listStatuses("recently_done")).toEqual(["done", "closed"]);
    expect(listStatuses("planned")).toEqual([]);
    expect(listStatuses("most_voted")).not.toContain("closed");
  });

  test("says nothing matches instead of drawing empty columns", () => {
    const html = view({ groups: [], total: 0 });
    expect(html).toContain("[review.nothingMatches]");
    expect(html).not.toContain("bd-box");
  });
});

describe("the ready-made fronts", () => {
  test("each is a whole page the server would accept: unique ids, columns that match their layout", () => {
    for (const theme of LANDING_THEMES) {
      const bands = theme.bands();
      const ids = bands.flatMap((b) => [b.id, ...b.cells.flat().map((m) => m.id)]);
      expect(new Set(ids).size).toBe(ids.length);
      for (const b of bands) expect(b.cells.length).toBe(columnCount(b.columns));
    }
  });
  test("no two of them are the same page: each differs in its look, its dress and its arrangement", () => {
    const seen = new Set<string>();
    for (const theme of LANDING_THEMES) {
      const key = JSON.stringify([theme.dress, theme.bands().map((b) => [b.columns, b.cells.map((c) => c.map((m) => m.variant ?? m.kind))])]);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    expect(LANDING_THEMES).toHaveLength(12);
  });
  test("applying one keeps the operator's own words and leaves nothing of the last one's dress", () => {
    const ring = LANDING_THEMES.find((t) => t.id === "ring")!;
    const made = themed(ring, { title: "Mine", footer_text: "x", accent: "#112233", look: "podium", frame: "split", side: "end", font: "serif", backdrop: "paper" });
    expect(made.settings).toEqual({ title: "Mine", footer_text: "x", accent: "#112233", look: "ring", cards: "raised", radius: "round", titles: "headline", backdrop: "mesh" });
  });
  test("the first of them is the page every installation starts with, which the server describes too", async () => {
    const kept = await Bun.file(new URL("../../../internal/core/landing/testdata/default.json", import.meta.url)).json();
    expect(themed(LANDING_THEMES[0]!, {})).toEqual(kept);
  });
  test("each is drawn as itself, and none of the drawings says a word", () => {
    const drawings = LANDING_THEMES.map((t) => themeDrawing(t.id!));
    expect(new Set(drawings).size).toBe(12);
    for (const d of drawings) {
      expect(d).not.toContain("<text");
      expect(d.replace(/<[^>]*>/g, "").trim()).toBe("");
      expect(d).not.toContain("NaN");
    }
  });
});

describe("a module's own dressing", () => {
  const draw = (over: Partial<LandingModule>) =>
    module({ id: "m", kind: "text", ...over } as LandingModule, { instance: {}, content: {} } as unknown as LandingContext, text);

  test("the closed choices become the classes the stylesheet answers to", () => {
    const html = draw({ border: "thick", border_style: "dashed", corners: "round", shadow: "soft", padding: "roomy", text_size: "large", text_weight: "bold" });
    for (const c of ["mb-thick", "mbs-dashed", "mr-round", "msh-soft", "mp-roomy", "mts-large", "mtw-bold"]) expect(html).toContain(c);
  });
  test("a colour is a class named for its digits; anything that is not six hex digits is dropped", () => {
    expect(draw({ fill: "#1A73E8", ink: "#000000", border_color: "#ff0000" })).toContain("mf-1a73e8 mi-000000");
    const hostile = draw({ fill: "red;} body{display:none", ink: "#fff", border_color: "url(x)", border: "x y" as never });
    expect(hostile).not.toContain("mf-");
    expect(hostile).not.toContain("mi-");
    expect(hostile).not.toContain("mbc-");
    expect(hostile).not.toContain("mb-x");
  });
  test("a module with none of it carries none of it", () => {
    expect(draw({})).not.toMatch(/\b(mb|mr|msh|mp|mts|mtw|mf|mi|mbc)-/);
  });
});
