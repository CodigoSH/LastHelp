/**
 * What every design of the front page says "there is more" with: a number in a bubble, a line that opens the whole
 * list over the page, and the states a list can be seen by.
 *
 * Pure markup. What opens the panel says which list with data attributes, and landingSheet.ts answers to them.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { icons } from "./icons";
import type { LandingStanding } from "./landing";
import type { Text } from "./templates";

/** The four places a report can be, which is what the colours of these designs say. */
export type StateKey = keyof LandingStanding;
export const STATES: StateKey[] = ["new", "planned", "in_progress", "done"];

/** How many a list holds in each state. What was turned down is only in the lists that hold it. */
export type LandingTally = LandingStanding & { declined?: number };

export const openOf = (s: LandingStanding): number => s.new + s.planned + s.in_progress;
export const totalOf = (s: LandingTally): number => openOf(s) + s.done + (s.declined ?? 0);

export function stateIcon(state: string, size = 20): string {
  switch (state) {
    case "new":
      return icons.comment(size);
    case "planned":
      return icons.clock(size);
    case "in_progress":
      return icons.update(size);
    case "done":
      return icons.check(size);
    default:
      return icons.sort(size);
  }
}

/** The most a bubble spells out: past it the number stops fitting a circle, and the list says it whole. */
const BUBBLE_MOST = 99;

/**
 * The number on the corner of a mark, and nothing when there is nothing to count. What it counts is said to whoever
 * cannot see where it sits, unless the control around it already does.
 */
export function bubble(n: number, label: string, text: Text, cls = ""): string {
  if (n <= 0) return "";
  const shown = n > BUBBLE_MOST ? `${text.number(BUBBLE_MOST)}+` : text.number(n);
  return `<span class="lp-bdg${cls ? ` ${cls}` : ""}"><span aria-hidden="true">${escapeHTML(shown)}</span>${
    label ? `<span class="visually-hidden">${escapeHTML(label)}: ${escapeHTML(text.number(n))}</span>` : ""
  }</span>`;
}

/** Which list the panel opens on, and what of it. */
export interface SheetAsk {
  /** The module the list belongs to. */
  id: string;
  /** What the panel is called. Without one it is called after the state it shows. */
  title?: string;
  mark?: "bug" | "idea" | "received" | "resolved" | "day" | "projects" | "list";
  state?: string;
  /** "org/project", when it is one project's. */
  board?: string;
  /** Two moments, in seconds, and what happened between them. */
  from?: number;
  to?: number;
  what?: "received" | "resolved";
}

/** That, as the attributes of whatever is pressed. */
export function sheetAttrs(ask: SheetAsk): string {
  return Object.entries({ ...ask, id: undefined })
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => ` data-sheet-${k}="${escapeAttr(String(v))}"`)
    .join("")
    .concat(` data-sheet="${escapeAttr(ask.id)}"`);
}

/** Reads it back. */
export function sheetAsk(el: HTMLElement): SheetAsk {
  const d = el.dataset;
  const number = (v: string | undefined) => (v === undefined ? undefined : Number(v));
  return {
    id: d.sheet ?? "",
    title: d.sheetTitle,
    mark: d.sheetMark as SheetAsk["mark"],
    state: d.sheetState,
    board: d.sheetBoard,
    from: number(d.sheetFrom),
    to: number(d.sheetTo),
    what: d.sheetWhat as SheetAsk["what"],
  };
}

/**
 * The line under the first few of a list that opens all of it, and nothing when those are all there are. A list with a
 * page of its own keeps its address, for whoever opens it in another tab.
 */
export function seeAll(ask: SheetAsk, shown: number, total: number, text: Text, page = false): string {
  if (total <= shown) return "";
  const inside = `${escapeHTML(text.t("landing.seeAll", { n: text.number(total) }))}${icons.chevron(14)}`;
  return `<p class="lp-more">${
    page
      ? `<a class="lp-see" href="/list/${escapeAttr(ask.id)}"${sheetAttrs(ask)}>${inside}</a>`
      : `<button type="button" class="lp-see"${sheetAttrs(ask)}>${inside}</button>`
  }</p>`;
}

/** A state as its mark in a circle, with how many are in it. */
export const stateRound = (state: string, n: number, text: Text, small = false): string =>
  `<span class="lp-round">${stateIcon(state, small ? 16 : 20)}${bubble(n, "", text, small ? "small" : "")}</span>`;

/** The states of a list, each with its bubble. Pressing one leaves the design with only what is in it. */
export function stateStrip(id: string, tally: LandingTally, chosen: string, only: StateKey[], text: Text): string {
  const one = (state: string, name: string, n: number) =>
    `<button type="button" class="lp-pickst ${state ? `k-${state}` : "all"}" data-front-state="${state}" data-front-of="${escapeAttr(id)}" aria-pressed="${
      chosen === state
    }"${n ? "" : " disabled"} aria-label="${escapeAttr(`${name}: ${text.number(n)}`)}">${stateRound(state, n, text)}<span>${escapeHTML(name)}</span></button>`;
  return `<div class="lp-strip" role="group" aria-label="${escapeAttr(text.t("board.filters"))}">${one("", text.t("board.all"), totalOf(tally))}${only
    .map((s) => one(s, text.t(`status.${s}`), tally[s]))
    .join("")}</div>`;
}
