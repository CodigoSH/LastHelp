/**
 * The ready-made fronts a page can start from. A theme is a whole design, not an arrangement: one idea of what the
 * page is — two doors, a podium, a conversation — with the sections, the designs and the dress that tell it.
 * Nothing in one is locked: applying it only fills the editor, and each choice is the operator's to change afterwards.
 * Names and words are not stored here: headings and sections are named by their ids, as the default page's are, so
 * they follow the visitor's language.
 */
import type { LandingBand, LandingModule, LandingPage, LandingSettings } from "./landing";

/** What a theme decides about the page itself; the operator's own title, picture, foot and accent are not in it. */
const DRESS = ["frame", "side", "radius", "cards", "density", "width", "titles", "backdrop", "font"] as const;
export type ThemeDress = Pick<LandingSettings, (typeof DRESS)[number]>;

export interface LandingTheme {
  id: NonNullable<LandingSettings["look"]>;
  /** Catalogue keys: what the gallery calls it, and what it is. */
  name: string;
  about: string;
  dress: ThemeDress;
  bands: () => LandingBand[];
}

type Over = Partial<LandingModule>;

/** The words a page opens with, large, over the page itself. */
const opening = (theme: string, over: Over = {}, spacing: LandingBand["spacing"] = "airy"): LandingBand => ({
  id: "top",
  columns: "1",
  spacing,
  cells: [[{ id: theme ? `heading-${theme}` : "heading", kind: "heading", variant: "display", hide_logo: true, style: "plain", ...over }]],
});
const marked: Over = { hide_logo: undefined, logo_size: "small" };
/** A section that is one module and nothing around it. */
const alone = (band: Partial<LandingBand> & { id: string }, m: LandingModule): LandingBand => ({
  columns: "1",
  spacing: "compact",
  ...band,
  cells: [[{ hide_name: true, style: "plain", ...m }]],
});
const voted = (over: Over = {}): LandingModule => ({ id: "most-voted", kind: "reports", show: "most_voted", rows: 5, ...over });
const resolved = (over: Over = {}): LandingModule => ({ id: "recently-done", kind: "reports", show: "recently_done", rows: 5, ...over });
const door = (type: "bug" | "idea"): LandingModule => ({ id: `door-${type}`, kind: "reports", variant: "door", type, show: "latest", rows: 3, hide_more: true });
const covers = (id: string): LandingBand => alone({ id, spacing: undefined }, { id: "where-list", kind: "boards", variant: "covers", rows: 6 });
/** The search for whoever wants to look before writing, at the foot of the page. */
const find = (): LandingBand => ({ id: "find", columns: "1", spacing: "airy", cells: [[{ id: "search", kind: "search", style: "plain" }]] });
const lists = (): LandingBand => ({ id: "activity", columns: "1-1", cells: [[voted({ open_only: true })], [resolved()]] });

const theme = (id: LandingTheme["id"], bands: () => LandingBand[], dress: ThemeDress = {}): LandingTheme => {
  const key = `landing.theme${id[0]!.toUpperCase()}${id.slice(1)}`;
  return { id, name: key, about: `${key}About`, dress: { cards: "raised", titles: "headline", backdrop: "mesh", radius: "round", ...dress }, bands };
};

export const LANDING_THEMES: LandingTheme[] = [
  // Something is broken, or something is missing: a door for each. The page every installation starts with.
  theme("doors", () => [
    opening("doors"),
    { id: "doors", columns: "1-1", spacing: "compact", seal: true, cells: [[door("bug")], [door("idea")]] },
    covers("where"),
    find(),
  ]),

  // Everything turns around one question.
  theme("orbit", () => [
    {
      id: "top",
      columns: "1",
      spacing: "compact",
      cells: [
        [
          { id: "heading-orbit", kind: "heading", variant: "display", with_search: true, style: "plain" },
          { id: "where-list", kind: "boards", variant: "orbit", hide_name: true, style: "plain", rows: 8 },
        ],
      ],
    },
    lists(),
  ]),

  // The road a report takes, from open to done.
  theme("path", () => [
    opening("path", { ...marked, with_search: true }),
    alone({ id: "road" }, { id: "roadmap", kind: "roadmap", variant: "path", rows: 2 }),
    covers("projects"),
  ]),

  // What is most asked for, on its steps. A vote can change who climbs.
  theme("podium", () => [
    opening("podium", marked),
    alone({ id: "podium" }, voted({ variant: "podium", rows: 8, open_only: true })),
    find(),
  ]),

  // Somebody asks, the project answers with what it did.
  theme("chat", () => [opening("chat", { variant: "composer" }), alone({ id: "talk" }, voted({ variant: "chat", rows: 4 })), find()]),

  // A year of what came in and what was resolved.
  theme("pulse", () => [
    opening("pulse", marked),
    alone({ id: "year", width: "full" }, { id: "year-counts", kind: "statistics", variant: "pulse" }),
    lists(),
    covers("projects"),
  ]),

  // One idea at a time.
  theme("deck", () => [
    opening("deck"),
    alone({ id: "deck" }, voted({ variant: "deck", rows: 7, open_only: true, hide_more: true })),
    alone({ id: "finished", spacing: undefined }, resolved({ variant: "cards", rows: 3, lead: "none", hide_more: true })),
    find(),
  ]),

  // Each idea as large as the votes it has.
  theme("bubbles", () => [opening("bubbles"), alone({ id: "cloud" }, voted({ variant: "bubbles", rows: 7 })), covers("projects"), find()]),

  // A chapter for each project, for whoever has a few and is proud of them.
  theme("chapters", () => [opening("", { hide_logo: undefined, with_search: true }), alone({ id: "projects-told" }, { id: "where-list", kind: "boards", variant: "chapters", rows: 3 })]),

  // A board with notes pinned to it, and a gap for the next one.
  theme("notes", () => [opening("notes", { ...marked, with_search: true }), alone({ id: "wall" }, voted({ variant: "notes", rows: 7 })), covers("projects")]),

  // The month, day by day.
  theme("calendar", () => [opening("calendar", marked), alone({ id: "month" }, { id: "month-days", kind: "calendar" }), find()]),

  // All the work in one ring, and what is in each stretch of it.
  theme("ring", () => [opening("ring"), alone({ id: "all" }, { id: "count-ring", kind: "statistics", variant: "ring", rows: 5 }), find()]),
];

/**
 * The page a theme makes. What the operator wrote or chose for themselves stays: the title, the words under it, the
 * picture, the foot and the accent. Everything a theme dresses the page with is the theme's, so one theme never
 * leaves behind a corner or a background that belonged to the last.
 */
export function themed(theme: LandingTheme, settings: LandingSettings): LandingPage {
  const kept: LandingSettings = { ...settings, look: theme.id };
  for (const key of DRESS) delete kept[key];
  Object.assign(kept, Object.fromEntries(Object.entries(theme.dress).filter(([, v]) => v)));
  // Through JSON, which drops what a theme set to nothing: the page keeps only what differs from the default.
  return JSON.parse(JSON.stringify({ bands: theme.bands(), settings: kept })) as LandingPage;
}
