/**
 * The ready-made fronts a page can start from. A theme is a whole design, not an arrangement: the sections and how
 * they are laid out, the design each module is drawn in, and every choice that dresses the page (corners, cards,
 * section titles, background, air, width). Nothing in one is locked: applying it only fills the editor, and each
 * choice is the operator's to change afterwards. Names and words are not stored here: sections and points are named
 * by their ids, as the default page's are, so they follow the visitor's language.
 */
import type { LandingBand, LandingModule, LandingPage, LandingSettings } from "./landing";

/** What a theme decides about the page itself; the operator's own title, picture, foot and accent are not in it. */
export type ThemeDress = Pick<LandingSettings, "radius" | "cards" | "density" | "width" | "titles" | "backdrop">;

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
    id: "minimal",
    name: "landing.themeMinimal",
    about: "landing.themeMinimalAbout",
    look: "minimal",
    dress: { cards: "outline", titles: "caps", backdrop: "plain", density: "airy", width: "narrow" },
    bands: () => [
      top({ align: "start", logo_size: "small" }),
      where({ variant: "chips", rows: 8 }),
      lists("1-1", { rows: 6, variant: "ranked" }),
    ],
  },
  {
    id: "dashboard",
    name: "landing.themeDashboard",
    about: "landing.themeDashboardAbout",
    look: "panel",
    dress: { cards: "flat", radius: "sharp", titles: "caps", density: "compact", width: "wide", backdrop: "plain" },
    bands: () => [
      top({ variant: "split", logo_size: "small" }, { spacing: "compact", background: "soft" }),
      { id: "numbers", columns: "1", cells: [[{ id: "numbers-1", kind: "statistics", variant: "tiles", style: "plain", hide_name: true }]] },
      where({ variant: "tiles" }),
      lists("1-1-1", { rows: 6, variant: "cards", density: "compact" }),
      { id: "next", columns: "1", cells: [[{ id: "roadmap-1", kind: "roadmap" }]] },
    ],
  },
  {
    id: "editorial",
    name: "landing.themeEditorial",
    about: "landing.themeEditorialAbout",
    look: "editorial",
    dress: { cards: "line", radius: "sharp", titles: "centered", backdrop: "dots", width: "narrow" },
    bands: () => [
      top({ logo_size: "small" }),
      where({ display: "list", rows: 8 }),
      lists("1-1", { rows: 7, variant: "timeline" }),
      points(),
    ],
  },
  {
    id: "vivid",
    name: "landing.themeVivid",
    about: "landing.themeVividAbout",
    look: "vivid",
    dress: { cards: "marked", radius: "round", titles: "plain", backdrop: "mesh", density: "airy" },
    bands: () => [
      top({ variant: "banner" }, { spacing: "" }),
      where({ variant: "tiles" }),
      lists("1-1-1", { variant: "ranked" }),
      points({ background: "soft" }),
    ],
  },
];

/**
 * The page a theme makes. What the operator wrote or chose for themselves stays: the title, the words under it, the
 * picture, the foot and the accent. Everything a theme dresses the page with is the theme's, so one theme never
 * leaves behind a corner or a background that belonged to the last.
 */
export function themed(theme: LandingTheme, settings: LandingSettings): LandingPage {
  const kept: LandingSettings = { ...settings, look: theme.look };
  for (const key of ["radius", "cards", "density", "width", "titles", "backdrop"] as const) delete kept[key];
  Object.assign(kept, Object.fromEntries(Object.entries(theme.dress).filter(([, v]) => v)));
  return { bands: theme.bands(), settings: kept };
}
