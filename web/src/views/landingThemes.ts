/**
 * The ready-made fronts a page can start from. A theme is a whole design, not an arrangement: the sections and how
 * they are laid out, the design each module is drawn in, and every choice that dresses the page (corners, cards,
 * section titles, background, air, width). Nothing in one is locked: applying it only fills the editor, and each
 * choice is the operator's to change afterwards. Names and words are not stored here: sections and points are named
 * by their ids, as the default page's are, so they follow the visitor's language.
 */
import type { LandingBand, LandingModule, LandingPage, LandingSettings } from "./landing";

/** What a theme decides about the page itself; the operator's own title, picture, foot and accent are not in it. */
export type ThemeDress = Pick<LandingSettings, "radius" | "cards" | "density" | "width" | "titles" | "backdrop" | "font">;

export interface LandingTheme {
  id: string;
  /** Catalogue keys for the card in the gallery. */
  name: string;
  about: string;
  look: NonNullable<LandingSettings["look"]>;
  dress: ThemeDress;
  bands: () => LandingBand[];
}

const points = (over: Partial<LandingBand> = {}): LandingBand => ({
  id: "how",
  columns: "1-1-1",
  cells: [[{ id: "point-1", kind: "text" }], [{ id: "point-2", kind: "text" }], [{ id: "point-3", kind: "text" }]],
  ...over,
});

const top = (module: Partial<LandingModule> = {}, band: Partial<LandingBand> = {}): LandingBand => ({
  id: "top",
  columns: "1",
  spacing: "airy",
  cells: [[{ id: "heading", kind: "heading", with_search: true, style: "plain", ...module }]],
  ...band,
});

const where = (module: Partial<LandingModule> = {}): LandingBand => ({
  id: "where",
  columns: "1",
  cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", rows: 6, ...module }]],
});

const lists = (
  columns: "1-1" | "1-1-1",
  over: Partial<LandingModule> = {},
  band: Partial<LandingBand> = {},
): LandingBand => {
  const all: LandingModule[] = [
    { id: "most-voted", kind: "reports", show: "most_voted", rows: 5, ...over },
    { id: "recently-done", kind: "reports", show: "recently_done", rows: 5, ...over },
    { id: "latest", kind: "reports", show: "latest", rows: 5, ...over },
  ];
  return { id: "activity", columns, cells: (columns === "1-1" ? all.slice(0, 2) : all).map((m) => [m]), ...band };
};

/** The three lists of reports, one cell each, to be placed in whichever layout a theme wants. */
const reports = (over: Partial<LandingModule> = {}) => ({
  mostVoted: { id: "most-voted", kind: "reports", show: "most_voted", rows: 5, ...over } as LandingModule,
  recentlyDone: { id: "recently-done", kind: "reports", show: "recently_done", rows: 5, ...over } as LandingModule,
  latest: { id: "latest", kind: "reports", show: "latest", rows: 5, ...over } as LandingModule,
});

