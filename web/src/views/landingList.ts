/**
 * One list of the front page, whole: the page "More" opens.
 *
 * The module on the front page shows a handful; this is the rest of it, by project, in columns the way a
 * project's own page lays its reports out: a tile of what there is, a bar to search and narrow it, and a column for
 * each project with its own count and its own "show more". Pure markup like the rest of the views; main.ts asks the
 * server and listens to the bar.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { choiceMenu, filterChips, filterMenu, segmented, sortMenu, type FilterGroup } from "./filterBar";
import { icons } from "./icons";
import { boards as boardsView, kindName, type LandingBoard, type LandingModule, type LandingReport } from "./landing";
import { emptyState, markOf, type Text } from "./templates";

/** A project the list can be narrowed to, as the server describes it. */
export interface ListProject {
  org: string;
  slug: string;
  name: string;
}

/** One column: a project, how many of the list it holds, and the rows read so far. */
export interface ListGroup extends ListProject {
  icon?: string;
  total: number;
  items: LandingReport[];
}

/** What the server answered for a list, and what the visitor has asked of it. */
export interface ListView {
  show: string;
  /** The one kind the operator narrowed the list to, or empty. */
  type?: string;
  /** The name the operator gave the module; empty for the default one. */
  name?: string;
  /** The order the list has now: its own until one is chosen. */
  sort: string;
  projects: ListProject[];
  groups: ListGroup[];
  total: number;
  /** The words searched for, as typed. */
  query: string;
  /** "org/slug" of the project chosen, or empty for all of them. */
  board: string;
  /** "bug" or "idea", or empty for both. A list of ideas has no such choice. */
  kind: string;
  /** A state, or empty for any. */
  status: string;
}

/** The lists whose rows are one kind and so have nothing to choose between. */
const ideasOnly = (show: string) => !show || show === "most_voted";

/** The states worth asking a list for: what it can hold at all. */
export function listStatuses(show: string): string[] {
  switch (show) {
    case "recently_done":
      return ["done", "closed"];
    case "planned":
      return [];
    case "latest":
      return ["new", "confirmed", "planned", "in_progress", "done", "closed", "declined"];
    default:
      return ["new", "planned", "in_progress", "done", "declined"];
  }
}

/**
 * One report in a column. The project is the column's, so the line under the title is its state and the day it got
 * there, as on a project's own page.
 */
export function listRow(r: LandingReport, text: Text): string {
  const lead =
    r.kind === "idea"
      ? `<span class="score"><span class="count">${escapeHTML(text.number(r.votes))}</span><span class="label">${escapeHTML(text.t("item.votesLabel"))}</span></span>`
      : `<span class="score mark kind-bug" aria-hidden="true">${icons.bug(20)}</span>`;
  const day = r.changed_at ?? r.closed_at;
  return `<a class="bd-row" href="/i/${escapeAttr(r.public_id)}">${lead}
    <span class="bd-text"><span class="bd-title">${escapeHTML(r.title)}</span>
      <span class="bd-meta">${r.status ? `<span class="status status-${escapeAttr(r.status)}">${escapeHTML(text.t(`status.${r.status}`))}</span>` : ""}${day ? `<span>${escapeHTML(text.date(day))}</span>` : ""}</span></span>
  </a>`;
}

