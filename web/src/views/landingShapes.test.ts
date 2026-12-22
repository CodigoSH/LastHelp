// The shapes a page can have, and the designs that are more than the usual rows dressed otherwise.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { BAND_HEIGHT, headingWords, landingPage, module, rowHeight, rowOf, type LandingContext, type LandingModule, type LandingPage, type LandingReport } from "./landing";

const text = {
  t: (k: string, v?: Record<string, string>) => (v ? `[${k} ${Object.values(v).join(" ")}]` : `[${k}]`),
  number: (n: number) => String(n),
  date: (n: number) => `date-${n}`,
  shortDate: (n: number) => `short-${n}`,
  month: (n: number) => `month-${Math.floor(n / 100)}`,
  age: () => "1m",
  markup: (k: string) => k,
  dateTime: () => "when",
} as never;

const report = (over: Partial<LandingReport>): LandingReport =>
  ({ public_id: "a", title: "One", kind: "idea", votes: 3, board: "Atlas", status: "done", ...over }) as LandingReport;
const context = (content: Record<string, unknown>, over: Partial<LandingContext> = {}): LandingContext =>
  ({ instance: { name: "Acme" }, content, editing: false, ...over }) as unknown as LandingContext;
const page = (over: Partial<LandingPage>): LandingPage => ({ settings: {}, bands: [], ...over }) as LandingPage;
const words = (id: string): LandingModule => ({ id, kind: "text", title: id }) as LandingModule;

describe("the shape of a page", () => {
  const two = [
    { id: "a", columns: "1", cells: [[words("first")]] },
    { id: "b", columns: "1", cells: [[words("second")]] },
  ] as LandingPage["bands"];

  test("a page with a side holds its first section there and the rest beside it", () => {
    const html = landingPage(page({ settings: { frame: "sidebar", side: "end" }, bands: two }), context({}), text);
    expect(html).toContain("frame-sidebar side-end");
    const side = html.slice(html.indexOf("lp-side"), html.indexOf("lp-main"));
    expect(side).toContain('data-band="a"');
    expect(side).not.toContain('data-band="b"');
  });

  test("with one section there is nothing to put beside it, so it is an ordinary page", () => {
    expect(landingPage(page({ settings: { frame: "split" }, bands: two.slice(0, 1) }), context({}), text)).not.toContain("lp-frame");
  });

  test("a section in tabs shows one module and names them all; in the editor, the one being edited", () => {
    const tabs = [{ id: "t", columns: "tabs", cells: [[words("first"), words("second")]] }] as LandingPage["bands"];
    const html = landingPage(page({ bands: tabs }), context({}), text);
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toMatch(/data-module="second" hidden/);
    expect(html).not.toMatch(/data-module="first" hidden/);
    const editing = landingPage(page({ bands: tabs }), context({}, { editing: true, selected: "second" }), text);
    expect(editing).toMatch(/data-module="first" hidden/);
  });
});

describe("the height of a section", () => {
  const draw = (height: number | undefined, editing = false) =>
    landingPage(page({ bands: [{ id: "a", columns: "1", spacing: "airy", height, cells: [[words("one")]] }] as LandingPage["bands"] }), context({}, { editing }), text);

  test("one set by hand takes the place of the spacing; one out of range is ignored", () => {
    expect(draw(480)).toContain("set-height tall-480");
    expect(draw(480)).not.toContain("space-airy");
    for (const no of [undefined, 0, BAND_HEIGHT.min - 1, BAND_HEIGHT.max + 1, 480.5]) expect(draw(no)).toContain("space-airy");
  });

  test("its edge can be pulled in the editor, and a visitor is not given it", () => {
    expect(draw(480, true)).toContain('aria-valuenow="480"');
    expect(draw(480)).not.toContain("data-height");
  });

  test("the server holds the same two ends", () => {
    const go = readFileSync(new URL("../../../internal/core/landing/landing.go", import.meta.url), "utf8");
    expect(go).toContain(`minHeight = ${BAND_HEIGHT.min}\n`);
    expect(go).toContain(`maxHeight = ${BAND_HEIGHT.max}\n`);
  });
});

describe("the same list in every column", () => {
  const list = (id: string, over: Partial<LandingModule> = {}) => ({ id, kind: "reports", variant: "door", ...over }) as LandingModule;
  const draw = (cells: LandingModule[][]) => landingPage(page({ bands: [{ id: "a", columns: "1-1", cells }] as LandingPage["bands"] }), context({}), text);

  test("shares its lines, so every report is level with the one beside it", () => {
    expect(draw([[list("a")], [list("b")]])).toContain("lp-cols cols-1-1 lined");
  });

  test("two different modules, two designs or two in one column do not", () => {
    for (const cells of [[[list("a")], [words("b")]], [[list("a")], [list("b", { variant: "ranked" })]], [[list("a"), list("c")], [list("b")]], [[list("a")], []]])
      expect(draw(cells)).not.toContain("lined");
  });
});

