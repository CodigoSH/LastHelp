// The lists of reports on the front page: every row says which project it is about, whichever list it is in.
import { describe, expect, test } from "bun:test";
import { landingList, listStatuses } from "./landingList";
import { module, type LandingContext, type LandingModule, type LandingReport } from "./landing";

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

const draw = (show: LandingModule["show"]): string => {
  const m = { id: "m", kind: "reports", show } as LandingModule;
  return module(m, { instance: {}, content: { m: rows } } as unknown as LandingContext, text);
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

  test("each list ends in a link to the page of its own", () => {
    expect(draw("most_voted")).toContain('<a href="/list/m">[landing.more]');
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
