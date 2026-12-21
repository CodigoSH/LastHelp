/**
 * The ready-made fronts a page can start from. Each one is a whole page: its sections, how they are laid out and
 * dressed, and the look of the page. Nothing in one is locked: applying it only fills the editor, and every part of
 * it is the operator's to change afterwards. Names and words are not stored here: sections and points are named by
 * their ids, as the default page's are, so they follow the visitor's language.
 */
import type { LandingBand, LandingPage, LandingSettings } from "./landing";

export interface LandingTheme {
  id: string;
  /** Catalogue keys for the card in the gallery. */
  name: string;
  about: string;
  look: NonNullable<LandingSettings["look"]>;
  bands: () => LandingBand[];
}

const points = (): LandingBand => ({
  id: "how",
  columns: "1-1-1",
  cells: [[{ id: "point-1", kind: "text" }], [{ id: "point-2", kind: "text" }], [{ id: "point-3", kind: "text" }]],
});

const heading = (over: Partial<LandingBand> = {}, align: "" | "start" = ""): LandingBand => ({
  id: "top",
  columns: "1",
  background: "soft",
  spacing: "airy",
  cells: [[{ id: "heading", kind: "heading", with_search: true, style: "plain", ...(align ? { align } : {}) }]],
  ...over,
});

export const LANDING_THEMES: LandingTheme[] = [
  {
    id: "classic",
    name: "landing.themeClassic",
    about: "landing.themeClassicAbout",
    look: "",
    bands: () => [
      heading(),
      { id: "where", columns: "1", cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", rows: 6 }]] },
      {
        id: "activity",
        columns: "1-1-1",
        cells: [
          [{ id: "most-voted", kind: "reports", show: "most_voted", rows: 5 }],
          [{ id: "recently-done", kind: "reports", show: "recently_done", rows: 5 }],
          [{ id: "latest", kind: "reports", show: "latest", rows: 5 }],
        ],
      },
      points(),
    ],
  },
  {
    id: "minimal",
    name: "landing.themeMinimal",
    about: "landing.themeMinimalAbout",
    look: "minimal",
    bands: () => [
      heading({ background: undefined }),
      { id: "where", columns: "1", cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", display: "list", rows: 5 }]] },
      {
        id: "activity",
        columns: "1-1",
        cells: [
          [{ id: "most-voted", kind: "reports", show: "most_voted", rows: 6, density: "compact" }],
          [{ id: "latest", kind: "reports", show: "latest", rows: 6, density: "compact" }],
        ],
      },
    ],
  },
  {
    id: "dashboard",
    name: "landing.themeDashboard",
    about: "landing.themeDashboardAbout",
    look: "panel",
    bands: () => [
      heading({ spacing: "compact" }, "start"),
      { id: "numbers", columns: "1", cells: [[{ id: "numbers-1", kind: "statistics", style: "soft" }]] },
      { id: "where", columns: "1", cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", rows: 6 }]] },
      {
        id: "activity",
        columns: "1-1-1",
        background: "soft",
        cells: [
          [{ id: "most-voted", kind: "reports", show: "most_voted", rows: 6, density: "compact", style: "soft" }],
          [{ id: "recently-done", kind: "reports", show: "recently_done", rows: 6, density: "compact", style: "soft" }],
          [{ id: "latest", kind: "reports", show: "latest", rows: 6, density: "compact", style: "soft" }],
        ],
      },
      { id: "next", columns: "1", cells: [[{ id: "roadmap-1", kind: "roadmap" }]] },
    ],
  },
  {
    id: "editorial",
    name: "landing.themeEditorial",
    about: "landing.themeEditorialAbout",
    look: "editorial",
    bands: () => [
      heading({ spacing: "airy" }),
      { id: "where", columns: "1", cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", display: "list", rows: 8 }]] },
      {
        id: "activity",
        columns: "1-1",
        cells: [
          [{ id: "most-voted", kind: "reports", show: "most_voted", rows: 8 }],
          [{ id: "recently-done", kind: "reports", show: "recently_done", rows: 8 }],
        ],
      },
      points(),
    ],
  },
  {
    id: "vivid",
    name: "landing.themeVivid",
    about: "landing.themeVividAbout",
    look: "vivid",
    bands: () => [
      heading({ background: "accent" }),
      { id: "where", columns: "1", cells: [[{ id: "where-list", kind: "boards", hide_name: true, style: "plain", rows: 6 }]] },
      {
        id: "activity",
        columns: "1-1-1",
        cells: [
          [{ id: "most-voted", kind: "reports", show: "most_voted", rows: 5 }],
          [{ id: "recently-done", kind: "reports", show: "recently_done", rows: 5 }],
          [{ id: "latest", kind: "reports", show: "latest", rows: 5 }],
        ],
      },
      { ...points(), background: "soft" },
    ],
  },
];

/** The page a theme makes, keeping what is the operator's own: the title, the words under it, the picture and the foot. */
export function themed(theme: LandingTheme, settings: LandingSettings): LandingPage {
  const kept: LandingSettings = { ...settings };
  if (theme.look) kept.look = theme.look;
  else delete kept.look;
  return { bands: theme.bands(), settings: kept };
}
