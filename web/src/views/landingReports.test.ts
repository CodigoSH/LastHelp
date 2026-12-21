// The lists of reports on the front page: every row says which project it is about, whichever list it is in.
import { describe, expect, test } from "bun:test";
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
});
