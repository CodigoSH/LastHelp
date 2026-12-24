/**
 * The public front page: a stack of bands, each divided into columns, each
 * column a list of modules as tall as what they say.
 *
 * Pure functions of the page and what the server sent with it, so they can be
 * tested without a browser. The editor wraps the same markup; it does not draw
 * a second version of the page, because two drawings of one page are two pages
 * that drift apart.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { icons } from "./icons";
import { setRule } from "../services/dynamicStyles";
import * as designs from "./landingDesigns";
import { bubble, seeAll, totalOf, type LandingTally } from "./landingParts";
import { brandMark, emptyState, markOf, type Text } from "./templates";

export type LandingKind =
  | "heading"
  | "text"
  | "search"
  | "boards"
  | "reports"
  | "roadmap"
  | "statistics"
  | "links"
  | "image"
  | "calendar";

export type LandingColumns = "1" | "1-1" | "1-1-1" | "2-1" | "1-2" | "1-1-1-1" | "mosaic" | "tabs";

/** The eight layouts, in the order the editor offers them. */
export const LANDING_LAYOUTS: LandingColumns[] = ["1", "1-1", "1-1-1", "2-1", "1-2", "1-1-1-1", "mosaic", "tabs"];

/** How many columns a layout has. */
export function columnCount(c: LandingColumns): number {
  return c.split("-").length;
}

/** A band's width is counted in twelfths, and this is the least a column takes. The server holds the same two. */
export const TWELFTHS = 12;
export const MIN_SPLIT = 3;
/** The most columns a band has side by side. */
export const MAX_COLUMNS = 4;

/** What each layout divides its width into; the two that are not columns divide nothing. */
const LAYOUT_SPLIT: Partial<Record<LandingColumns, number[]>> = {
  "1": [12],
  "1-1": [6, 6],
  "2-1": [8, 4],
  "1-2": [4, 8],
  "1-1-1": [4, 4, 4],
  "1-1-1-1": [3, 3, 3, 3],
};

/** Two columns meet in one place, which is where the mark goes, however wide each of them is. */
export function hasMiddle(b: LandingBand): boolean {
  return b.columns === "1-1" || b.columns === "2-1" || b.columns === "1-2";
}

/** How many twelfths each column of a band takes, or nothing for a mosaic and for tabs. */
export function splitOf(b: LandingBand): number[] {
  return [...(b.split ?? LAYOUT_SPLIT[b.columns] ?? [])];
}

/** Divides a band again: with the layout that has those parts, or with the parts written down when none has. */
export function setSplit(b: LandingBand, parts: number[]): void {
  const ready = (Object.keys(LAYOUT_SPLIT) as LandingColumns[]).find((l) => LAYOUT_SPLIT[l]!.join() === parts.join());
  b.columns = ready ?? (Array(parts.length).fill("1").join("-") as LandingColumns);
  if (ready) delete b.split;
  else b.split = parts;
}

/** The parts with the line after one of them moved, which only its two neighbours feel. */
export function moveSplit(parts: number[], at: number, to: number): number[] {
  const both = parts[at]! + parts[at + 1]!;
  const next = [...parts];
  next[at] = Math.min(both - MIN_SPLIT, Math.max(MIN_SPLIT, to));
  next[at + 1] = both - next[at]!;
  return next;
}

const evenly = (n: number): number[] => Array(n).fill(TWELFTHS / n) as number[];
const isEven = (parts: number[]): boolean => parts.every((w) => w === parts[0]);

/** An empty column before or after another. Equal columns stay equal; otherwise the one beside it gives up half. */
export function addColumn(b: LandingBand, beside: number, after: boolean): LandingModule[] {
  const parts = splitOf(b);
  const cell: LandingModule[] = [];
  const at = after ? beside + 1 : beside;
  b.cells.splice(at, 0, cell);
  const half = Math.floor(parts[beside]! / 2);
  if (isEven(parts) || half < MIN_SPLIT) return setSplit(b, evenly(b.cells.length)), cell;
  parts[beside]! -= half;
  parts.splice(at, 0, half);
  setSplit(b, parts);
  return cell;
}

/** Moves a column beside another, as wide as it was. */
export function moveColumn(b: LandingBand, from: number, beside: number, after: boolean): void {
  const parts = splitOf(b);
  const [cell] = b.cells.splice(from, 1);
  const [width] = parts.splice(from, 1);
  const at = beside - (from < beside ? 1 : 0) + (after ? 1 : 0);
  b.cells.splice(at, 0, cell!);
  parts.splice(at, 0, width!);
  setSplit(b, parts);
}

/** Takes a column away. Equal columns stay equal; otherwise the one before it has its room. */
export function dropColumn(b: LandingBand, at: number): void {
  const parts = splitOf(b);
  const even = isEven(parts);
  const [gone] = parts.splice(at, 1);
  b.cells.splice(at, 1);
  if (even) return setSplit(b, evenly(b.cells.length));
  parts[Math.max(0, at - 1)]! += gone!;
  setSplit(b, parts);
}

export interface LandingLink {
  label: string;
  /** "bug" and "idea" are where something is reported from, whichever projects there are; "section" is a place on this page. */
  to: "form" | "board" | "roadmap" | "url" | "bug" | "idea" | "section";
  scope?: string;
  url?: string;
  button?: boolean;
  /** The mark and the line under the label, drawn where links are cards or a menu. */
  icon?: string;
  about?: string;
}

export interface LandingModule {
  /** The least the module measures, in pixels, set by hand; a row is as tall as the tallest asked for in it. */
  height?: number;
  id: string;
  kind: LandingKind;
  name?: string;
  hide_name?: boolean;
  style?: "" | "soft" | "plain" | "solid";
  body?: string;
  tone?: "" | "note" | "notice";
  title?: string;
  subtitle?: string;
  hide_logo?: boolean;
  logo_size?: "" | "small" | "large";
  align?: "" | "start";
  with_search?: boolean;
  scope?: string;
  rows?: number;
  show?: "" | "most_voted" | "recently_done" | "latest" | "planned";
  /** A list of reports narrowed to one kind, and its order, when the operator chose them. */
  type?: "" | "bug" | "idea";
  sort?: "" | "new" | "votes";
  /** What starts a row, whether it names its project and its state, whether it says the day, and the link to the whole list. */
  lead?: "" | "votes" | "kind" | "none";
  hide_project?: boolean;
  show_status?: boolean;
  date?: "" | "show" | "hide";
  hide_more?: boolean;
  /** Only what is still to be done, which is what still takes votes. */
  open_only?: boolean;
  /** The line under the module's name, in the designs that draw one. */
  about?: string;
  /** What a calendar marks: everything, or only one of the two. */
  events?: "" | "received" | "done";
  /** The mark before a named module's name, and how close a list's rows are. */
  icon?: string;
  density?: "" | "compact";
  /** The design the module is drawn in; empty is the kind's usual one. */
  variant?: string;
  /** How the box and the words are dressed, over what the page's theme gives: closed choices, and colours as six hex digits. */
  border?: "" | "none" | "thin" | "medium" | "thick";
  border_style?: "" | "dashed" | "dotted";
  border_color?: string;
  fill?: string;
  ink?: string;
  text_size?: "" | "small" | "large" | "xlarge";
  text_weight?: "" | "medium" | "bold";
  corners?: "" | "sharp" | "round";
  shadow?: "" | "none" | "soft" | "strong";
  padding?: "" | "none" | "compact" | "roomy";
  display?: "" | "list";
  /** Its place in a mosaic: how many of the twelve columns, and whether two rows. */
  span?: number;
  tall?: boolean;
  /** Leaves out the first few of a list of reports. */
  skip?: number;
  /** The one number a statistics module shows; empty is the usual three. */
  figure?: "" | "received" | "open" | "done" | "votes" | "projects";
  links?: LandingLink[];
  image?: string;
  alt?: string;
  caption?: string;
}

export type LandingWidth = "" | "narrow" | "wide" | "full";

/** How wide a band can be, from the narrowest. */
export const BAND_WIDTHS: LandingWidth[] = ["narrow", "", "wide", "full"];

export interface LandingBand {
  id: string;
  columns: LandingColumns;
  cells: LandingModule[][];
  /** How many twelfths each column takes, when no layout has them. */
  split?: number[];
  name?: string;
  hide_name?: boolean;
  /** The line under the band's name. */
  about?: string;
  /** The installation's mark where its two columns meet. */
  seal?: boolean;
  background?: "" | "soft" | "accent" | "sheet" | "solid";
  width?: LandingWidth;
  spacing?: "" | "compact" | "airy" | "screen";
  /** The least it measures from edge to edge, in pixels, when the operator set it by hand; over the spacing. */
  height?: number;
  /** Pulled up over the edge of the band before it. */
  overlap?: boolean;
}

