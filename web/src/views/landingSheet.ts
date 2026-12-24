/**
 * The panel that opens over the front page with a whole list in it: a name, the states to go between, a search, an
 * order, and the rows. Pure markup, in the pieces the controller replaces one by one: what is typed in the search and
 * where the list was read to are never redrawn under somebody's hands.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { icons } from "./icons";
import type { LandingBoard, LandingReport } from "./landing";
import { hues, stateMark } from "./landingDesigns";
import { STATES, bubble, openOf, stateIcon, totalOf, type LandingTally, type SheetAsk } from "./landingParts";
import { talkMark } from "./rowLead";
import { markOf, type Text } from "./templates";

const MARKS: Record<NonNullable<SheetAsk["mark"]>, (size: number) => string> = {
  bug: icons.bug,
  idea: icons.idea,
  received: icons.comment,
  resolved: icons.check,
  day: icons.clock,
  projects: icons.repository,
  list: icons.sort,
};

/** The panel empty: the controller fills each part of it. */
export function sheetShell(text: Text): string {
  const search = escapeAttr(text.t("landing.sheetSearch"));
  return `<dialog class="lp-sheetbox" aria-labelledby="lp-sheet-title"><div class="lp-sheetcard">
    <header data-sheet-head></header>
    <div class="lp-sheet-tabs" role="group" aria-label="${escapeAttr(text.t("overview.colStatus"))}" data-sheet-tabs hidden></div>
    <div class="lp-sheet-tools">
      <label class="search-box">${icons.search(14)}<input type="search" data-sheet-search placeholder="${search}" aria-label="${search}" autocomplete="off" /></label>
      <span data-sheet-order><select data-sheet-sort aria-label="${escapeAttr(text.t("board.sort"))}">
        <option value="votes">${escapeHTML(text.t("board.sortVotes"))}</option><option value="new">${escapeHTML(text.t("board.sortNew"))}</option>
      </select></span>
    </div>
    <div class="lp-sheet-body" data-sheet-body tabindex="-1" aria-live="polite"></div>
  </div></dialog>`;
}

/** Its name, with the mark of what it holds and how much that is. A panel with no name of its own wears its state's. */
export function sheetHead(ask: SheetAsk, state: string, total: number, text: Text): string {
  const after = !ask.title;
  const title = ask.title || text.t(state ? `status.${state}` : "overview.reports");
  const mark = after ? stateIcon(state) : MARKS[ask.mark ?? "list"](20);
  const tone = after && state ? `k-${state}` : ask.mark === "resolved" ? "k-done" : "all";
  return `<span class="lp-round ${tone}">${mark}${bubble(total, text.t("overview.reports"), text)}</span>
    <h2 id="lp-sheet-title">${escapeHTML(title)}</h2>
    <button type="button" class="icon-button" data-sheet-close aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(18)}</button>`;
}

/** The states there is something in, to go from one to another. With one there is nowhere to go. */
export function sheetTabs(states: LandingTally, chosen: string, text: Text): string {
  const held = [...STATES, "declined" as const].filter((s) => (states[s] ?? 0) > 0);
  if (held.length < 2) return "";
  const tab = (state: string, name: string, n: number) =>
    `<button type="button" class="lp-sheet-tab ${state ? `k-${state}` : "all"}" data-sheet-tab="${state}" aria-pressed="${chosen === state}">${escapeHTML(name)}<span>${escapeHTML(text.number(n))}</span></button>`;
  return tab("", text.t("board.all"), totalOf(states)) + held.map((s) => tab(s, text.t(`status.${s}`), states[s]!)).join("");
}

/** One report: a vote where it takes one, what it is, and its state, or the day it got there when they are all in one. */
export function sheetRow(r: LandingReport, oneState: boolean, text: Text): string {
  const votes = `<span data-lp-count="${escapeAttr(r.public_id)}">${escapeHTML(text.number(r.votes))}</span>`;
  const lead =
    r.kind === "bug"
      ? `<span class="lp-sheet-lead is-bug" role="img" aria-label="${escapeAttr(text.t("kind.bug"))}">${icons.bug(17)}</span>`
      : r.votable
        ? `<button type="button" class="lp-sheet-lead${r.voted ? " voted" : ""}" data-lp-vote="${escapeAttr(r.public_id)}" aria-pressed="${r.voted === true}" aria-label="${escapeAttr(
            text.t("item.vote"),
          )}">${icons.chevron(13)}${votes}</button>`
        : `<span class="lp-sheet-lead">${votes}</span>`;
  const day = r.closed_at ?? r.changed_at;
  return `<li class="lp-sheet-row">${lead}<a href="/i/${escapeAttr(r.public_id)}"><span class="lp-sheet-text"><b>${escapeHTML(r.title)}</b><span class="lp-sub">${escapeHTML(r.board)} ${talkMark(
    r,
    text,
  )}</span></span>${oneState ? (day ? `<span class="lp-sub">${escapeHTML(text.shortDate(day))}</span>` : "") : stateMark(r.status, text)}</a></li>`;
}

export function sheetProject(b: LandingBoard, hue: number, text: Text): string {
  const s = b.standing;
  const line = s && openOf(s) + s.done > 0 ? `${text.t("landing.countOpen")}: ${text.number(openOf(s))} · ${text.t("landing.countDone")}: ${text.number(s.done)}` : text.t("landing.noneYet");
  return `<li class="lp-sheet-row"><a class="hue-${hue}" href="/${escapeAttr(b.org)}/${escapeAttr(b.slug)}"><span class="lp-marked">${markOf(b.name, b.icon, "lp-mark")}${bubble(
    s ? openOf(s) : 0, "", text, "small",
  )}</span><span class="lp-sheet-text"><b>${escapeHTML(b.name)}</b><span class="lp-sub">${escapeHTML(line)}</span></span>${icons.chevron(16)}</a></li>`;
}

export function sheetProjects(rows: LandingBoard[], text: Text): string {
  const hue = hues(rows);
  return `<ul class="lp-sheet-rows">${rows.map((b, i) => sheetProject(b, hue[i]!, text)).join("")}</ul>`;
}

/** Nothing to show, and whether that is an answer or a failure: a failure can be asked again. */
export const sheetNone = (searched: boolean, text: Text): string =>
  `<div class="lp-sheet-none"><b>${escapeHTML(text.t(searched ? "review.nothingMatches" : "landing.stopEmpty"))}</b></div>`;
export const sheetFailed = (text: Text): string =>
  `<div class="lp-sheet-none" role="alert"><b>${escapeHTML(text.t("landing.sheetFailed"))}</b><button type="button" class="button" data-sheet-again>${escapeHTML(text.t("update.retry"))}</button></div>`;