describe("a link to a place of the page", () => {
  const boards = { id: "where", kind: "boards" } as LandingModule;
  const links = (list: LandingModule["links"]) => ({ id: "l", kind: "links", variant: "cards", links: list }) as LandingModule;
  const draw = (list: LandingModule["links"], rows: unknown[], extra: LandingModule[] = [boards]) => {
    const p = page({ bands: [{ id: "a", columns: "1", cells: [[...extra, links(list)]] }] as LandingPage["bands"] });
    return landingPage(p, context({ where: rows }), text);
  };

  test("a report starts at the form when there is one project, and at the list when there are more", () => {
    const one = { org: "acme", slug: "atlas", name: "Atlas", org_total: 1 };
    expect(draw([{ label: "", to: "bug" }], [one])).toContain('href="/acme/atlas/new"');
    const two = draw([{ label: "", to: "bug" }], [one, { ...one, slug: "orbit" }]);
    expect(two).toContain('data-goto="where"');
    expect(two).toContain("[landing.reportBug]");
  });

  test("one that has nowhere to go is not drawn for a visitor", () => {
    expect(draw([{ label: "x", to: "section", scope: "gone" }], [])).not.toContain("lp-act-icon");
    expect(draw([{ label: "", to: "idea" }], [], [])).not.toContain("lp-act-icon");
  });
});

describe("the newer designs", () => {
  const list = (variant: string, rows: LandingReport[]) =>
    module({ id: "r", kind: "reports", show: "recently_done", variant } as LandingModule, context({ r: rows }), text);

  test("by month, each month is named once however many it holds", () => {
    const html = list("axis", [report({ closed_at: 250 }), report({ closed_at: 210 }), report({ closed_at: 120 })]);
    expect(html.match(/<h4>month-2<\/h4>/g)).toHaveLength(1);
    expect(html.match(/<section class="lp-time-month"/g)).toHaveLength(2);
  });

  test("the first report is told in full and what it says is escaped", () => {
    const html = list("featured", [report({ excerpt: "<b>x</b>" }), report({ title: "Two" })]);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("lp-rows");
  });

  test("progress is drawn to the numbers and says them, with no inline style", () => {
    const standing = { new: 1, planned: 0, in_progress: 1, done: 2 };
    const html = module({ id: "b", kind: "boards", variant: "progress" } as LandingModule, context({ b: [{ org: "a", slug: "b", name: "B", standing }] }), text);
    expect(html).toContain('class="st-done" x="0.00" y="0" width="50.00"');
    expect(html).toContain("[landing.percentDone 50]");
    expect(html).not.toContain("style=");
  });

  test("a project with no reports is at nothing, not at a division by it", () => {
    const html = module({ id: "b", kind: "boards", variant: "progress" } as LandingModule, context({ b: [{ org: "a", slug: "b", name: "B" }] }), text);
    expect(html).toContain("[landing.percentDone 0]");
    expect(html).not.toContain("NaN");
  });

  test("the project chosen is the one marked, and the rest of the choice leads to the others", () => {
    const rows = [{ org: "a", slug: "b", name: "B" }, { org: "a", slug: "c", name: "C" }];
    const html = module({ id: "b", kind: "boards", variant: "filter" } as LandingModule, context({ b: rows }, { project: "a/c" }), text);
    expect(html).toContain('class="lp-chip on" href="/?project=a/c" aria-current="true"');
    expect(html).toContain('class="lp-chip" href="/"');
  });
});

test("a theme's heading says its own words, and any other says the installation's name", () => {
  expect(headingWords({ id: "heading-deck" }, { name: "Acme" }, text).title).toContain("landing.sayDeck");
  expect(headingWords({ id: "heading" }, { name: "Acme" }, text)).toEqual({ title: "Acme", subtitle: "[app.tagline]" });
});

test("a module is as tall as the tallest asked for in its row", () => {
  const cell = (...ids: Array<[string, number?]>) => ids.map(([id, height]) => ({ id, kind: "text" as const, height }));
  const two = { id: "b", columns: "1-1" as const, cells: [cell(["a", 320], ["c"]), cell(["d"], ["e", 200])] };
  expect(rowOf(two, "d").map((m) => m.id)).toEqual(["a", "d"]);
  expect(rowHeight(rowOf(two, "d"))).toBe(320);
  expect(rowHeight(rowOf(two, "c"))).toBe(200);
  expect(rowOf({ ...two, columns: "mosaic", cells: [two.cells[0]!] }, "c").map((m) => m.id)).toEqual(["c"]);
  expect(rowOf({ ...two, columns: "tabs", cells: [two.cells[0]!] }, "c").map((m) => m.id)).toEqual(["a", "c"]);
});