export interface LandingSettings {
  title?: string;
  description?: string;
  share_image?: string;
  /** The ready-made front the page started from; the choices below are what dress it. */
  look?: "" | "doors" | "orbit" | "path" | "podium" | "chat" | "pulse" | "deck" | "bubbles" | "chapters" | "notes" | "calendar" | "ring";
  /** The shape of the page: bands one under another, or the first held at one side while the rest scrolls. */
  frame?: "" | "sidebar" | "split";
  side?: "" | "end";
  radius?: "" | "sharp" | "round";
  cards?: "" | "outline" | "raised" | "flat" | "line" | "marked";
  density?: "" | "compact" | "airy";
  width?: "" | "narrow" | "wide";
  titles?: "" | "headline" | "rule" | "centered" | "caps" | "plain";
  backdrop?: "" | "plain" | "gradient" | "mesh" | "dots" | "grid" | "paper";
  font?: "" | "sans" | "serif" | "mono";
  /** A colour of the page's own, six hex digits. */
  accent?: string;
  footer?: LandingLink[];
  footer_text?: string;
  footer_hide_brand?: boolean;
  footer_hide_credit?: boolean;
}

/** The id the editor chooses the footer by. No band or module can have it: ids have no spaces. */
export const FOOTER_ID = " footer";

export interface LandingPage {
  bands: LandingBand[];
  settings: LandingSettings;
}

export interface LandingBoard {
  org: string;
  org_name: string;
  slug: string;
  name: string;
  accepts_bugs: boolean;
  accepts_ideas: boolean;
  /** Published and still open, per kind: what the board's own open tab shows. */
  total_bugs?: number;
  total_ideas?: number;
  icon?: string;
  /** How many projects this one's organisation has in all, when the module shows only the first few. */
  org_total?: number;
  standing?: LandingStanding;
  /** What is most asked of it, when the project is told on its own. */
  top?: LandingReport[];
}

/** How a set of reports is spread over what is being done with them. */
export interface LandingStanding {
  new: number;
  planned: number;
  in_progress: number;
  done: number;
}

export interface LandingReport {
  public_id: string;
  title: string;
  kind: string;
  status?: string;
  votes: number;
  /** How many published messages it has. */
  comment_count?: number;
  board: string;
  closed_at?: number;
  /** The day it got where it is: when its state last changed, or when it was reported. */
  changed_at?: number;
  /** How it starts, when the module tells its first report in full. */
  excerpt?: string;
  /** Whether it can be voted for from here, and whether this visitor already has. */
  votable?: boolean;
  voted?: boolean;
}

export interface LandingRoadmap {
  planned: LandingReport[];
  in_progress: LandingReport[];
  done: LandingReport[];
  /** What nobody has planned yet, when the roadmap is drawn as a whole board. */
  open?: LandingReport[];
}

export interface LandingCounts {
  received: number;
  open: number;
  done: number;
  votes?: number;
  projects?: number;
  standing?: LandingStanding;
  /** The last twelve months, when it is drawn as a year; what is in each state, when it is drawn as a ring. */
  months?: Array<{ at: number; received: number; resolved: number }>;
  lists?: Partial<Record<keyof LandingStanding, LandingReport[]>>;
  /** The first of what is in the month that runs, and what each project has in each state. */
  month?: { received: LandingReport[]; resolved: LandingReport[] };
  by_project?: Array<{ name: string; standing: LandingStanding }>;
}

/** A month of a calendar: what happened in it and a day to each side, for the visitor's clock to place. */
export interface LandingMonth {
  /** "2026-04", and the month of the first report there is. */
  month: string;
  first?: string;
  events: Array<{ public_id: string; title: string; kind: string; done: boolean; at: number; board?: string }>;
}

/** What each data module was filled with, by module id. */
export type LandingContent = Record<string, LandingBoard[] | LandingReport[] | LandingRoadmap | LandingCounts | LandingMonth | null>;

/** Everything a page is drawn with besides the page itself. */
export interface LandingContext {
  instance: { name?: string; logo?: string };
  content: LandingContent;
  /** How many each list holds in each state, by module; and the state the visitor left a design with. */
  tallies?: Record<string, LandingTally>;
  states?: Record<string, string>;
  /** Whether the editor is drawing it: empty modules then show what fills them. */
  editing?: boolean;
  /** The band or module the editor has chosen, by id. */
  selected?: string;
  /** The project the visitor narrowed the page to, as "org/board". */
  project?: string;
  /** The page being drawn, which a link to one of its sections is named from. */
  page?: LandingPage;
}

/**
 * The words of the default page, by id.
 *
 * A page stored with twenty languages inside would be unreadable, and one stored
 * with English inside would be every visitor's language decided once. So the
 * default page carries ids and this looks them up in the visitor's catalogue —
 * until the operator writes something of their own, which is then what is
 * stored and shown.
 */
const BANDS: Record<string, { name: string; line?: string }> = {
  where: { name: "landing.bandWhere" },
  how: { name: "landing.bandHow" },
  projects: { name: "landing.bandWhere", line: "landing.pointNoAccount" },
  find: { name: "landing.bandFind", line: "landing.bandFindLine" },
  finished: { name: "landing.bandFinished", line: "landing.bandFinishedLine" },
};
export function defaultBandWords(id: string, text: Text): { name: string; line: string } {
  const own = BANDS[id];
  return { name: own ? text.t(own.name) : "", line: own?.line ? text.t(own.line) : "" };
}

const POINTS: Record<string, { icon: () => string; title: string; body: string }> = {
  "point-1": { icon: () => icons.person(18), title: "landing.point1Title", body: "landing.pointNoAccount" },
  "point-2": { icon: () => icons.idea(18), title: "landing.point2Title", body: "landing.pointVotes" },
  "point-3": { icon: () => icons.open(18), title: "landing.point3Title", body: "landing.pointStatus" },
};

/** The default words a text module falls back to, or "" for one with none. */
export function defaultWords(id: string, text: Text): string {
  const point = POINTS[id];
  if (!point) return "";
  return `<h3>${escapeHTML(text.t(point.title))}</h3><p>${escapeHTML(text.t(point.body))}</p>`;
}

/** What a named module is called, by kind — and by list, for reports. */
export function kindName(m: LandingModule, text: Text): string {
  switch (m.kind) {
    case "boards":
      return text.t("landing.bandWhere");
    case "reports":
      switch (m.show) {
        case "recently_done":
          return text.t("landing.moduleDone");
        case "latest":
          return text.t("landing.moduleActivity");
        case "planned":
          return text.t("landing.showPlanned");
        default:
          return text.t("landing.moduleVoted");
      }
    case "roadmap":
      return text.t("landing.moduleRoadmap");
    case "statistics":
      return m.figure ? figureName(m.figure, text) : text.t("landing.moduleStats");
    case "calendar":
      return text.t("landing.kindCalendar");
    case "links":
      return m.variant === "callout" ? text.t("landing.calloutTitle") : text.t("landing.moduleLinks");
    default:
      return "";
  }
}

/** What a list is called: the name its operator gave it, or what it is. */
export const listName = (m: LandingModule, text: Text): string => (m.name ?? "").trim() || kindName(m, text);

export function kindIcon(m: LandingModule): string {
  const chosen = m.icon ? (icons as Record<string, ((s?: number) => string) | undefined>)[m.icon] : undefined;
  if (chosen) return chosen(16);
  switch (m.kind) {
    case "boards":
      return icons.repository(16);
    case "reports":
      return m.show === "recently_done" ? icons.check(16) : m.show === "latest" ? icons.queue(16) : icons.idea(16);
    case "roadmap":
      return icons.open(16);
    case "statistics":
      return icons.overview(16);
    case "calendar":
      return icons.clock(16);
    default:
      return icons.link(16);
  }
}

const NAMED = new Set<LandingKind>(["boards", "reports", "roadmap", "statistics", "links", "calendar"]);
/** The designs that set their name themselves, as part of what they draw. */
const NAMES_ITSELF = new Set(["callout", "door"]);
/** The designs of a list that already say how many it holds. */
const COUNTS_ITSELF = new Set(["podium", "chat", "deck", "bubbles", "notes", "door"]);

function kindMark(kind: string): string {
  return `<span class="kind-mark kind-${escapeAttr(kind)}" aria-hidden="true">${
    kind === "bug" ? icons.bug(16) : icons.idea(16)
  }</span>`;
}

// --- the page ---------------------------------------------------------------

/**
 * What dresses a page, as the classes the stylesheet answers to, and the colour of its own if it chose one. The colour
 * is a rule keyed to the page by an attribute: the value is six hex digits and nothing else, which is the only reason
 * it can be written into a rule at all.
 */
function dress(page: LandingPage): { classes: string; attrs: string } {
  const s = page.settings ?? {};
  const classes = [
    s.radius && `r-${s.radius}`,
    s.cards && `c-${s.cards}`,
    s.density && `d-${s.density}`,
    s.width && `w-${s.width}`,
    s.titles && `t-${s.titles}`,
    s.backdrop && `b-${s.backdrop}`,
    s.font && `f-${s.font}`,
  ]
    .filter(Boolean)
    .map((c) => escapeAttr(String(c)))
    .join(" ");
  const accent = s.accent && /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent.toLowerCase() : "";
  if (accent) {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(accent.slice(at, at + 2), 16));
    setRule(`page-accent-${accent}`, `.lp[data-accent="${accent}"] { --accent: ${accent}; --accent-rgb: ${r}, ${g}, ${b}; --accent-alt: ${accent}; }`);
  }
  return { classes: classes ? ` ${classes}` : "", attrs: accent ? ` data-accent="${accent}"` : "" };
}