export const LANDING_THEMES: LandingTheme[] = [
  {
    id: "classic",
    name: "landing.themeClassic",
    about: "landing.themeClassicAbout",
    look: "classic",
    dress: {},
    bands: () => [top({}, { background: "soft" }), where(), lists("1-1-1"), points()],
  },
  {
    // One narrow column read from top to bottom, with nothing in a box: a page of text.
    id: "minimal",
    name: "landing.themeMinimal",
    about: "landing.themeMinimalAbout",
    look: "minimal",
    dress: { font: "sans", cards: "line", radius: "sharp", titles: "caps", backdrop: "plain", density: "airy", width: "narrow" },
    bands: () => {
      const r = reports({ rows: 6 });
      return [
        top({ align: "start", logo_size: "small" }, { spacing: "airy" }),
        where({ variant: "chips", rows: 10 }),
        { id: "activity", columns: "1", cells: [[r.latest, r.mostVoted, r.recentlyDone]] },
      ];
    },
  },
  {
    // A control room: a grid underneath, the numbers first, a main list with a sidebar of what matters, a roadmap.
    id: "dashboard",
    name: "landing.themeDashboard",
    about: "landing.themeDashboardAbout",
    look: "panel",
    dress: { font: "sans", cards: "flat", radius: "sharp", titles: "caps", density: "compact", width: "wide", backdrop: "grid" },
    bands: () => {
      const r = reports({ density: "compact" });
      return [
        top({ variant: "split", logo_size: "small" }, { spacing: "compact", background: "soft" }),
        { id: "numbers", columns: "1", cells: [[{ id: "numbers-1", kind: "statistics", variant: "tiles", style: "plain", hide_name: true }]] },
        {
          id: "activity",
          columns: "2-1",
          cells: [
            [{ ...r.latest, rows: 8, variant: "cards" }, where({ variant: "tiles", hide_name: false, style: "" }).cells[0]![0]!],
            [{ ...r.mostVoted, variant: "ranked" }, { ...r.recentlyDone, variant: "ranked" }],
          ],
        },
        { id: "next", columns: "1", cells: [[{ id: "roadmap-1", kind: "roadmap" }]] },
      ];
    },
  },
  {
    // A page of print: a serif on paper, a story and a sidebar, titles set between rules.
    id: "editorial",
    name: "landing.themeEditorial",
    about: "landing.themeEditorialAbout",
    look: "editorial",
    dress: { font: "serif", cards: "line", radius: "sharp", titles: "centered", backdrop: "paper", density: "airy", width: "narrow" },
    bands: () => {
      const r = reports();
      return [
        top({ logo_size: "small" }),
        where({ display: "list", rows: 8 }),
        {
          id: "activity",
          columns: "2-1",
          cells: [[{ ...r.latest, rows: 7, variant: "timeline" }], [r.mostVoted, r.recentlyDone]],
        },
        points(),
      ];
    },
  },
  {
    // The accent leads: a banner in its colour, rounded tiles and cards marked with it, a mesh behind.
    id: "vivid",
    name: "landing.themeVivid",
    about: "landing.themeVividAbout",
    look: "vivid",
    dress: { font: "sans", cards: "marked", radius: "round", titles: "plain", backdrop: "mesh", density: "airy" },
    bands: () => [
      top({ variant: "banner" }, { spacing: "" }),
      where({ variant: "tiles" }),
      lists("1-1-1", { variant: "ranked" }),
      points({ background: "accent" }),
    ],
  },
  {
    // A terminal: monospace throughout, sharp outlines, dots, short lists side by side.
    id: "terminal",
    name: "landing.themeTerminal",
    about: "landing.themeTerminalAbout",
    look: "terminal",
    dress: { font: "mono", cards: "outline", radius: "sharp", titles: "plain", backdrop: "dots", density: "compact" },
    bands: () => [
      top({ align: "start", logo_size: "small" }, { spacing: "compact" }),
      where({ display: "list", rows: 6 }),
      lists("1-1-1", { rows: 6, density: "compact" }),
    ],
  },
  {
    // A catalogue: the projects stand in a column of their own beside the lists, as a shop keeps its departments.
    id: "catalogue",
    name: "landing.themeCatalogue",
    about: "landing.themeCatalogueAbout",
    look: "catalogue",
    dress: { font: "sans", cards: "raised", radius: "round", titles: "rule", backdrop: "gradient", density: "airy", width: "wide" },
    bands: () => {
      const r = reports({ rows: 5, variant: "cards" });
      return [
        top({ logo_size: "large" }, { background: "soft" }),
        {
          id: "activity",
          columns: "1-2",
          cells: [
            [where({ display: "list", rows: 12, hide_name: false, style: "" }).cells[0]![0]!],
            [r.latest, r.mostVoted],
          ],
        },
        points(),
      ];
    },
  },
];

/**
 * The page a theme makes. What the operator wrote or chose for themselves stays: the title, the words under it, the
 * picture, the foot and the accent. Everything a theme dresses the page with is the theme's, so one theme never
 * leaves behind a corner or a background that belonged to the last.
 */
export function themed(theme: LandingTheme, settings: LandingSettings): LandingPage {
  const kept: LandingSettings = { ...settings, look: theme.look };
  for (const key of ["radius", "cards", "density", "width", "titles", "backdrop", "font"] as const) delete kept[key];
  Object.assign(kept, Object.fromEntries(Object.entries(theme.dress).filter(([, v]) => v)));
  return { bands: theme.bands(), settings: kept };
}
