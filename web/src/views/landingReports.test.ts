// The lists of reports on the front page: every row says which project it is about, whichever list it is in.
import { describe, expect, test } from "bun:test";
import { landingList } from "./landingList";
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
  const view = (over: Partial<Parameters<typeof landingList>[0]> = {}) =>
    landingList(
      {
        show: "recently_done",
        projects: [
          { org: "acme", slug: "atlas", name: "Atlas" },
          { org: "acme", slug: "orbit", name: "Orbit" },
        ],
        items: rows,
        total: 2,
        query: "",
        board: "",
        kind: "",
        ...over,
      },
      text,
    );

  test("names the project of every row and offers the projects to narrow to", () => {
    const html = view();
    expect(html).toContain('<span class="brief-project">Atlas</span>');
    expect(html).toContain('data-fb-value="acme/orbit"');
  });

  test("reads a page at a time: more only while there is more", () => {
    expect(view({ total: 2 })).not.toContain("data-ll-more");
    expect(view({ total: 9 })).toContain("data-ll-more");
  });

  test("a list of ideas has no choice of kind, and what narrows the list is said", () => {
    expect(view({ show: "most_voted" })).not.toContain("fb-seg");
    expect(view()).toContain("fb-seg");
    const html = view({ board: "acme/atlas", query: "dark" });
    expect(html).toContain('data-fb-undo="board"');
    expect(html).toContain('data-fb-undo="q"');
  });

  test("says nothing matches instead of drawing an empty list", () => {
    const html = view({ items: [], total: 0 });
    expect(html).toContain("[review.nothingMatches]");
    expect(html).not.toContain("lp-rows");
  });
});