/**
 * The classes a module's own dressing puts on its frame. The closed choices are classes the stylesheet already has; a
 * colour is a class named for its six hex digits, with the rule written once into the adopted sheet. The digits are
 * checked here as the server checks them, so nothing else can reach a rule.
 */
function dressing(m: LandingModule): string {
  const out: string[] = [];
  const pick = (prefix: string, value: string | undefined) => {
    if (value && /^[a-z]+$/.test(value)) out.push(`${prefix}-${value}`);
  };
  pick("mb", m.border);
  pick("mbs", m.border_style);
  pick("mr", m.corners);
  pick("msh", m.shadow);
  pick("mp", m.padding);
  pick("mts", m.text_size);
  pick("mtw", m.text_weight);
  const colour = (prefix: string, property: string, value: string | undefined) => {
    if (!value || !/^#[0-9a-fA-F]{6}$/.test(value)) return;
    const hex = value.slice(1).toLowerCase();
    out.push(`${prefix}-${hex}`);
    // The words take their colour into every part of the module, which each part would otherwise set for itself.
    const into = prefix === "mi" ? ` .lp-mod.${prefix}-${hex} :is(h1, h2, h3, p, span, a, li, strong, div) { color: inherit !important; }` : "";
    setRule(`${prefix}-${hex}`, `.lp-mod.${prefix}-${hex} { ${property}: #${hex} !important; }${into}`);
  };
  colour("mbc", "border-color", m.border_color);
  colour("mf", "background", m.fill);
  colour("mi", "color", m.ink);
  return out.length ? ` ${out.join(" ")}` : "";
}

/** The whole page: its bands, then its footer. */
export function landingPage(page: LandingPage, ctx: LandingContext, text: Text): string {
  ctx = { ...ctx, page };
  const d = dress(page);
  // While editing, a way to add a section sits before every band and after
  // the last one: a new section goes exactly where it was asked for.
  const insert = (at: number) => (ctx.editing ? insertBand(at, text) : "");
  const stack = (from: number) => page.bands.slice(from).map((b, i) => band(b, ctx, text) + insert(from + i + 1)).join("");
  // A page with a side needs something beside it: with one band there is only the band.
  const frame = page.bands.length > 1 ? page.settings?.frame : "";
  const body = frame
    ? `<div class="lp-frame frame-${escapeAttr(frame)}${page.settings.side === "end" ? " side-end" : ""}">
        <aside class="lp-side">${band(page.bands[0]!, ctx, text)}</aside>
        <div class="lp-main">${insert(1)}${stack(1)}</div>
      </div>`
    : insert(0) + stack(0);
  return `<div class="lp${ctx.editing ? " lp-editing" : ""}${d.classes}"${d.attrs}>
    ${body}
    ${footer(page.settings, ctx, text)}
  </div>`;
}

/** How tall a section can be made by hand, and the steps it moves in. The server holds the same two ends. */
export const BAND_HEIGHT = { min: 40, max: 2000, step: 8 };

/**
 * The class that makes a band as tall as the operator set it, with its rule in the adopted sheet. It is a least and
 * not a height: what is in the band still makes it grow, on a narrow screen or in a language that takes more lines.
 */
export function bandHeight(px: number | undefined): string {
  if (!px || !Number.isInteger(px) || px < BAND_HEIGHT.min || px > BAND_HEIGHT.max) return "";
  setRule("band-height-" + px, `.lp-band.tall-${px} { --band: ${px}px; }`);
  return `set-height tall-${px}`;
}

/**
 * The modules that share their height with one: those level with it in the other columns. A band of tabs shows one
 * at a time in the same place, so all of them; a tile of a mosaic is placed by itself.
 */
export function rowOf(b: LandingBand, id: string): LandingModule[] {
  for (const cell of b.cells) {
    const at = cell.findIndex((m) => m.id === id);
    if (at < 0) continue;
    if (b.columns === "tabs") return cell;
    if (b.columns === "mosaic") return [cell[at]!];
    return b.cells.flatMap((c) => (c[at] ? [c[at]] : []));
  }
  return [];
}

/** How tall a row was set: the tallest asked for in it, or nothing. */
export function rowHeight(row: LandingModule[]): number {
  return row.reduce((most, m) => Math.max(most, m.height ?? 0), 0);
}

/** The class that makes a module at least as tall as its row was set, with its rule in the adopted sheet. */
export function moduleHeight(px: number): string {
  if (!Number.isInteger(px) || px < BAND_HEIGHT.min || px > BAND_HEIGHT.max) return "";
  setRule("module-height-" + px, `.lp-mod.sized-${px}, .lp-col.sized-${px} { --mod: ${px}px; }`);
  return `sized sized-${px}`;
}

/** The grid of columns that takes some parts, for a rule. A column is never too narrow for a word, whatever its part. */
export function splitTemplate(parts: number[]): string {
  const least = `min(15rem, 100% / ${parts.length} - var(--gap))`;
  return parts.map((w) => `minmax(${least}, ${w}fr)`).join(" ");
}

/** The classes of a band whose columns take parts of their own, with their rule in the adopted sheet. */
function splitClass(b: LandingBand): string {
  if (!b.split?.length || !b.split.every((w) => Number.isInteger(w) && w > 0 && w < TWELFTHS)) return "";
  const name = `split-${b.split.join("-")}`;
  setRule(name, `.lp-cols.${name} { --split: ${splitTemplate(b.split)}; --first: ${b.split[0]}; }`);
  return ` split ${name}`;
}

/** The designs of a list of reports that are one row under another, which can be told apart line by line. */
const IN_LINES = new Set(["", "door", "ranked", "timeline", "headlines", "table"]);

/**
 * Whether a band holds the same list in each of its columns. Then its columns share their lines: the names, the
 * buttons and every report are level with those beside them, however many lines a title takes.
 */
function lined(b: LandingBand): boolean {
  const first = b.cells[0]?.[0];
  return (
    b.cells.length > 1 &&
    first?.kind === "reports" &&
    IN_LINES.has(first.variant ?? "") &&
    b.cells.every((cell) => cell.length === 1 && cell[0]!.kind === "reports" && (cell[0]!.variant ?? "") === (first.variant ?? ""))
  );
}

/**
 * One band: a full-width stretch with its own background, and the columns
 * inside it at the page's measure — or at the window's, when it is full width.
 */
export function band(b: LandingBand, ctx: LandingContext, text: Text): string {
  const name = b.hide_name ? "" : (b.name ?? "").trim() || defaultBandWords(b.id, text).name;
  const line = b.hide_name ? "" : (b.about ?? "").trim() || defaultBandWords(b.id, text).line;
  const classes = [
    "lp-band",
    b.background ? `bg-${b.background}` : "",
    b.width === "full" ? "full" : b.width ? `width-${b.width}` : "",
    bandHeight(b.height) || `space-${b.spacing || "normal"}`,
    b.overlap ? "overlap" : "",
  ]
    .filter(Boolean)
    .join(" ");
  // Every module in a band is as tall as the tallest in its row of columns:
  // two lists side by side end on one line rather than one short and one long.
  const selected = ctx.editing && ctx.selected === b.id;
  const shared = lined(b);
  // A section that is one list with no name of its own is that list: its name carries the number.
  const only = b.cells.flat().length === 1 ? b.cells.flat()[0]! : null;
  const tally = only?.kind === "reports" && only.hide_name && !COUNTS_ITSELF.has(only.variant ?? "") ? ctx.tallies?.[only.id] : undefined;
  return `<section class="${classes}${selected ? " is-selected" : ""}" data-band="${escapeAttr(b.id)}"${
    ctx.editing ? ` tabindex="-1"` : ""
  }>
    ${ctx.editing ? bandTools(text) : ""}
    <div class="lp-inner">
      ${ctx.editing ? widthHandles(b, text) : ""}
      ${name ? `<h2 class="lp-pill"><span>${escapeHTML(name)}</span>${tally ? bubble(totalOf(tally), "", text, `small flat${only!.show === "recently_done" ? " k-done" : ""}`) : ""}</h2>` : ""}
      ${line ? `<p class="lp-pill-line">${escapeHTML(line)}</p>` : ""}
      ${b.columns === "tabs" ? tabs(b, ctx, text) : ""}
      <div class="lp-cols cols-${escapeAttr(b.columns)}${splitClass(b)}${shared ? " lined" : ""}">
        ${b.cells
          .map(
            (cell, i) => `<div class="lp-col${(splitOf(b)[i] ?? TWELFTHS) < TWELFTHS / 2 ? " slim" : ""}${shared ? ` ${moduleHeight(rowHeight(rowOf(b, cell[0]!.id)))}` : ""}" data-column="${i}">
              ${ctx.editing && i < b.cells.length - 1 ? splitHandle(splitOf(b), i, text) : ""}
              ${cell.map((m) => module(m, ctx, text, b.columns === "tabs" && m.id !== shownTab(b, ctx), rowHeight(rowOf(b, m.id)))).join("")}
              ${ctx.editing ? addModule(b.id, i, cell.length === 0, text) : ""}
            </div>`,
          )
          .join("")}
        ${b.seal && hasMiddle(b) ? `<span class="lp-seal" aria-hidden="true">${logo(ctx.instance.logo, "small")}</span>` : ""}
      </div>
    </div>
    ${ctx.editing ? heightHandle(b.height ?? 0, text, "landing.resize") : ""}
  </section>`;
}

/** Which module of a band of tabs is seen first: the one being edited, or the first. */
function shownTab(b: LandingBand, ctx: LandingContext): string {
  const all = b.cells[0] ?? [];
  return (all.find((m) => ctx.editing && m.id === ctx.selected) ?? all[0])?.id ?? "";
}

/** The names of the modules of a band of tabs, one of them pressed. */
function tabs(b: LandingBand, ctx: LandingContext, text: Text): string {
  const shown = shownTab(b, ctx);
  return `<div class="lp-tabs" role="tablist">${(b.cells[0] ?? [])
    .map(
      (m) => `<button type="button" role="tab" class="lp-tab" data-lp-tab="${escapeAttr(m.id)}"
        aria-selected="${m.id === shown}">${escapeHTML(moduleLabel(m, text))}</button>`,
    )
    .join("")}</div>`;
}

/**
 * One module, in its frame.
 *
 * A module with nothing to show says so and keeps its place: one that vanished
 * would read as a page that failed to load, and would leave the operator
 * nothing to click to fix it.
 */
export function module(m: LandingModule, ctx: LandingContext, text: Text, hidden = false, height = 0): string {
  const inner = moduleBody(m, ctx, text);
  const named = NAMED.has(m.kind) && !m.hide_name && !NAMES_ITSELF.has(m.variant ?? "");
  const head = named
    ? `<header class="lp-head">
        <span class="lp-head-icon" aria-hidden="true">${kindIcon(m)}</span>
        <h3>${escapeHTML(listName(m, text))}</h3>${m.kind === "reports" && ctx.tallies?.[m.id] ? bubble(totalOf(ctx.tallies[m.id]!), "", text, "small flat") : ""}
      </header>`
    : "";
  const frame = `lp-mod mod-${escapeAttr(m.kind)} style-${escapeAttr(m.style || "card")}${m.density ? ` dense-${escapeAttr(m.density)}` : ""}${m.variant ? ` var-${escapeAttr(m.variant)}` : ""}${
    m.span ? ` span-${escapeAttr(String(m.span))}` : ""
  }${m.tall ? " tall" : ""}${m.figure ? " one-figure" : ""}${dressing(m)}${height ? ` ${moduleHeight(height)}` : ""}`;
  const away = hidden ? " hidden" : "";
  if (!ctx.editing) {
    return `<article class="${frame}" data-module="${escapeAttr(m.id)}"${away}>
      ${head}${inner}
    </article>`;
  }
  const selected = ctx.selected === m.id;
  return `<article class="${frame}${selected ? " is-selected" : ""}"
      data-module="${escapeAttr(m.id)}"${away} tabindex="0" aria-label="${escapeAttr(moduleLabel(m, text))}">
    ${moduleTools(m, text)}
    ${head}${inner}
    ${heightHandle(height, text, "landing.resizeRow")}
  </article>`;
}

function moduleBody(m: LandingModule, ctx: LandingContext, text: Text): string {
  const data = ctx.content[m.id];
  switch (m.kind) {
    case "heading":
      return heading(m, ctx, text);
    case "text":
      return words(m, ctx, text);
    case "search":
      return search(text);
    case "boards":
      return boards(m, (data as LandingBoard[] | undefined) ?? [], text, ctx.project);
    case "reports":
      return reports(m, (data as LandingReport[] | undefined) ?? [], ctx, text);
    case "roadmap":
      return roadmap(m, (data as LandingRoadmap | undefined) ?? null, ctx, text);
    case "statistics":
      return statistics(m, (data as LandingCounts | undefined) ?? null, text);
    case "links":
      return links(m, ctx, text);
    case "image":
      return picture(m, ctx, text);
    case "calendar":
      return data ? designs.calendar(m, data as LandingMonth, text) : emptyState(text.t("landing.noneCounted"), icons.clock(28));
  }
}

// --- editing ----------------------------------------------------------------

/** What a module is called in the editor, whatever it shows. */
export function moduleLabel(m: LandingModule, text: Text): string {
  return (m.name ?? "").trim() || kindName(m, text) || text.t(KIND_NAMES[m.kind]);
}

/** Every kind's name in the editor, for the picker and the panel. */
export const KIND_NAMES: Record<LandingKind, string> = {
  heading: "landing.kindHeading",
  text: "landing.kindText",
  search: "landing.kindSearch",
  boards: "landing.kindBoards",
  reports: "landing.kindReports",
  roadmap: "landing.kindRoadmap",
  statistics: "landing.kindStatistics",
  links: "landing.kindLinks",
  image: "landing.kindImage",
  calendar: "landing.kindCalendar",
};

function tool(act: string, label: string, icon: string, attrs = ""): string {
  return `<button type="button" class="lpe-tool" data-act="${escapeAttr(act)}" ${attrs}
    title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">${icon}</button>`;
}

/**
 * A band's controls, on its top edge while it is pointed at or chosen. Moving
 * is by button rather than by dragging: a band is the size of the window, and
 * dragging one past another means scrolling while holding it.
 */
function bandTools(text: Text): string {
  return `<div class="lpe-tools lpe-band-tools">
    <button type="button" class="lpe-tag" data-act="select">${icons.section(13)}<span>${escapeHTML(
      text.t("landing.section"),
    )}</span></button>
    ${tool("up", text.t("landing.moveUp"), icons.chevron(14), 'data-turn="up"')}
    ${tool("down", text.t("landing.moveDown"), icons.chevron(14), 'data-turn="down"')}
    ${tool("copy", text.t("landing.duplicate"), icons.copy(14))}
    ${tool("remove", text.t("action.remove"), icons.remove(14), 'data-danger="1"')}
  </div>`;
}

/**
 * The lower edge of a section or of a module, which is taken and pulled to make it taller or shorter. A separator,
 * so the arrow keys move it as well.
 */
function heightHandle(height: number, text: Text, words: "landing.resize" | "landing.resizeRow"): string {
  const label = escapeAttr(text.t(words));
  return `<div class="lpe-height" data-height role="separator" aria-orientation="horizontal" tabindex="0"
      aria-label="${label}" title="${label}" aria-valuemin="${BAND_HEIGHT.min}" aria-valuemax="${BAND_HEIGHT.max}"${
        height ? ` aria-valuenow="${height}"` : ""
      }><span class="lpe-height-grip">${icons.resize(13)}<output>${height ? escapeHTML(text.number(height)) : ""}</output></span></div>`;
}

/** The line between two columns, which is pulled to give one what the other loses. */
function splitHandle(parts: number[], at: number, text: Text): string {
  if (parts.length < 2) return "";
  const label = escapeAttr(text.t("landing.resizeColumns"));
  return `<div class="lpe-split" data-split="${at}" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${label}" title="${label}"
      aria-valuemin="${MIN_SPLIT}" aria-valuemax="${parts[at]! + parts[at + 1]! - MIN_SPLIT}" aria-valuenow="${parts[at]}"><output></output></div>`;
}

/** What each width of a section is called. */
export function widthName(w: LandingWidth, text: Text): string {
  const names = { "": "landing.widthPage", narrow: "landing.widthNarrow", wide: "landing.widthWide", full: "landing.widthFull" };
  return text.t(names[w]);
}

/** The two sides of a section, which are pulled to make it narrower or wider. */
function widthHandles(b: LandingBand, text: Text): string {
  const label = escapeAttr(text.t("landing.resizeWidth"));
  const w = b.width ?? "";
  return ["start", "end"]
    .map(
      (side) => `<div class="lpe-side is-${side}" data-side="${side}" role="slider" tabindex="0" aria-label="${label}" title="${label}"
        aria-valuemin="0" aria-valuemax="${BAND_WIDTHS.length - 1}" aria-valuenow="${BAND_WIDTHS.indexOf(w)}" aria-valuetext="${escapeAttr(widthName(w, text))}"></div>`,
    )
    .join("");
}

/**
 * A module's controls. The grip is the only thing that drags: the rest of the
 * module is where its words are selected and typed, and a whole module that
 * drags turns every attempt to select a sentence into a move.
 */
function moduleTools(m: LandingModule, text: Text): string {
  return `<div class="lpe-tools lpe-mod-tools">
    <span class="lpe-grip" draggable="true" data-grip="${escapeAttr(m.id)}"
          title="${escapeAttr(text.t("landing.drag"))}" aria-hidden="true">${icons.grip(14)}</span>
    ${tool("copy", text.t("landing.duplicate"), icons.copy(14))}
    ${tool("remove", text.t("action.remove"), icons.remove(14), 'data-danger="1"')}
  </div>`;
}

function addModule(bandID: string, column: number, empty: boolean, text: Text): string {
  return `<button type="button" class="lpe-add${empty ? " empty" : ""}"
      data-add-module="${escapeAttr(bandID)}" data-column="${column}">
    ${icons.add(14)}<span>${escapeHTML(text.t("landing.addModule"))}</span>
  </button>`;
}

function insertBand(at: number, text: Text): string {
  return `<div class="lpe-insert">
    <button type="button" data-add-band="${at}">${icons.add(13)}<span>${escapeHTML(
      text.t("landing.addSection"),
    )}</span></button>
  </div>`;
}

// --- the modules ------------------------------------------------------------

/**
 * The top of the page: who this is, one line about it, and — on the default
 * page — the search that finds a report before somebody writes it again.
 *
 * An empty title and line are the installation's own name and tagline, so the
 * default page says who it belongs to without storing it twice.
 */
/**
 * The installation's mark, bare, as the About screen draws it: no tile around
 * it. Three sizes, chosen in the module; empty is About's own.
 */
const LOGO_PX = { small: 56, "": 80, large: 120 } as const;
function logo(src: string | undefined, size: "" | "small" | "large"): string {
  const px = LOGO_PX[size] ?? LOGO_PX[""];
  const url = src && src.trim() !== "" ? src : "/logo.svg";
  return `<img class="lp-logo${size ? ` logo-${size}` : ""}" src="${escapeAttr(url)}" alt="" width="${px}" height="${px}" />`;
}

function heading(m: LandingModule, ctx: LandingContext, text: Text): string {
  const words = headingWords(m, ctx.instance, text);
  const title = (m.title ?? "").trim() || words.title;
  const subtitle = (m.subtitle ?? "").trim() || words.subtitle;
  // Written where it is read while editing, like the words of a text module.
  const editable = (field: "title" | "subtitle") =>
    ctx.editing ? ` contenteditable="true" spellcheck="true" data-field="${field}" data-for="${escapeAttr(m.id)}"` : "";
  return `<div class="lp-heading${m.align === "start" ? " align-start" : ""}">
    ${m.hide_logo ? "" : logo(ctx.instance.logo, m.logo_size ?? "")}
    <h1${editable("title")}>${escapeHTML(title)}</h1>
    <p class="lp-subtitle"${editable("subtitle")}>${escapeHTML(subtitle)}</p>
    ${m.variant === "composer" ? designs.composer(m.id, (ctx.content[m.id] as LandingBoard[] | undefined) ?? [], text) : ""}
    ${m.with_search ? search(text) : ""}
    ${headingLinks(m, ctx, text)}
  </div>`;
}

/** The buttons and links under a heading, or the line of them that crosses a masthead with today's date. */
function headingLinks(m: LandingModule, ctx: LandingContext, text: Text): string {
  const all = (m.links ?? []).map((l) => linkTag(l, ctx, text)).join("");
  if (m.variant === "masthead") {
    return `<div class="lp-rule-line"><span>${escapeHTML(text.date(Math.floor(Date.now() / 1000)))}</span><nav>${all}</nav></div>`;
  }
  return all ? `<div class="lp-buttons">${all}</div>` : "";
}

/** What a theme's heading says until the operator writes something, by its id: a title, and a line or the tagline. */
const HEADINGS: Record<string, { title: string; line?: string }> = Object.fromEntries(
  ["doors", "orbit", "path", "podium", "chat", "pulse", "deck", "bubbles", "notes", "calendar", "ring"].map((id) => {
    const key = `landing.say${id[0]!.toUpperCase()}${id.slice(1)}`;
    return [`heading-${id}`, { title: key, line: `${key}Line` }];
  }),
);

/**
 * The words a heading falls back to: the installation's name and tagline, or what its theme says. Looked up by id like
 * the default page's, so a page nobody wrote on reads in the visitor's language.
 */
export function headingWords(m: Pick<LandingModule, "id">, instance: { name?: string }, text: Text): { title: string; subtitle: string } {
  const name = instance.name || text.t("app.name");
  const own = HEADINGS[m.id];
  return {
    title: own ? text.t(own.title, { name }) : name,
    subtitle: text.t(own?.line ?? "app.tagline"),
  };
}

/**
 * The search a visitor meets before the form. Results appear as they type; the
 * last line is always the way to write a new report, so finding nothing is a
 * step forward rather than a dead end.
 */
function search(text: Text): string {
  return `<form class="lp-search" role="search" data-landing-search>
    <span class="lp-search-icon" aria-hidden="true">${icons.search(18)}</span>
    <input type="search" name="q" autocomplete="off"
           placeholder="${escapeAttr(text.t("landing.searchPlaceholder"))}"
           aria-label="${escapeAttr(text.t("landing.searchPlaceholder"))}" />
    <div class="lp-results" role="listbox" hidden></div>
  </form>`;
}

/**
 * The operator's words, written where they are seen.
 *
 * The markup is printed rather than escaped, which is the one place on this
 * page that happens — and it is safe because the server runs its markup policy
 * over this field on the way in and on the way out. See landing/clean.go.
 */
function words(m: LandingModule, ctx: LandingContext, text: Text): string {
  const written = (m.body ?? "").trim();
  const fallback = defaultWords(m.id, text);
  const inner =
    written !== ""
      ? written
      : fallback || (ctx.editing ? `<p class="words-prompt">${escapeHTML(text.t("landing.writeHere"))}</p>` : "");
  // A point of the default page keeps its mark outside the words, so writing
  // over the words does not take it away: the markup policy keeps no pictures
  // drawn in SVG, and the mark belongs to the module, not to what it says.
  const point = POINTS[m.id];
  return `<div class="words${m.tone ? ` tone-${escapeAttr(m.tone)}` : ""}${point ? " point" : ""}">
    ${point ? `<span class="point-icon" aria-hidden="true">${point.icon()}</span>` : ""}
    <div class="words-box"${ctx.editing ? ` contenteditable="true" data-words-body="${escapeAttr(m.id)}"` : ""}
         data-words-empty="${written === "" ? "1" : "0"}">${inner}</div>
  </div>`;
}

/**
 * Where to report: the boards, as cards or as a list, grouped under their
 * organisation when there is more than one.
 */
export function boards(m: LandingModule, rows: LandingBoard[], text: Text, chosen = ""): string {
  if (rows.length === 0) return emptyState(text.t("landing.noBoards"), icons.repository(28));
  if (m.variant === "filter") return boardFilter(rows, chosen, text);
  // These draw the projects as one set, whatever organisation each belongs to.
  if (m.variant === "orbit") return designs.orbit(rows, text) + moreBoards(m, rows, text);
  if (m.variant === "chapters") return designs.chapters(m.id, rows, (s) => standingBar(s, text), text) + moreBoards(m, rows, text);
  const orgs = [...new Set(rows.map((r) => r.org))];
  const draw = (list: LandingBoard[]) =>
    m.variant === "covers"
      ? designs.covers(list, (s) => standingBar(s, text), text)
      : m.variant === "progress"
      ? `<ul class="lp-prog">${list.map((b) => boardProgress(b, text)).join("")}</ul>`
      : m.display === "list"
      ? `<ul class="lp-rows">${list
          .map(
            (b) => `<li><a class="brief" href="/${escapeAttr(b.org)}/${escapeAttr(b.slug)}">
              ${markOf(b.name, b.icon, "lp-board-mark")}
              <span class="brief-title">${escapeHTML(b.name)}</span>
              ${accepts(b, text)}
            </a></li>`,
          )
          .join("")}</ul>`
      : `<ul class="lp-cards">${list
          .map(
            (b) => `<li><a class="lp-card" href="/${escapeAttr(b.org)}/${escapeAttr(b.slug)}">
              ${markOf(b.name, b.icon, "lp-board-mark")}
              <span class="lp-card-body">
                <span class="lp-card-title">${escapeHTML(b.name)}</span>
                ${accepts(b, text)}
              </span>
              <span class="lp-card-go" aria-hidden="true">${icons.chevron(16)}</span>
            </a></li>`,
          )
          .join("")}</ul>`;
  const rest = (inOrg: LandingBoard[]) => moreBoards(m, inOrg, text);
  if (orgs.length < 2) return draw(rows) + rest(rows);
  return orgs
    .map((slug) => {
      const inOrg = rows.filter((r) => r.org === slug);
      return `<div class="lp-org">
        <div class="lp-org-head">
          ${markOf(inOrg[0]?.org_name ?? slug, undefined, "lp-org-mark")}
          <h3 class="lp-org-name">${escapeHTML(inOrg[0]?.org_name ?? slug)}</h3>
          <span class="lp-org-count">${escapeHTML(text.number(inOrg[0]?.org_total ?? inOrg.length))}</span>
        </div>
        ${draw(inOrg)}${rest(inOrg)}
      </div>`;
    })
    .join("");
}

/** What there is beyond the projects shown, and the way to all of them. */
function moreBoards(m: LandingModule, shown: LandingBoard[], text: Text): string {
  if (m.hide_more) return "";
  const orgs = new Set(shown.map((b) => b.org)).size;
  // Under one organisation's projects the panel holds that organisation's.
  const board = m.variant !== "orbit" && m.variant !== "chapters" && orgs === 1 ? shown[0]!.org : undefined;
  return seeAll({ id: m.id, title: text.t("portal.boards"), mark: "projects", board }, shown.length, shown[0]?.org_total ?? shown.length, text, true);
}

/** The projects as a choice: the rest of the page answers for the one chosen, or for all of them. */
function boardFilter(rows: LandingBoard[], chosen: string, text: Text): string {
  const chip = (href: string, on: boolean, name: string) =>
    `<li><a class="lp-chip${on ? " on" : ""}" href="${escapeAttr(href)}"${on ? ' aria-current="true"' : ""}>${escapeHTML(name)}</a></li>`;
  return `<ul class="lp-filter">${chip("/", !chosen, text.t("board.all"))}${rows
    .map((b) => chip(`/?project=${b.org}/${b.slug}`, chosen === `${b.org}/${b.slug}`, b.name))
    .join("")}</ul>`;
}

const STANDING: Array<[keyof LandingStanding, string]> = [
  ["done", "status.done"],
  ["in_progress", "status.in_progress"],
  ["planned", "status.planned"],
  ["new", "landing.countOpen"],
];

const standingTotal = (s: LandingStanding) => STANDING.reduce((n, [key]) => n + s[key], 0);

/**
 * How far along a set of reports is, as one bar in the colours of the states. Drawn in SVG because a width that comes
 * from the data would otherwise be an inline style, which the page's policy refuses.
 */
function standingBar(s: LandingStanding, text: Text): string {
  const total = standingTotal(s);
  const label = STANDING.map(([key, name]) => `${text.t(name)} ${text.number(s[key])}`).join(", ");
  let at = 0;
  const parts = STANDING.map(([key]) => {
    const width = total ? (s[key] / total) * 100 : 0;
    const x = at;
    at += width;
    return width ? `<rect class="st-${key}" x="${x.toFixed(2)}" y="0" width="${width.toFixed(2)}" height="8"/>` : "";
  }).join("");
  return `<svg class="lp-bar" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label="${escapeAttr(label)}">${parts}</svg>`;
}

/** What each colour of the bar is, with its number. */
function standingLegend(s: LandingStanding, text: Text): string {
  return `<ul class="lp-legend">${STANDING.map(
    ([key, name]) => `<li><i class="st-${key}" aria-hidden="true"></i>${escapeHTML(text.t(name))} <b>${escapeHTML(text.number(s[key]))}</b></li>`,
  ).join("")}</ul>`;
}

/** A project as a line of its own: how much of what it was told is done, and the bar of the rest. */
function boardProgress(b: LandingBoard, text: Text): string {
  const s = b.standing ?? { new: 0, planned: 0, in_progress: 0, done: 0 };
  const total = standingTotal(s);
  const share = total ? Math.round((s.done / total) * 100) : 0;
  return `<li><a class="lp-prog-row" href="/${escapeAttr(b.org)}/${escapeAttr(b.slug)}">
    ${markOf(b.name, b.icon, "lp-board-mark")}
    <span class="lp-prog-name">${escapeHTML(b.name)}</span>
    <span class="lp-prog-bar">${standingBar(s, text)}${standingLegend(s, text)}</span>
    <span class="lp-prog-share">${escapeHTML(text.t("landing.percentDone", { n: text.number(share) }))}</span>
  </a></li>`;
}

/**
 * What a board takes, as the marks of its kinds, each with how many it has had,
 * answered or not: a count of what is open sits at zero on a team that keeps up,
 * and reads as nothing ever being done. A kind the board does not take has no
 * mark, so a missing one is never read as a zero.
 */
function accepts(b: LandingBoard, text: Text): string {
  const mark = (kind: "bug" | "idea", total: number) => {
    const name = text.t(`kind.${kind}`);
    const label = `${name} ${text.number(total)}`;
    return `<span class="kind kind-${kind}" role="img" title="${escapeAttr(label)}"
       aria-label="${escapeAttr(label)}">${kind === "bug" ? icons.bug(14) : icons.idea(14)}<span>${escapeHTML(text.number(total))}</span></span>`;
  };
  return `<span class="lp-accepts">${b.accepts_bugs ? mark("bug", b.total_bugs ?? 0) : ""}${b.accepts_ideas ? mark("idea", b.total_ideas ?? 0) : ""}</span>`;
}

/**
 * A list of reports. Which one decides the row: votes lead the most voted, the
 * date closes what was resolved — "done last week" and "done in 2019" say
 * opposite things — and the rest name their board.
 */
function reports(m: LandingModule, rows: LandingReport[], ctx: LandingContext, text: Text): string {
  // A door and a wall of notes are there before anybody has said anything: they are the way in.
  const start = m.variant === "door" || m.variant === "notes" ? reportLink(m.type === "bug" ? "bug" : "idea", ctx, text) : null;
  const w: designs.Whole = { tally: ctx.tallies?.[m.id], state: ctx.states?.[m.id] ?? "", name: listName(m, text) };
  if (m.variant === "door") return designs.door(m, rows, start, w, text);
  if (m.variant === "notes" && start) return designs.notes(m, rows, start, w, text);
  if (rows.length === 0) {
    const empty =
      m.show === "recently_done"
        ? "landing.noneDone"
        : m.show === "latest"
          ? "landing.noneYet"
          : m.show === "planned"
            ? "landing.noneComing"
            : "landing.noVotes";
    return emptyState(text.t(empty), icons.queue(28));
  }
  switch (m.variant) {
    case "podium":
      return designs.podium(m, rows, w, text);
    case "chat":
      return designs.chat(m, rows, w, text);
    case "deck":
      return designs.deck(m, rows, w, text);
    case "bubbles":
      return designs.bubbles(m, rows, w, text);
    case "notes":
      return designs.notes(m, rows, null, w, text);
  }
  // The rest of the list opens over the page. What was resolved is named after its state, which its panel can leave.
  const total = w.tally ? totalOf(w.tally) : rows.length;
  const ask = m.show === "recently_done" ? { id: m.id, state: "done" } : { id: m.id, title: w.name, mark: "list" as const };
  return `${reportList(m, rows, text)}
    ${m.hide_more ? "" : seeAll(ask, rows.length, total, text, true)}`;
}

/** Where a problem or an idea is written from this page, as the attributes of a link. */
function reportLink(kind: "bug" | "idea", ctx: LandingContext, text: Text): designs.ReportLink {
  const l: LandingLink = { label: "", to: kind };
  const r = readyLink(l, ctx, text);
  return r ? { attrs: linkAttrs(l, r), label: r.label } : null;
}

/** The rows of a list, in the design its module is drawn in. Most designs are the usual rows dressed otherwise. */
function reportList(m: LandingModule, rows: LandingReport[], text: Text): string {
  const usual = (list: LandingReport[]) => `<ul class="lp-rows">${list.map((r) => reportRow(m, r, text)).join("")}</ul>`;
  const href = (r: LandingReport) => `/i/${escapeAttr(r.public_id)}`;
  const day = (r: LandingReport) => r.closed_at ?? r.changed_at;
  const state = (r: LandingReport) =>
    r.status ? `<span class="status status-${escapeAttr(r.status)}">${escapeHTML(text.t(`status.${r.status}`))}</span>` : "";
  const score = (r: LandingReport) => `<span class="score"><span class="count">${escapeHTML(text.number(r.votes))}</span></span>`;
  const sub = (r: LandingReport) =>
    [m.hide_project ? "" : r.board, `${text.number(r.votes)} ${text.t("roadmap.votes")}`].filter(Boolean).map(escapeHTML).join(" · ");
  switch (m.variant) {
    case "table":
      return `<ul class="lp-table">${rows
        .map(
          (r) => `<li><a href="${href(r)}">${score(r)}
            <span class="brief-text"><span class="brief-title">${escapeHTML(r.title)}</span>${
              m.hide_project ? "" : `<span class="brief-project">${escapeHTML(r.board)}</span>`
            }</span>
            ${state(r)}${m.date === "hide" || !day(r) ? "" : `<span class="when">${escapeHTML(text.shortDate(day(r)!))}</span>`}</a></li>`,
        )
        .join("")}</ul>`;
    case "featured": {
      const [first, ...rest] = rows;
      return `<a class="lp-lead" href="${href(first!)}">
          ${state(first!)}
          <span class="lp-lead-title">${escapeHTML(first!.title)}</span>
          ${first!.excerpt ? `<span class="lp-lead-words">${escapeHTML(first!.excerpt)}</span>` : ""}
          <span class="lp-lead-foot">${score(first!)}<span><b>${escapeHTML(m.hide_project ? "" : first!.board)}</b>${
            m.date !== "hide" && day(first!) ? `<span class="when">${escapeHTML(text.date(day(first!)!))}</span>` : ""
          }</span></span>
        </a>${rest.length ? usual(rest) : ""}`;
    }
    case "headlines":
      return `<ul class="lp-news">${rows
        .map((r) => `<li><a href="${href(r)}">${state(r)}<span class="lp-news-title">${escapeHTML(r.title)}</span><span class="when">${sub(r)}</span></a></li>`)
        .join("")}</ul>`;
    case "axis":
    case "months": {
      // By month, newest first as the server sent them; one that says no day stays with the one before it.
      const months: Array<{ name: string; rows: LandingReport[] }> = [];
      for (const r of rows) {
        const name = day(r) ? text.month(day(r)!) : (months.at(-1)?.name ?? "");
        if (months.at(-1)?.name === name) months.at(-1)!.rows.push(r);
        else months.push({ name, rows: [r] });
      }
      return `<div class="lp-time">${months
        .map(
          (g) => `<section class="lp-time-month"><h4>${escapeHTML(g.name)}</h4><ul>${g.rows
            .map(
              (r) => `<li><a href="${href(r)}"><span class="lp-time-top">${state(r)}${
                day(r) ? `<span class="when">${escapeHTML(text.shortDate(day(r)!))}</span>` : ""
              }</span><span class="lp-time-title">${escapeHTML(r.title)}</span><span class="when">${sub(r)}</span></a></li>`,
            )
            .join("")}</ul></section>`,
        )
        .join("")}</div>`;
    }
    default:
      return usual(rows);
  }
}

/**
 * One row of a list of reports, as its module is set to draw it. What starts the row, the project under the
 * title, the state and the day are each the operator's choice; left alone, the votes lead the most voted, a mark of
 * the kind leads the rest, every row names its project, and the date closes what was resolved.
 */
export function reportRow(m: Pick<LandingModule, "show" | "lead" | "hide_project" | "show_status" | "date">, r: LandingReport, text: Text): string {
  const lead = m.lead || (!m.show || m.show === "most_voted" ? "votes" : "kind");
  const start =
    lead === "votes"
      ? `<span class="score small"><span class="count">${escapeHTML(text.number(r.votes))}</span></span>`
      : lead === "kind"
        ? kindMark(r.kind)
        : "";
  const project = !m.hide_project && r.board ? `<span class="brief-project">${escapeHTML(r.board)}</span>` : "";
  const state = m.show_status && r.status ? `<span class="status status-${escapeAttr(r.status)}">${escapeHTML(text.t(`status.${r.status}`))}</span>` : "";
  const day = m.date === "show" || (!m.date && m.show === "recently_done") ? (r.closed_at ?? r.changed_at) : undefined;
  const tail = day ? `<span class="when">${escapeHTML(text.date(day))}</span>` : "";
  return `<li><a class="brief${start ? "" : " no-lead"}" href="/i/${escapeAttr(r.public_id)}">
    ${start}<span class="brief-text"><span class="brief-title">${escapeHTML(r.title)}</span>${
      project || state ? `<span class="brief-sub">${project}${state}</span>` : ""
    }</span>${tail}
  </a></li>`;
}

/**
 * The roadmap, in the three columns a board's own roadmap uses. Side by side
 * when the module is wide enough and stacked when it is not — decided by the
 * module's own width, so it reads the same in a full band and in a narrow
 * column.
 */
function roadmap(m: LandingModule, columns: LandingRoadmap | null, ctx: LandingContext, text: Text): string {
  if (m.variant === "path" && columns) return designs.path(m.id, columns, ctx.tallies?.[m.id], text);
  if (m.variant === "board" && columns) return wholeBoard(columns, text);
  const names: Array<[keyof LandingRoadmap, string]> = [
    ["planned", text.t("roadmap.planned")],
    ["in_progress", text.t("roadmap.in_progress")],
    ["done", text.t("roadmap.done")],
  ];
  if (!columns || !names.some(([key]) => (columns[key]?.length ?? 0) > 0)) {
    return emptyState(text.t("landing.noneComing"), icons.open(28));
  }
  return `<div class="lp-roadmap">${names
    .map(
      ([key, title]) => `<div class="lp-roadmap-col">
        <p class="column-name">${escapeHTML(title)}</p>
        ${
          (columns[key] ?? []).length === 0
            ? `<p class="hint">—</p>`
            : `<ul class="lp-rows">${(columns[key] ?? [])
                .map(
                  (r) => `<li><a class="brief" href="/i/${escapeAttr(r.public_id)}">
                    ${kindMark(r.kind)}<span class="brief-title">${escapeHTML(r.title)}</span>
                  </a></li>`,
                )
                .join("")}</ul>`
        }
      </div>`,
    )
    .join("")}</div>`;
}

/** The roadmap as a board: four columns of cards, from what is open to what is done, each in its state's colour. */
function wholeBoard(columns: LandingRoadmap, text: Text): string {
  const names: Array<[keyof LandingRoadmap, string]> = [
    ["open", text.t("landing.countOpen")],
    ["planned", text.t("roadmap.planned")],
    ["in_progress", text.t("roadmap.in_progress")],
    ["done", text.t("roadmap.done")],
  ];
  if (!names.some(([key]) => (columns[key]?.length ?? 0) > 0)) return emptyState(text.t("landing.noneComing"), icons.open(28));
  return `<div class="lp-kan">${names
    .map(
      ([key, name]) => `<section class="lp-kan-col k-${key}">
        <h4>${escapeHTML(name)}</h4>
        ${(columns[key] ?? [])
          .map(
            (r) => `<a class="lp-kan-card" href="/i/${escapeAttr(r.public_id)}">
              <span class="lp-kan-title">${escapeHTML(r.title)}</span>
              <span class="lp-kan-foot"><span>${escapeHTML(r.board)}</span><b>${escapeHTML(text.number(r.votes))} ${escapeHTML(text.t("roadmap.votes"))}</b></span>
            </a>`,
          )
          .join("") || `<p class="lp-kan-none">—</p>`}
      </section>`,
    )
    .join("")}</div>`;
}

/** A report under the month it came in or was resolved in. */
export const monthRow = (r: LandingReport, text: Text): string => reportRow({ show: "latest", date: "hide", lead: "votes" }, r, text);

/** What one figure is called. */
function figureName(figure: string, text: Text): string {
  return text.t(`landing.count${figure[0]!.toUpperCase()}${figure.slice(1)}`);
}

/**
 * How much came in and where it got to. Never three zeroes: with nothing
 * published the server sends nothing and this says there is nothing to count.
 */
function statistics(m: LandingModule, counts: LandingCounts | null, text: Text): string {
  if (!counts) return emptyState(text.t("landing.noneCounted"), icons.overview(28));
  if (m.variant === "pulse" && counts.months) return designs.pulse(m.id, counts, (r) => monthRow(r, text), text);
  if (m.variant === "ring" && counts.standing) {
    return designs.ring(m.id, counts, (r) => reportRow({ show: "latest", date: "show", lead: "votes" }, r, text), text);
  }
  if (m.figure) return `<p class="lp-figure-one">${escapeHTML(text.number(counts[m.figure] ?? 0))}</p>`;
  if (m.variant === "progress" && counts.standing) {
    return `<div class="lp-standing">${standingBar(counts.standing, text)}${standingLegend(counts.standing, text)}</div>`;
  }
  const figure = (value: number, label: string) =>
    `<div class="lp-stat">
      <span class="lp-stat-number">${escapeHTML(text.number(value))}</span>
      <span class="lp-stat-label">${escapeHTML(label)}</span>
    </div>`;
  return `<div class="lp-stats">
    ${figure(counts.received, text.t("landing.countReceived"))}
    ${figure(counts.open, text.t("landing.countOpen"))}
    ${figure(counts.done, text.t("landing.countDone"))}
  </div>`;
}

/** Where a link goes, as an address this page can put in an href. */
export function linkHref(l: LandingLink): string {
  const [org, board] = (l.scope ?? "").split("/");
  switch (l.to) {
    case "form":
      return `/${org}/${board}/new`;
    case "board":
      return `/${org}/${board}`;
    case "roadmap":
      return `/${org}/${board}/roadmap`;
    case "bug":
    case "idea":
    case "section":
      return `#${encodeURIComponent(l.scope ?? "")}`;
    default:
      return l.url ?? "#";
  }
}

/** A band or a module of the page by its id, with what it is called and drawn with. */
function placeOf(id: string, ctx: LandingContext, text: Text): { name: string; icon: string; kind: string } | null {
  for (const b of ctx.page?.bands ?? []) {
    const m = b.cells.flat().find((x) => x.id === id);
    if (m) return { name: moduleLabel(m, text), icon: kindIcon(m), kind: m.kind };
    if (b.id === id) return { name: (b.name ?? "").trim() || defaultBandWords(b.id, text).name || text.t("landing.section"), icon: icons.section(16), kind: "" };
  }
  return null;
}

/** The list of projects a report can be started from: the first on the page. */
function whereToReport(ctx: LandingContext): { id: string; rows: LandingBoard[] } | null {
  const m = (ctx.page?.bands ?? []).flatMap((b) => b.cells.flat()).find((x) => x.kind === "boards");
  return m ? { id: m.id, rows: (ctx.content[m.id] as LandingBoard[] | undefined) ?? [] } : null;
}

interface ReadyLink {
  href: string;
  /** The place on this page it scrolls to, or "". */
  goto: string;
  label: string;
  about: string;
  icon: string;
}

/**
 * A link ready to draw, or null when there is nowhere for it to go: a section that was removed, or a report with no
 * list of projects on the page. While editing it is drawn all the same, because it is where the operator fixes it.
 */
function readyLink(l: LandingLink, ctx: LandingContext, text: Text): ReadyLink | null {
  const chosen = l.icon ? (icons as Record<string, ((s?: number) => string) | undefined>)[l.icon]?.(18) : undefined;
  const label = l.label.trim();
  const about = (l.about ?? "").trim();
  if (l.to === "section") {
    const place = placeOf(l.scope ?? "", ctx, text);
    if (!place && !ctx.editing) return null;
    return {
      href: linkHref(l),
      goto: l.scope ?? "",
      label: label || place?.name || text.t("landing.section"),
      about: about || (place?.kind === "roadmap" ? text.t("landing.roadmapAbout") : ""),
      icon: chosen ?? place?.icon ?? icons.section(18),
    };
  }
  if (l.to === "bug" || l.to === "idea") {
    const where = whereToReport(ctx);
    if (!where && !ctx.editing) return null;
    const only = where?.rows.length === 1 && (where.rows[0]!.org_total ?? 1) < 2 ? where.rows[0]! : null;
    return {
      href: only ? `/${only.org}/${only.slug}/new` : `#${encodeURIComponent(where?.id ?? "")}`,
      goto: only ? "" : (where?.id ?? ""),
      label: label || text.t(l.to === "bug" ? "landing.reportBug" : "landing.reportIdea"),
      about: about || text.t(l.to === "bug" ? "landing.reportBugAbout" : "landing.reportIdeaAbout"),
      icon: chosen ?? (l.to === "bug" ? icons.bug(18) : icons.idea(18)),
    };
  }
  const icon = { form: icons.add, board: icons.repository, roadmap: icons.open, url: icons.link }[l.to](18);
  return { href: linkHref(l), goto: "", label, about, icon: chosen ?? icon };
}

function linkAttrs(l: LandingLink, r: ReadyLink): string {
  // Which of the two it is goes with the link, so the form opens on it.
  const kind = l.to === "bug" || l.to === "idea" ? ` data-report="${l.to}"` : "";
  return `href="${escapeAttr(r.href)}"${kind}${r.goto ? ` data-goto="${escapeAttr(r.goto)}"` : ""}${
    l.to === "url" ? ` target="_blank" rel="noopener noreferrer"` : ""
  }`;
}

function linkTag(l: LandingLink, ctx: LandingContext, text: Text): string {
  const r = readyLink(l, ctx, text);
  if (!r) return "";
  const outside = l.to === "url";
  return l.button
    ? `<a class="button primary" ${linkAttrs(l, r)}>${escapeHTML(r.label)}</a>`
    : `<a class="lp-link" ${linkAttrs(l, r)}>${escapeHTML(r.label)}${
        outside ? `<span class="lp-out" aria-hidden="true">${icons.open(13)}</span>` : ""
      }</a>`;
}

/** A short list of places, each drawn as a button or as a link. */
function links(m: LandingModule, ctx: LandingContext, text: Text): string {
  const list = m.links ?? [];
  if (list.length === 0) {
    return ctx.editing ? emptyState(text.t("landing.noLinks"), icons.link(28)) : "";
  }
  if (m.variant === "cards" || m.variant === "menu") {
    const cards = m.variant === "cards";
    return `<ul class="${cards ? "lp-acts" : "lp-menu"}">${list
      .map((l) => {
        const r = readyLink(l, ctx, text);
        return r
          ? `<li><a ${linkAttrs(l, r)}><span class="lp-act-icon" aria-hidden="true">${r.icon}</span><b>${escapeHTML(r.label)}</b>${
              cards && r.about ? `<span>${escapeHTML(r.about)}</span>` : ""
            }</a></li>`
          : "";
      })
      .join("")}</ul>`;
  }
  if (m.variant === "callout") {
    return `${m.hide_name ? "" : `<h3 class="lp-callout">${escapeHTML((m.name ?? "").trim() || kindName(m, text))}</h3>`}
      <div class="lp-buttons">${list.map((l) => linkTag(l, ctx, text)).join("")}</div>`;
  }
  const buttons = list.filter((l) => l.button);
  const plain = list.filter((l) => !l.button);
  return `${buttons.length ? `<div class="lp-buttons">${buttons.map((l) => linkTag(l, ctx, text)).join("")}</div>` : ""}
    ${plain.length ? `<ul class="lp-links">${plain.map((l) => `<li>${linkTag(l, ctx, text)}</li>`).join("")}</ul>` : ""}`;
}

/** One picture, with its description and an optional caption under it. */
function picture(m: LandingModule, ctx: LandingContext, text: Text): string {
  if (!m.image) {
    return ctx.editing ? emptyState(text.t("landing.noImage"), icons.image(28)) : "";
  }
  return `<figure class="lp-figure">
    <img src="${escapeAttr(m.image)}" alt="${escapeAttr(m.alt ?? "")}" loading="lazy" />
    ${m.caption ? `<figcaption>${escapeHTML(m.caption)}</figcaption>` : ""}
  </figure>`;
}

/** The foot of the page: whose it is, the operator's links, and what runs it. */
/**
 * The foot of the page: whose it is, a line of the operator's words, their
 * links, and what runs it — each of them the operator's to keep or drop.
 *
 * A foot with nothing left in it is not drawn for visitors. While editing it
 * always is, with its line written in place, because it is where the operator
 * clicks to get it back.
 */
/**
 * Where "Made with LastHelp" leads: the product's page on the house's site,
 * where somebody who liked this page can find what it runs on.
 */
export const PRODUCT_PAGE = "https://codigosh.com/projects/lasthelp/";

function footer(s: LandingSettings, ctx: LandingContext, text: Text): string {
  const links = s.footer ?? [];
  const words = (s.footer_text ?? "").trim();
  const brand = !s.footer_hide_brand;
  const credit = !s.footer_hide_credit;
  if (!ctx.editing && !brand && !words && !links.length && !credit) return "";
  const selected = ctx.editing && ctx.selected === FOOTER_ID;
  const line = ctx.editing
    ? `<span class="lp-footer-text" contenteditable="true" spellcheck="true" data-footer-text
         data-placeholder="${escapeAttr(text.t("landing.footerTextPlaceholder"))}">${escapeHTML(words)}</span>`
    : words
      ? `<span class="lp-footer-text">${escapeHTML(words)}</span>`
      : "";
  return `<footer class="lp-footer${selected ? " is-selected" : ""}"${ctx.editing ? ` data-footer tabindex="-1"` : ""}>
    ${
      ctx.editing
        ? `<div class="lpe-tools lpe-band-tools">
            <button type="button" class="lpe-tag" data-act="select-footer">${icons.section(13)}<span>${escapeHTML(
              text.t("landing.footer"),
            )}</span></button>
          </div>`
        : ""
    }
    <div class="lp-inner">
      ${brand ? `<span class="lp-footer-name">${brandMark(ctx.instance.logo, 24)}<span>${escapeHTML(ctx.instance.name || text.t("app.name"))}</span></span>` : ""}
      ${line}
      ${links.length ? `<nav class="lp-footer-links">${links.map((l) => linkTag(l, ctx, text)).join("")}</nav>` : ""}
      ${
        credit
          ? `<span class="lp-made">${text.markup("landing.madeWith", {
              product: `<a href="${escapeAttr(PRODUCT_PAGE)}" target="_blank" rel="noopener">LastHelp</a>`,
            })}</span>`
          : ""
      }
    </div>
  </footer>`;
}

/**
 * The same foot for every other page outside the panel: a visitor who arrives
 * straight at a project meets the operator's links, a privacy notice among
 * them, as they would on the front page.
 */
export function pageFooter(s: LandingSettings, instance: LandingContext["instance"], text: Text): string {
  return footer(s, { instance, content: {}, editing: false }, text);
}

/** One report the search found. */
export interface LandingSearchHit {
  public_id: string;
  title: string;
  kind: string;
  status: string;
  votes: number;
  board: string;
}

/**
 * What the search found, then the way to write a new report. With one board
 * that is its form; with several, a line for each, so nobody has to go and
 * find where to report after deciding nothing matched.
 */
export function searchResults(hits: LandingSearchHit[], boards: LandingBoard[], q: string, text: Text): string {
  const found = hits
    .map(
      (h) => `<a class="lp-hit" role="option" href="/i/${escapeAttr(h.public_id)}">
        ${kindMark(h.kind)}
        <span class="lp-hit-title">${escapeHTML(h.title)}</span>
        <span class="card-sub">${escapeHTML(h.board)}</span>
      </a>`,
    )
    .join("");
  const none = hits.length === 0 ? `<p class="lp-hit-none">${escapeHTML(text.t("landing.searchNone", { q }))}</p>` : "";
  const shown = boards.slice(0, 4);
  const create = shown
    .map(
      (b) => `<a class="lp-hit lp-hit-new" role="option" href="/${escapeAttr(b.org)}/${escapeAttr(b.slug)}/new">
        <span class="lp-hit-plus" aria-hidden="true">${icons.add(16)}</span>
        <span class="lp-hit-title">${escapeHTML(
          shown.length === 1 ? text.t("board.report") : text.t("landing.reportIn", { board: b.name }),
        )}</span>
      </a>`,
    )
    .join("");
  return `${found}${none}${create}`;
}

