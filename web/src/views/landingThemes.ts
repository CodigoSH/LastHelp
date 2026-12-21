/**
 * The ready-made fronts a page can start from. A theme is a whole design, not an arrangement: the shape of the page,
 * the sections and how they are laid out, the design each module is drawn in, and every choice that dresses the page.
 * Nothing in one is locked: applying it only fills the editor, and each choice is the operator's to change afterwards.
 * Names and words are not stored here: headings, sections and points are named by their ids, as the default page's
 * are, so they follow the visitor's language.
 */
import type { LandingBand, LandingLink, LandingModule, LandingPage, LandingSettings } from "./landing";

/** What a theme decides about the page itself; the operator's own title, picture, foot and accent are not in it. */
const DRESS = ["frame", "side", "radius", "cards", "density", "width", "titles", "backdrop", "font"] as const;
export type ThemeDress = Pick<LandingSettings, (typeof DRESS)[number]>;

export interface LandingTheme {
  id: NonNullable<LandingSettings["look"]>;
  /** Catalogue keys for the card in the gallery. */
  name: string;
  about: string;
  dress: ThemeDress;
  bands: () => LandingBand[];
}

type Over = Partial<LandingModule>;

const heading = (id: string, over: Over = {}): LandingModule => ({ id, kind: "heading", with_search: true, hide_logo: true, style: "plain", ...over });
const projects = (over: Over = {}): LandingModule => ({ id: "where-list", kind: "boards", rows: 6, ...over });
const voted = (over: Over = {}): LandingModule => ({ id: "most-voted", kind: "reports", show: "most_voted", rows: 5, ...over });
const latest = (over: Over = {}): LandingModule => ({ id: "latest", kind: "reports", show: "latest", rows: 5, ...over });
const resolved = (over: Over = {}): LandingModule => ({ id: "recently-done", kind: "reports", show: "recently_done", rows: 5, ...over });
const roadmap = (over: Over = {}): LandingModule => ({ id: "roadmap", kind: "roadmap", ...over });
const counts = (id: string, over: Over = {}): LandingModule => ({ id, kind: "statistics", ...over });

const to = (place: string): LandingLink => ({ label: "", to: "section", scope: place });
const bug = (button = false): LandingLink => ({ label: "", to: "bug", ...(button ? { button } : {}) });
const idea = (button = false): LandingLink => ({ label: "", to: "idea", ...(button ? { button } : {}) });

const theme = (id: LandingTheme["id"], dress: ThemeDress, bands: () => LandingBand[]): LandingTheme => {
  const key = `landing.theme${id[0]!.toUpperCase()}${id.slice(1)}`;
  return { id, name: key, about: `${key}About`, dress, bands };
};