export function landingList(view: ListView, text: Text): string {
  const module: LandingModule = { id: "", kind: "reports", show: view.show as LandingModule["show"], name: view.name };
  const title = view.name?.trim() || kindName(module, text);

  const tiles = `<div class="bd-tiles two">
    <div class="bd-tile"><span class="bd-tile-top">${escapeHTML(text.t("overview.reports"))}</span><span class="bd-tile-n">${escapeHTML(text.number(view.total))}</span><span class="bd-tile-sub"></span></div>
    <div class="bd-tile"><span class="bd-tile-top">${escapeHTML(text.t("portal.boards"))}</span><span class="bd-tile-n">${escapeHTML(text.number(view.groups.length))}</span><span class="bd-tile-sub"></span></div>
  </div>`;

  const project: FilterGroup = {
    name: "board",
    label: text.t("overview.colRepository"),
    value: view.board,
    // One project has nothing to choose between.
    options:
      view.projects.length < 2
        ? []
        : [{ value: "", label: text.t("review.anyBoard") }, ...view.projects.map((p) => ({ value: `${p.org}/${p.slug}`, label: p.name }))],
  };
  const kind: FilterGroup = {
    name: "kind",
    label: text.t("overview.colType"),
    value: view.kind,
    options: ideasOnly(view.show) || view.type
      ? []
      : [
          { value: "", label: text.t("board.all") },
          { value: "bug", label: text.t("overview.bugs") },
          { value: "idea", label: text.t("overview.ideas") },
        ],
  };
  const states = listStatuses(view.show);
  const status: FilterGroup = {
    name: "status",
    label: text.t("overview.colStatus"),
    value: view.status,
    options: states.length ? [{ value: "", label: text.t("board.all") }, ...states.map((st) => ({ value: st, label: text.t(`status.${st}`) }))] : [],
  };
  const sort: FilterGroup = {
    name: "sort",
    label: text.t("board.sort"),
    value: view.sort,
    options: [
      { value: "new", label: text.t("board.sortNew") },
      { value: "votes", label: text.t("board.sortVotes") },
    ],
  };
  const bar = `<div class="fb">
    <label class="search-box">
      ${icons.search(14)}
      <input type="search" data-ll-search value="${escapeAttr(view.query)}" placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
    </label>
    ${segmented(kind)}${choiceMenu(project, text, icons.repository(14))}${filterMenu([status], text.t("board.filters"), text)}${sortMenu(sort, text.t("board.sort"), text)}
  </div>`;

  const chosen = view.projects.find((p) => `${p.org}/${p.slug}` === view.board);
  const chips = filterChips(
    [
      ...(chosen ? [{ name: "board", label: chosen.name }] : []),
      ...(view.status ? [{ name: "status", label: text.t(`status.${view.status}`) }] : []),
      ...([...view.query.trim()].length >= 2 ? [{ name: "q", label: `«${view.query.trim()}»` }] : []),
    ],
    text.t("board.clear"),
  );

  const box = (g: ListGroup) => `<section class="bd-box" data-ll-group="${escapeAttr(`${g.org}/${g.slug}`)}">
      <h2 class="bd-pill" title="${escapeAttr(g.name)}">${markOf(g.name, g.icon, "ll-mark")}<span class="ll-name">${escapeHTML(g.name)}</span><span class="bd-pill-n">${escapeHTML(text.number(g.total))}</span></h2>
      <div class="bd-rows">${g.items.map((r) => listRow(r, text)).join("")}</div>
      ${g.items.length < g.total ? `<button type="button" class="bd-more" data-ll-more="${escapeAttr(`${g.org}/${g.slug}`)}">${escapeHTML(text.t("review.more"))}</button>` : ""}
    </section>`;

  const body =
    view.groups.length === 0
      ? emptyState(text.t("review.nothingMatches"), icons.queue(28))
      : `<div class="bd-lanes ll-lanes${view.groups.length === 1 ? " one" : ""}">${view.groups.map(box).join("")}</div>`;

  return `<div class="page bd ll">
    <header class="page-head board-head">
      <div class="head-text">
        <p class="crumb"><a href="/">${escapeHTML(text.t("nav.home"))}</a></p>
        <h1>${escapeHTML(title)}</h1>
      </div>
    </header>
    ${tiles}
    ${bar}${chips}
    ${body}
  </div>`;
}

/** What the server answered for a list of projects, and what the visitor typed. */
export interface ProjectsView {
  name?: string;
  display?: string;
  total: number;
  /** How many organisations hold them, whatever was typed. */
  orgs: number;
  projects: LandingBoard[];
  query: string;
}

/**
 * The page "More" opens on a list of projects: all of them, grouped under their organisation as on the front page,
 * with a box to find one by name.
 */
export function projectsPage(view: ProjectsView, text: Text): string {
  const module: LandingModule = { id: "", kind: "boards", display: view.display === "list" ? "list" : undefined };
  const title = view.name?.trim() || kindName(module, text);
  const tiles = `<div class="bd-tiles two">
    <div class="bd-tile"><span class="bd-tile-top">${escapeHTML(text.t("portal.boards"))}</span><span class="bd-tile-n">${escapeHTML(text.number(view.total))}</span><span class="bd-tile-sub"></span></div>
    <div class="bd-tile"><span class="bd-tile-top">${escapeHTML(text.t("shell.organizations"))}</span><span class="bd-tile-n">${escapeHTML(text.number(view.orgs))}</span><span class="bd-tile-sub"></span></div>
  </div>`;
  const bar = `<div class="fb">
    <label class="search-box">
      ${icons.search(14)}
      <input type="search" data-ll-search value="${escapeAttr(view.query)}" placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
    </label>
  </div>`;
  const body = view.projects.length === 0 ? emptyState(text.t("review.nothingMatches"), icons.queue(28)) : boardsView(module, view.projects, text);
  return `<div class="page bd ll ll-projects">
    <header class="page-head board-head">
      <div class="head-text">
        <p class="crumb"><a href="/">${escapeHTML(text.t("nav.home"))}</a></p>
        <h1>${escapeHTML(title)}</h1>
      </div>
    </header>
    ${tiles}
    ${bar}
    ${body}
  </div>`;
}