export const LANDING_THEMES: LandingTheme[] = [
  theme("classic", {}, () => [
    { id: "top", columns: "1", spacing: "airy", background: "soft", cells: [[heading("heading", { hide_logo: undefined })]] },
    { id: "where", columns: "1", cells: [[projects({ hide_name: true, style: "plain" })]] },
    { id: "activity", columns: "1-1-1", cells: [[voted()], [resolved()], [latest()]] },
    {
      id: "how",
      columns: "1-1-1",
      cells: [[{ id: "point-1", kind: "text" }], [{ id: "point-2", kind: "text" }], [{ id: "point-3", kind: "text" }]],
    },
  ]),

  // A help centre: a cover in the accent with the search, what somebody came to do laid over its edge, then projects.
  theme("help", { cards: "raised", titles: "centered", backdrop: "plain" }, () => [
    { id: "top", columns: "1", spacing: "airy", background: "solid", cells: [[heading("heading-help", { variant: "display" })]] },
    {
      id: "actions",
      columns: "1",
      spacing: "compact",
      overlap: true,
      cells: [[{ id: "actions-list", kind: "links", variant: "cards", style: "plain", hide_name: true, links: [bug(), idea(), to("roadmap")] }]],
    },
    { id: "where", columns: "1", cells: [[projects({ hide_name: true, style: "plain" })]] },
    { id: "activity", columns: "tabs", cells: [[voted({ rows: 8 }), latest({ rows: 8 }), resolved({ rows: 8 })]] },
    { id: "next", columns: "1", cells: [[roadmap()]] },
  ]),

  // One wall of tiles of different sizes, all of it in sight at once.
  theme("mosaic", { width: "wide", radius: "round", titles: "plain", backdrop: "plain" }, () => [
    {
      id: "wall",
      columns: "mosaic",
      spacing: "compact",
      cells: [
        [
          heading("heading-mosaic", { variant: "display", align: "start", style: "", span: 6, tall: true, padding: "roomy" }),
          counts("count-open", { figure: "open", span: 3 }),
          counts("count-done", { figure: "done", span: 3 }),
          voted({ variant: "featured", rows: 1, span: 6, hide_more: true }),
          projects({ display: "list", span: 4, rows: 4 }),
          latest({ span: 4, tall: true }),
          resolved({ span: 4, tall: true }),
          { id: "ask", kind: "links", variant: "callout", style: "solid", span: 4, links: [idea(true)] },
          counts("count-standing", { variant: "progress", span: 12 }),
        ],
      ],
    },
  ]),

  // A tool rather than a page: a menu that stays put, and a table to work through.
  theme("app", { frame: "sidebar", cards: "outline", density: "compact", width: "wide", titles: "plain", backdrop: "plain" }, () => [
    {
      id: "side",
      columns: "1",
      background: "sheet",
      spacing: "compact",
      cells: [
        [
          heading("heading", { align: "start", with_search: undefined, links: [bug(true)] }),
          { id: "menu", kind: "links", variant: "menu", style: "plain", hide_name: true, links: [to("most-voted"), to("latest"), to("recently-done"), to("roadmap")] },
          projects({ display: "list", style: "plain", rows: 12 }),
        ],
      ],
    },
    { id: "find", columns: "1", spacing: "compact", cells: [[{ id: "search", kind: "search", style: "plain" }]] },
    {
      id: "activity",
      columns: "tabs",
      spacing: "compact",
      cells: [[voted({ variant: "table", rows: 10 }), latest({ variant: "table", rows: 10 }), resolved({ variant: "table", rows: 10 })]],
    },
    { id: "next", columns: "1", spacing: "compact", cells: [[counts("count-standing", { variant: "progress" }), roadmap()]] },
  ]),

  // The work itself is the page: four columns of cards, for every project or the one chosen.
  theme("board", { width: "wide", titles: "plain", backdrop: "plain", cards: "flat" }, () => [
    { id: "top", columns: "1", spacing: "compact", background: "sheet", cells: [[heading("heading-board", { variant: "split" })]] },
    {
      id: "work",
      columns: "1",
      spacing: "compact",
      cells: [
        [
          projects({ variant: "filter", hide_name: true, style: "plain", rows: 12 }),
          roadmap({ variant: "board", hide_name: true, style: "plain" }),
        ],
      ],
    },
    { id: "ask", columns: "1", spacing: "compact", cells: [[{ id: "ask-links", kind: "links", variant: "callout", links: [bug(true), idea()] }]] },
  ]),

  // Two halves: what the page says stays still, what it holds scrolls beside it.
  theme("split", { frame: "split", titles: "plain", backdrop: "plain", cards: "line", width: "narrow" }, () => [
    {
      id: "side",
      columns: "1",
      background: "solid",
      spacing: "screen",
      cells: [
        [
          heading("heading-split", { variant: "display", align: "start", links: [bug(true), idea(true)] }),
          counts("count-all", { variant: "inline", hide_name: true, style: "plain" }),
        ],
      ],
    },
    { id: "where", columns: "1", cells: [[projects({ display: "list", hide_name: true, style: "plain" })]] },
    { id: "activity", columns: "1", cells: [[voted({ variant: "cards", rows: 6, style: "plain" }), resolved({ style: "plain" })]] },
  ]),

  // A printed front page: a masthead, one story told in full, the others beside it, and three ruled columns.
  theme("magazine", { font: "serif", cards: "line", radius: "sharp", titles: "rule", backdrop: "paper" }, () => [
    {
      id: "top",
      columns: "1",
      spacing: "compact",
      cells: [[heading("heading", { variant: "masthead", with_search: undefined, links: [to("where-list"), to("latest"), to("recently-done"), bug()] })]],
    },
    {
      id: "stories",
      columns: "2-1",
      spacing: "compact",
      cells: [
        [voted({ variant: "featured", rows: 1, style: "plain", hide_name: true, hide_more: true })],
        [voted({ id: "more-voted", variant: "headlines", rows: 3, skip: 1, style: "plain", hide_name: true })],
      ],
    },
    {
      id: "columns",
      columns: "1-1-1",
      cells: [[latest({ lead: "none", style: "plain" })], [resolved({ lead: "none", style: "plain" })], [projects({ display: "list", style: "plain" })]],
    },
  ]),

  // What was asked for and done, month by month down a line, and a vote on what comes after.
  theme("timeline", { titles: "centered", backdrop: "gradient", cards: "raised" }, () => [
    { id: "top", columns: "1", spacing: "airy", cells: [[heading("heading-timeline", { variant: "display" })]] },
    { id: "done", columns: "1", spacing: "compact", cells: [[resolved({ variant: "axis", rows: 10, hide_name: true, style: "plain" })]] },
    { id: "next", columns: "1", background: "sheet", cells: [[voted({ variant: "cards", rows: 6, style: "plain" })]] },
    { id: "where", columns: "1", cells: [[projects({ hide_name: true, style: "plain" })]] },
  ]),

  // One question and one box to ask it in, as tall as the window.
  theme("finder", { radius: "round", titles: "centered", backdrop: "mesh", cards: "flat", density: "airy" }, () => [
    {
      id: "top",
      columns: "1",
      spacing: "screen",
      cells: [[heading("heading-finder", { variant: "display", hide_logo: undefined }), projects({ variant: "chips", hide_name: true, style: "plain", rows: 10 })]],
    },
    { id: "activity", columns: "1-1", cells: [[voted()], [resolved()]] },
  ]),

  // How everything is going: the figures, then every project with how much of it is done.
  theme("status", { width: "wide", cards: "marked", radius: "sharp", titles: "caps", backdrop: "grid" }, () => [
    { id: "top", columns: "1", spacing: "compact", cells: [[heading("heading-status", { align: "start", variant: "split" })]] },
    {
      id: "figures",
      columns: "1-1-1-1",
      spacing: "compact",
      cells: (["received", "open", "done", "votes"] as const).map((figure) => [counts(`count-${figure}`, { figure })]),
    },
    { id: "where", columns: "1", spacing: "compact", cells: [[projects({ variant: "progress", hide_name: true, style: "plain", rows: 12 })]] },
    {
      id: "activity",
      columns: "1-1",
      spacing: "compact",
      cells: [[latest({ show_status: true, date: "show" })], [resolved({ variant: "timeline" })]],
    },
  ]),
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
