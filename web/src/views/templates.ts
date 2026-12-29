/**
 * The markup, as pure functions.
 *
 * They take their text as a parameter rather than reaching for the i18n
 * singleton, which is what lets them be tested without a browser: importing the
 * singleton drags in fetch and localStorage and the whole file stops counting
 * as testable.
 */
import { markHtml, tilesHtml, type Focus } from "./brandTiles";
import { parseReleaseNotes } from "../services/releaseNotes";
import type {
  ItemDetail,
  ReportPicture,
  ItemSummary,
  OrganizationSummary,
  Question,
  ReportField,
  RepositorySummary,
  TeamNote,
} from "../api";
import { escapeAttr, escapeHTML } from "../escape";
import { trendChart } from "./charts";
import { overviewDialog } from "./overviewDetail";
import { monthGroups, roadmapDialog, roadmapKind, voteTile } from "./roadmapModal";
import { rowLead, talkMark, votesLead } from "./rowLead";
import { laneCap, type LaneKey, type Tiles } from "../services/boardState";
import { icons } from "./icons";
import { choiceMenu, chosenValues, filterChips, filterChipsHost, filterMenu, segmented, sortMenu, type FilterGroup, type FilterOption } from "./filterBar";
import { roadmapKindGroup } from "./roadmapModal";
import type { PushView } from "../services/pushClient";
import { userAgentLabel, type BrowserId, type OsId } from "../services/userAgentLabel";
import { sessionIsOnline, sessionsInOrder } from "../services/sessionsOrder";
import { modKey } from "../services/searchShortcut";
import { SECRET_MASK } from "../services/secretField";
import { CODE_MAX_LENGTH, formatSecret } from "../services/twoStep";
import { actionButton, iconButton, modal } from "./modal";
import { infoTip } from "./infoTip";
import { boxHtml, controlRowHtml, pageHtml, rowHtml, type Tone } from "./pageParts";
import {
  isBlocked,
  OPTION_GROUPS,
  presetOf,
  PRESET_IDS,
  receivesSomething,
  summary,
  type OptionDef,
  type OptionGroup,
  type OptionKey,
  type PresetName,
  type ProjectOptions,
  defaultOptions,
  fromProject,
} from "../services/projectOptions";

export { modal, actionButton, iconButton } from "./modal";
export { field, choiceField, areaField } from "./wizard";
import { areaField, choiceField, exampleFor, field, wizard } from "./wizard";

/** Everything a template needs to say something. */
export interface Text {
  t(key: string, params?: Record<string, string | number>): string;
  /** A sentence, escaped, with ready-made markup in its placeholders. */
  markup(key: string, markup: Record<string, string>): string;
  date(value: number): string;
  /** The same with the time of day. */
  dateTime(value: number): string;
  /** A month and its year, to head a group of dates. */
  month(value: number): string;
  /** A day without its year, for a row under a heading that says which. */
  shortDate(value: number): string;
  /** A month's name alone, as short as the language writes it, for an axis. */
  monthName(value: number): string;
  /** A day of the week, short, and which one a week starts on (0 is Sunday). */
  weekday(value: number): string;
  weekStart(): number;
  number(value: number): string;
  /** A size, at a scale a person reads, with the unit named in their language. */
  bytes(value: number): string;
  /** How long ago, in the largest unit that still says something. */
  since(seconds: number): string;
  /** How old, as short as the language writes it — for a column of rows. */
  age(seconds: number): string;
}

/**
 * A page that could not be shown, as a page.
 *
 * It was the bare grey panel used for an empty list, dropped into the middle of
 * an otherwise blank screen with no title and nowhere to go — which reads as a
 * page that failed to load rather than as an answer. What somebody needs here
 * is what happened and one way onward.
 */
/** `again` for a failure that may pass: the person can ask once more without reloading. */
export function failureScreen(message: string, text: Text, again = false): string {
  return `<div class="page narrow failure">
    <span class="hero-mark">${icons.warning(28)}</span>
    <h1>${escapeHTML(message)}</h1>
    ${again ? `<button type="button" class="button primary" data-retry>${escapeHTML(text.t("update.retry"))}</button>` : ""}
    <a class="button${again ? "" : " primary"}" href="/">${escapeHTML(text.t("nav.home"))}</a>
  </div>`;
}

/**
 * Nothing here, said as a place rather than as a missing thing.
 *
 * One function, because there are seven of these across the product and they
 * used to be seven grey sentences of their own invention. A mark, the sentence,
 * and — where there is one — the thing to do about it.
 */
export function emptyState(words: string, icon = "", action = ""): string {
  return `<div class="empty">
    ${icon}
    <span>${escapeHTML(words)}</span>
    ${action}
  </div>`;
}

/** The small title of a part of a page, with what it holds counted beside it. */
export function sectionHead(title: string, count?: string): string {
  return `<h2 class="section-legend">
    <span>${escapeHTML(title)}</span>
    ${count !== undefined ? `<span class="count-chip">${escapeHTML(count)}</span>` : ""}
  </h2>`;
}

export function initials(name: string): string {
  return (name || "?")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * One organisation, and the boards inside it.
 *
 * What a board takes is said as two small words on the card rather than as a
 * sentence under the name: it is what somebody is choosing between, and a line
 * of prose repeated on every card is a line nobody reads twice.
 */
export function repositoryList(
  org: OrganizationSummary,
  repos: RepositorySummary[],
  text: Text,
): string {
  // The organisation's icon, when it has one, beside its name. Without one
  // the name stands alone, as it always did: initials there would only repeat it.
  const title = `<div class="head-text">
      <p class="crumb"><a href="/">${escapeHTML(text.t("nav.home"))}</a></p>
      <h1>${escapeHTML(org.name)}</h1>
    </div>`;
  const header = `<header class="page-head">
    ${org.icon ? `<div class="head-lead">${markOf(org.name, org.icon, "card-mark head-mark")}${title}</div>` : title}
  </header>`;

  if (repos.length === 0) {
    return `<div class="page">${header}
      ${emptyState(text.t("portal.empty"), icons.repository(28))}
    </div>`;
  }

  return `<div class="page">${header}
    <section class="section">
      ${sectionHead(text.t("portal.boards"), text.number(repos.length))}
      <ul class="cards">${repos
        .map(
          (r) => `<li><a class="card" href="/${escapeAttr(org.slug)}/${escapeAttr(r.slug)}">
            ${markOf(r.name, r.icon, "card-mark")}
            <span class="card-body">
              <span class="card-title">${escapeHTML(r.name)}</span>
              <span class="chips">
                ${r.accepts_bugs ? `<span class="chip kind-bug">${icons.bug(12)}<span>${escapeHTML(text.t("kind.bug"))}</span></span>` : ""}
                ${r.accepts_ideas ? `<span class="chip kind-idea">${icons.idea(12)}<span>${escapeHTML(text.t("kind.idea"))}</span></span>` : ""}
              </span>
            </span>
            <span class="card-go" aria-hidden="true">${icons.chevron(18)}</span>
          </a></li>`,
        )
        .join("")}</ul>
    </section>
  </div>`;
}

/**
 * The panel's front page, and the first minute of every operator.
 *
 * It exists because a fresh instance used to say "nothing is set up yet" and
 * offer no way to set anything up: the only path was curl. A screen that names
 * a problem it cannot help with reads as broken rather than as empty.
 */

/** The forge choices, in the order somebody is likely to recognise them. */
export function forgeOptions(text: Text): [string, string][] {
  return [
    ["none", text.t("panel.forgeNone")],
    ["github", "GitHub"],
    ["gitlab", "GitLab"],
    ["gitea", "Gitea"],
    ["forgejo", "Forgejo"],
  ];
}


/** What a public board is showing, all of it read from the address. */
export interface BoardFilters {
  /** Open or closed: what still waits for an answer, or what has one. */
  state: "open" | "closed";
  /** On the closed side, only what was done or only what was not; empty for both. */
  outcome: "" | "done" | "undone";
  kind: string;
  sort: string;
  query: string;
}

/** A lane of the board as it was read: how many there are in it, and the first of them. */
export interface BoardLane {
  key: LaneKey;
  total: number;
  items: ItemSummary[];
}

/** What the roadmap's tile says: what was delivered, how much is under way and how much is coming. Absent when it could not be read. */
export interface BoardRoadmap {
  inProgress: number;
  planned: number;
  /** What was delivered: the work that was done, which is what a newcomer wants to see. */
  done: number;
}

/**
 * A public board: what is open or what is closed, the way every forge splits its
 * issues, as lanes.
 *
 * The page is the list of every report, and a list that grows with every report
 * is a page that gets longer every week. So it is not one list: what is open
 * splits into ideas — which are voted — and bugs — which are not —, and what is
 * closed into what was done and what was not. Each lane shows its first rows and
 * opens whole, with its own search, in a dialog. A filter that has chosen one
 * side of the split leaves one lane, across the page.
 *
 * The tiles are the page's numbers and its first filter, and the last of them is
 * the way to the roadmap.
 */
export function board(
  org: OrganizationSummary,
  repo: RepositorySummary,
  lanes: BoardLane[],
  filters: BoardFilters,
  tiles: Tiles,
  roadmap: BoardRoadmap | null,
  pick: LaneKey,
  text: Text,
): string {
  const base = `/${escapeAttr(org.slug)}/${escapeAttr(repo.slug)}`;
  // A project that does not take votes has nothing to rank by, and shows no count.
  const votes = repo.votes !== false;
  const cap = laneCap(lanes.length);
  const both = repo.accepts_bugs && repo.accepts_ideas;
  const narrowed = filters.query.trim().length >= 2 || filters.kind !== "" || (filters.state === "closed" && filters.outcome !== "");
  const empty = tiles.open + tiles.closed === 0 && !narrowed;

  const laneName = (key: LaneKey) =>
    key === "idea" ? text.t("overview.ideas") : key === "bug" ? text.t("overview.bugs") : key === "done" ? text.t("board.outcomeDone") : text.t("board.outcomeUndone");

  // Said, not pressed: the numbers of the tiles are information, and what narrows the list is the control in the bar.
  const outcome = (value: "done" | "undone", count: number) =>
    `<span class="bd-out" data-outcome="${value}"><i class="bd-dot${value === "undone" ? " no" : ""}" aria-hidden="true"></i>${escapeHTML(text.t(value === "done" ? "board.outcomeDone" : "board.outcomeUndone"))} <b>${escapeHTML(text.number(count))}</b></span>`;

  const kinds = both
    ? `<span class="bd-sub-kind"><span title="${escapeAttr(text.t("overview.ideas"))}">${icons.idea(12)} <b>${escapeHTML(text.number(tiles.ideas))}</b></span>
       <span title="${escapeAttr(text.t("overview.bugs"))}">${icons.bug(12)} <b>${escapeHTML(text.number(tiles.bugs))}</b></span></span>`
    : "";

  // Two tiles that say how much is open and how much is closed, and one that is a way
  // to somewhere else: the roadmap, which is where the work that was done is seen.
  // A roadmap the team keeps to itself is a tile only for the team, who can read it.
  const roadTile =
    repo.roadmap_public === false && roadmap === null
      ? ""
      : `<a class="bd-tile road" href="${base}/roadmap">
      <span class="bd-tile-top">${escapeHTML(text.t("nav.roadmap"))}<span class="bd-tile-go" aria-hidden="true">${icons.arrow(14)}</span></span>
      <span class="bd-tile-n">${
        roadmap ? `${escapeHTML(text.number(roadmap.done))}<span class="bd-tile-unit">${escapeHTML(text.t("roadmap.done"))}</span>` : "&nbsp;"
      }</span>
      <span class="bd-tile-sub">${
        roadmap
          ? `${escapeHTML(text.t("roadmap.in_progress"))} ${escapeHTML(text.number(roadmap.inProgress))} · ${escapeHTML(text.t("roadmap.planned"))} ${escapeHTML(text.number(roadmap.planned))}`
          : ""
      }</span>
    </a>`;
  const tileRow = `<div class="bd-tiles${roadTile ? "" : " two"}">
    <div class="bd-tile" data-tile="open">
      <span class="bd-tile-top">${escapeHTML(text.t("board.open"))}</span>
      <span class="bd-tile-n">${escapeHTML(text.number(tiles.open))}</span>
      <span class="bd-tile-sub">${kinds}</span>
    </div>
    <div class="bd-tile" data-tile="closed">
      <span class="bd-tile-top">${escapeHTML(text.t("board.closed"))}</span>
      <span class="bd-tile-n">${escapeHTML(text.number(tiles.closed))}</span>
      <span class="bd-tile-sub">${outcome("done", tiles.done)}${outcome("undone", tiles.undone)}</span>
    </div>
    ${roadTile}
  </div>`;

  // Open or closed is the way into the list, not one more filter: two tabs with what each holds, above the bar.
  const tabs = `<div class="bd-tabs" role="group" aria-label="${escapeAttr(text.t("overview.reports"))}">
      <button type="button" data-bd-state="open" aria-pressed="${filters.state === "open"}">${escapeHTML(text.t("board.open"))}<b>${escapeHTML(text.number(tiles.open))}</b></button>
      <button type="button" data-bd-state="closed" aria-pressed="${filters.state === "closed"}">${escapeHTML(text.t("board.closed"))}<b>${escapeHTML(text.number(tiles.closed))}</b></button>
    </div>`;

  // What can narrow the list lives in one menu, the same on every screen; the order has its own button.
  // The type has three answers and is asked all the time, so it is in sight and not in the menu.
  const kind: FilterGroup = {
    name: "kind",
    label: text.t("overview.colType"),
    value: filters.kind,
    options: both
      ? [
          { value: "", label: text.t("board.all") },
          { value: "bug", label: text.t("overview.bugs") },
          { value: "idea", label: text.t("overview.ideas") },
        ]
      : [],
  };
  const groups: FilterGroup[] = [
    {
      name: "outcome",
      label: text.t("board.result"),
      value: filters.outcome,
      options:
        filters.state === "closed"
          ? [
              { value: "", label: text.t("board.all") },
              { value: "done", label: text.t("board.outcomeDone"), count: tiles.done },
              { value: "undone", label: text.t("board.outcomeUndone"), count: tiles.undone },
            ]
          : [],
    },
  ];
  const sort: FilterGroup = {
    name: "sort",
    label: text.t("board.sort"),
    value: filters.sort === "votes" ? "votes" : "new",
    options: [
      { value: "new", label: text.t("board.sortNew") },
      { value: "votes", label: text.t("board.sortVotes") },
    ],
  };

  const bar = `<div class="fb">
    <label class="search-box">
      ${icons.search(14)}
      <input type="search" data-bd-search value="${escapeAttr(filters.query)}" placeholder="${escapeAttr(text.t("board.searchBefore"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
    </label>
    ${segmented(kind)}${filterMenu(groups, text.t("board.filters"), text)}${votes ? sortMenu(sort, text.t("board.sort"), text) : ""}
  </div>`;

  // What narrows the list, said, and one press to undo it.
  const chips = filterChips(
    [
      ...(filters.state === "closed" && filters.outcome ? [{ name: "outcome", label: text.t(filters.outcome === "done" ? "board.outcomeDone" : "board.outcomeUndone") }] : []),
      ...(filters.query.trim().length >= 2 ? [{ name: "q", label: `«${filters.query.trim()}»` }] : []),
    ],
    text.t("board.clear"),
  );

  const picker =
    lanes.length > 1
      ? `<div class="bd-seg bd-pick" role="group">${lanes
          .map((l) => `<button type="button" data-bd-pick="${l.key}" aria-pressed="${l.key === pick}">${escapeHTML(laneName(l.key))} · ${escapeHTML(text.number(l.total))}</button>`)
          .join("")}</div>`
      : "";

  const box = (lane: BoardLane) => `<section class="bd-box${lane.key === "undone" ? " no" : ""}${lane.key === pick ? " on" : ""}" data-bd-lane="${lane.key}">
      <h2 class="bd-pill">${lane.key === "idea" ? icons.idea(13) : lane.key === "bug" ? icons.bug(13) : ""}${escapeHTML(laneName(lane.key))}<span class="bd-pill-n">${escapeHTML(text.number(lane.total))}</span></h2>
      ${
        lane.items.length === 0
          ? `<p class="bd-empty">${escapeHTML(text.t(narrowed ? "review.nothingMatches" : "overview.nothingYet"))}</p>`
          : `<div class="bd-rows">${lane.items.slice(0, cap).map((i) => boardLaneRow(i, text, votes)).join("")}</div>`
      }
      ${lane.total > Math.min(lane.items.length, cap) ? `<button type="button" class="bd-more" data-bd-open="${lane.key}">${escapeHTML(text.t("review.more"))}</button>` : ""}
    </section>`;

  const content = empty
    ? `<div class="bd-quiet"><p><b>${escapeHTML(text.t("board.empty"))}</b></p>
        <a class="button primary with-icon" href="${base}/new">${icons.add()}<span>${escapeHTML(text.t("board.report"))}</span></a></div>`
    : `${chips}${picker}<div class="bd-lanes${lanes.length === 1 ? " one" : ""}">${lanes.map(box).join("")}</div>`;

  return `<div class="page bd" data-votes="${votes}">
    <header class="page-head board-head">
      <div class="head-text">
        <p class="crumb"><a href="/${escapeAttr(org.slug)}">${escapeHTML(org.name)}</a></p>
        <h1>${escapeHTML(repo.name)}</h1>
        <span class="chips">
          ${repo.accepts_bugs ? `<span class="chip kind-bug">${icons.bug(12)}<span>${escapeHTML(text.t("kind.bug"))}</span></span>` : ""}
          ${repo.accepts_ideas ? `<span class="chip kind-idea">${icons.idea(12)}<span>${escapeHTML(text.t("kind.idea"))}</span></span>` : ""}
        </span>
      </div>
      <div class="head-actions">
        <a class="icon-button" href="/feed/${escapeAttr(org.slug)}/${escapeAttr(repo.slug)}/atom.xml"
           title="${escapeAttr(text.t("nav.feed"))}" aria-label="${escapeAttr(text.t("nav.feed"))}">${icons.feed(16)}</a>
        <a class="button primary with-icon" href="${base}/new">${icons.add()}<span>${escapeHTML(text.t("board.report"))}</span></a>
      </div>
    </header>
    ${tileRow}
    ${empty ? "" : tabs + bar}
    ${content}
    ${empty ? "" : boardDialog(text, votes)}
  </div>`;
}

/** A report in a lane. The kind is the lane's, so the line under the title is its state and the day it got there: the day it was reported until the team moves it. */
export function boardLaneRow(item: ItemSummary, text: Text, votes = true): string {
  const lead = rowLead(item, text, votes);
  return `<a class="bd-row" href="/i/${escapeAttr(item.public_id)}">${lead}
    <span class="bd-text"><span class="bd-title">${escapeHTML(item.title)}</span>
      <span class="bd-meta"><span class="status status-${escapeAttr(item.status)}">${escapeHTML(text.t(`status.${item.status}`))}</span><span>${escapeHTML(text.date(item.status_changed_at ?? item.created_at))}</span>${votesLead(item, votes) ? talkMark(item, text) : ""}</span></span>
  </a>`;
}

/** The frame of the dialog a lane opens in, drawn once with the page and filled for each lane. */
export function boardDialog(text: Text, votes = true): string {
  return `<dialog class="modal ov-modal bd-modal" id="bd-modal" aria-labelledby="bd-modal-title">
    <header class="ov-modal-head">
      <h2 id="bd-modal-title"></h2>
      <span class="ov-chip" data-bd-count></span>
      <button type="button" class="icon-button" data-bd-close aria-label="${escapeAttr(text.t("action.close"))}">${icons.close()}</button>
    </header>
    <div class="fb bd-tools">
      <label class="search-box">
        ${icons.search(14)}
        <input type="search" data-bd-q placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
      </label>
      <span class="fb-slot" data-bd-filters></span>
      ${votes
        ? sortMenu(
          {
            name: "sort",
            label: text.t("board.sort"),
            value: "new",
            options: [
              { value: "new", label: text.t("board.sortNew") },
              { value: "votes", label: text.t("board.sortVotes") },
            ],
          },
          text.t("board.sort"),
          text,
        )
        : ""}
    </div>
    ${filterChipsHost(text.t("board.clear"))}
    <div class="ov-modal-body" data-bd-modal-body></div>
  </dialog>`;
}

/**
 * The list inside a lane's dialog: what has been read so far, one full row for
 * each, and what is left to read. The row is the one the board has always had,
 * with its kind, because here the lane is the question and not the page.
 */
export function boardDialogList(items: ItemSummary[], total: number, text: Text, votes = true): string {
  if (items.length === 0) return `<p class="ov-empty">${escapeHTML(text.t("review.nothingMatches"))}</p>`;
  return `<ul class="items bd-items">${items.map((i) => itemRow(i, text, votes)).join("")}</ul>
    <p class="bd-shown">${escapeHTML(text.t("board.showing", { shown: text.number(items.length), total: text.number(total) }))}</p>
    ${items.length < total ? `<button type="button" class="bd-more" data-bd-load>${escapeHTML(text.t("review.more"))}</button>` : ""}`;
}

/**
 * One report in the list.
 *
 * The score leads the row. On an ideas board it is what the list is sorted by
 * and what the eye runs down the column looking for, and it used to be four
 * grey words at the far end of the line, past the state, where nothing lined
 * up with anything. The word stays under the number: a bare 3 beside a title is
 * a number nobody can name, which is why every counter in this house is written
 * as a label and a value.
 *
 * A bug gets the same tile with how much it has been talked about, so that every
 * title on a mixed board starts on the same vertical line. Two hundred people
 * agreeing that something crashes does not make it crash harder, so it is never
 * given a count of votes.
 */
export function itemRow(item: ItemSummary, text: Text, votes = true): string {
  const lead = rowLead(item, text, votes);

  return `<li><a class="item" href="/i/${escapeAttr(item.public_id)}">
    ${lead}
    <span class="item-main">
      <span class="item-title">${escapeHTML(item.title)}</span>
      <span class="item-meta">
        <span class="kind kind-${escapeAttr(item.kind)}">
          ${item.kind === "bug" ? icons.bug(13) : icons.idea(13)}
          <span class="kind-name">${escapeHTML(text.t(`kind.${item.kind}`))}</span>
        </span>
        <span class="when">${escapeHTML(text.date(item.status_changed_at ?? item.created_at))}</span>${votesLead(item, votes) ? talkMark(item, text) : ""}
      </span>
    </span>
    <span class="status status-${escapeAttr(item.status)}">${escapeHTML(text.t(`status.${item.status}`))}</span>
  </a></li>`;
}

/** One lane of the roadmap page, as the server says it: how many there are of each kind, and the first of them. */
export interface RoadmapLane {
  lane: string;
  ideas: number;
  bugs: number;
  total: number;
  items: ItemSummary[];
}

export { monthGroups, roadmapDialog, roadmapDialogList } from "./roadmapModal";

/** How many rows of the planned lane show before "show more". */
export const ROADMAP_PLANNED_ROWS = 6;
/** How many months of a finished lane show before "show more". */
export const ROADMAP_MONTHS = 2;
/** How many rows the shipped and declined lanes show in all while they are shut. */
export const ROADMAP_HISTORY_ROWS = 6;
/** How many cards of what is in progress show before "show more". */
export const ROADMAP_NOW_CARDS = 6;

/**
 * The roadmap: what the team is doing, what is coming, what was delivered, and
 * what it decided not to do.
 *
 * Every list is bounded and opens in place, so the page is as long as a screen
 * or two however many reports a board has. Four tiles at the top are the lanes'
 * numbers and, on a phone, the tabs between them. The last lane is shut until
 * somebody asks for it: the page is about what is going to happen, and what was
 * declined is one press away rather than the first thing in view.
 *
 * Everything is in the document and the page only hides what does not fit: the
 * filter and the openers are the client's, over the same markup.
 */
export function roadmap(
  org: OrganizationSummary,
  repo: RepositorySummary,
  lanes: RoadmapLane[],
  now: number,
  text: Text,
): string {
  const lane = (key: string): RoadmapLane =>
    lanes.find((l) => l.lane === key) ?? { lane: key, ideas: 0, bugs: 0, total: 0, items: [] };
  const everything = lanes.reduce((n, l) => n + l.total, 0);

  const tile = (l: RoadmapLane) => `<div class="rm-tile rm-${escapeAttr(l.lane)}" data-rm-lane="${escapeAttr(l.lane)}"
      data-ideas="${l.ideas}" data-bugs="${l.bugs}">
      <span class="rm-tile-top"><span class="rm-dot" aria-hidden="true"></span>${escapeHTML(text.t(`roadmap.${l.lane}`))}</span>
      <span class="rm-tile-n" data-rm-n>${escapeHTML(text.number(l.total))}</span>
      <span class="rm-tile-sub">
        <span title="${escapeAttr(text.t("overview.ideas"))}" aria-label="${escapeAttr(text.t("overview.ideas") + ": " + l.ideas)}">${icons.idea(12)} ${escapeHTML(text.number(l.ideas))}</span>
        <span title="${escapeAttr(text.t("overview.bugs"))}" aria-label="${escapeAttr(text.t("overview.bugs") + ": " + l.bugs)}">${icons.bug(12)} ${escapeHTML(text.number(l.bugs))}</span>
      </span>
    </div>`;

  const pill = (l: RoadmapLane) =>
    `<h2 class="rm-pill"><span class="rm-dot" aria-hidden="true"></span>${escapeHTML(text.t(`roadmap.${l.lane}`))}<span class="rm-pill-n" data-rm-n>${escapeHTML(text.number(l.total))}</span></h2>`;

  const empty = () => `<p class="rm-empty" data-rm-empty hidden>${escapeHTML(text.t("overview.nothingYet"))}</p>`;
  const more = () => `<button type="button" class="rm-more" data-rm-more hidden>${escapeHTML(text.t("review.more"))}</button>`;

  const history = (l: RoadmapLane, marker: string) =>
    monthGroups(l.items)
      .map(
        (g) => `<div class="rm-month" data-rm-group>
          <h3>${escapeHTML(text.month(g.at))}<span data-rm-n>${escapeHTML(text.number(g.items.length))}</span></h3>
          ${g.items
            .map(
              (i) => `<a class="rm-done-row" href="/i/${escapeAttr(i.public_id)}" data-rm-row data-kind="${escapeAttr(i.kind)}">
                <span class="${marker}" aria-hidden="true">${marker === "rm-check" ? icons.check(14) : ""}</span>
                <span class="rm-text"><span class="rm-title">${escapeHTML(i.title)}</span><span class="rm-meta">${roadmapKind(text, i.kind)}</span></span>
                <span class="rm-when">${escapeHTML(text.shortDate(i.closed_at ?? i.created_at))}</span>
              </a>`,
            )
            .join("")}
        </div>`,
      )
      .join("");

  const header = `<header class="page-head">
      <div class="head-text">
        <p class="crumb"><a href="/${escapeAttr(org.slug)}/${escapeAttr(repo.slug)}">${escapeHTML(repo.name)}</a></p>
        <h1>${escapeHTML(text.t("nav.roadmap"))}</h1>
        <p class="lead">${escapeHTML(text.t("roadmap.lead"))}</p>
      </div>
    </header>`;

  const inProgress = lane("in_progress");
  const planned = lane("planned");
  const done = lane("done");
  const declined = lane("declined");

  const tiles = `<div class="rm-tiles">${[inProgress, planned, done, declined].map((l) => tile(l)).join("")}</div>`;

  if (everything === 0) {
    return `<div class="page rm" data-votes="${repo.votes !== false}">${header}${tiles}
      <div class="rm-quiet">
        <p><b>${escapeHTML(text.t("roadmap.quietTitle"))}</b></p>
        <p>${escapeHTML(text.t("roadmap.quietBody"))}</p>
        <a class="button" href="/${escapeAttr(org.slug)}/${escapeAttr(repo.slug)}/new">${escapeHTML(text.t("board.report"))}</a>
      </div>
    </div>`;
  }

  return `<div class="page rm" data-votes="${repo.votes !== false}" data-rm data-planned-rows="${ROADMAP_PLANNED_ROWS}" data-months="${ROADMAP_MONTHS}" data-history-rows="${ROADMAP_HISTORY_ROWS}" data-now-cards="${ROADMAP_NOW_CARDS}">
    ${header}
    ${tiles}
    <div class="fb">
      <label class="search-box">
        ${icons.search(14)}
        <input type="search" data-rm-search placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
      </label>
      ${segmented(roadmapKindGroup("", text))}
    </div>
    ${filterChipsHost(text.t("board.clear"))}

    <div class="rm-lanes">
      <section class="rm-box rm-lane rm-in_progress" data-rm-box="in_progress" data-ideas="${inProgress.ideas}" data-bugs="${inProgress.bugs}" data-loaded="${inProgress.items.length}">
        ${pill(inProgress)}
        <div class="rm-cards">${inProgress.items
          .map(
            (i) => `<a class="rm-card" href="/i/${escapeAttr(i.public_id)}" data-rm-row data-kind="${escapeAttr(i.kind)}">
              ${voteTile(text, i, repo.votes !== false)}
              <span class="rm-text"><span class="rm-title">${escapeHTML(i.title)}</span><span class="rm-meta">${roadmapKind(text, i.kind)}</span></span>
            </a>`,
          )
          .join("")}</div>
        ${empty()}
        ${more()}
      </section>

      <section class="rm-box rm-lane rm-planned" data-rm-box="planned" data-ideas="${planned.ideas}" data-bugs="${planned.bugs}" data-loaded="${planned.items.length}">
        ${pill(planned)}
        <div class="rm-rows">${planned.items
          .map(
            (i, n) => `<a class="rm-row" href="/i/${escapeAttr(i.public_id)}" data-rm-row data-kind="${escapeAttr(i.kind)}">
              <span class="rm-rank" data-rm-rank>${n + 1}</span>
              ${voteTile(text, i, repo.votes !== false)}
              <span class="rm-text"><span class="rm-title">${escapeHTML(i.title)}</span>
                <span class="rm-meta">${roadmapKind(text, i.kind)}<span class="rm-age">${escapeHTML(text.age(Math.max(0, now - i.created_at)))}</span></span></span>
              <span class="rm-go" aria-hidden="true">${icons.chevron(16)}</span>
            </a>`,
          )
          .join("")}</div>
        ${empty()}
        ${more()}
      </section>

      <section class="rm-box rm-lane rm-done" data-rm-box="done" data-ideas="${done.ideas}" data-bugs="${done.bugs}" data-loaded="${done.items.length}">
        ${pill(done)}
        ${history(done, "rm-check")}
        ${empty()}
        ${more()}
      </section>

      <section class="rm-box rm-lane rm-declined" data-rm-box="declined" data-ideas="${declined.ideas}" data-bugs="${declined.bugs}" data-loaded="${declined.items.length}">
        ${pill(declined)}
        <button type="button" class="rm-open" data-rm-open aria-expanded="false">
          <span data-rm-open-label>${escapeHTML(text.t("roadmap.declinedShow"))}</span>
          <span class="rm-open-chevron" aria-hidden="true">${icons.chevron(14)}</span>
        </button>
        <div class="rm-declined-body" data-rm-declined hidden>
          <p class="rm-help">${escapeHTML(text.t("roadmap.declinedHelp"))}</p>
          ${history(declined, "rm-dismissed")}
          ${empty()}
          ${more()}
        </div>
      </section>
    </div>
    ${roadmapDialog(text, repo.votes !== false)}
  </div>`;
}

/** Whether a project's own question is put to a report of this kind. */
export const questionAsks = (q: Pick<Question, "for">, kind: string): boolean => q.for === "both" || q.for === kind;

/** The control for one of a project's own questions. The label is the team's
 *  own words, shown as they wrote them; the field's name is the question's key,
 *  which is what the server reads the answer under. */
function ownQuestionControl(q: Question, id: string, text: Text): string {
  const base = { id, name: q.key, label: q.label, required: q.required };
  switch (q.type) {
    case "long":
      return areaField({ ...base, rows: 4 });
    case "choice":
      return choiceField({ ...base, blank: text.t("question.choose"), options: q.options.map((o) => [o, o]) });
    case "date":
      return field({ ...base, type: "date" }, undefined);
    default:
      return field(base, undefined);
  }
}

/** A problem's two questions, the ones the project turned on. */
function versionAndSteps(repo: RepositorySummary, text: Text, prefix: string): string {
  return [
    repo.asks_version
      ? field(
          {
            id: `${prefix}-version`,
            name: "version",
            label: text.t("form.version"),
            hint: text.t("form.versionHelp"),
            example: "1.4.2",
          },
          text,
        )
      : "",
    repo.asks_steps
      ? areaField({
          id: `${prefix}-steps`,
          name: "steps",
          label: text.t("form.steps"),
          hint: text.t("form.stepsHelp"),
          example: text.t("form.stepsPlaceholder"),
          rows: 4,
        })
      : "",
  ].join("");
}

/**
 * The form somebody reports through.
 *
 * It is the narrowest point of the whole product: everything downstream — the
 * queue, the board, the forge issue — is fed by what a stranger is willing to
 * type here once. So it says where it is going and what will happen next, and
 * it asks a bug the two questions that decide whether the report is information
 * or homework: which version, and how to see it.
 *
 * Those two existed everywhere except here. The table stored them, the export
 * carried them, the forge issue printed them under a comment explaining that a
 * bug with no version and no steps is work rather than information — and the
 * form never asked, so every one of them was empty in every report ever made.
 */
export function reportForm(
  org: OrganizationSummary,
  repo: RepositorySummary,
  kind: string,
  text: Text,
  /** How many pictures the report may carry; 0 draws no tray. */
  pictures = 0,
  /** Its reporter changing it: the kind and the address are already settled. */
  edit = false,
): string {
  // A card each, not two words in a row: the choice decides which questions
  // come next, and it is the first thing anybody touches on this page.
  const choice = (value: string, label: string, help: string, icon: string) =>
    `<button type="button" class="choice-card${kind === value ? " on" : ""}" data-choice="${escapeAttr(value)}"
       aria-pressed="${kind === value ? "true" : "false"}">
      ${icon}
      <span class="choice-title">${escapeHTML(label)}</span>
      <span class="choice-sub">${escapeHTML(help)}</span>
    </button>`;

  const choices = [
    repo.accepts_bugs ? choice("bug", text.t("form.kindBug"), text.t("form.kindBugHelp"), icons.bug(20)) : "",
    repo.accepts_ideas ? choice("idea", text.t("form.kindIdea"), text.t("form.kindIdeaHelp"), icons.idea(20)) : "",
  ].join("");

  // Only a problem is asked these, and only the ones the project turned on: a
  // version and steps are questions for software. The block is drawn once and
  // hidden rather than rebuilt on every choice: rebuilding it would throw away
  // whatever had already been typed in it.
  const asked = versionAndSteps(repo, text, "report");
  const bugFields = (edit ? kind === "bug" : repo.accepts_bugs) && asked
    ? `<div class="kind-fields" data-for="bug"${kind === "bug" ? "" : " hidden"}>
        ${asked}
      </div>`
    : "";

  // The project's own questions, each in a fieldset of its own that is shown
  // and enabled only for the kinds it is put to (see questionAsks). A disabled
  // fieldset is neither checked nor sent by the browser, so a required question
  // for ideas never stands in the way of a problem.
  const ownList = repo.fields ?? [];
  const ownQuestions = ownList.length
    ? `<div class="own-questions"${ownList.some((q) => questionAsks(q, kind)) ? "" : " hidden"}>
        ${ownList
          .map((q, i) => {
            const on = questionAsks(q, kind);
            return `<fieldset class="own-question" data-for="${escapeAttr(q.for)}"${on ? "" : " hidden disabled"}>
              ${ownQuestionControl(q, `report-q${i}`, text)}
            </fieldset>`;
          })
          .join("")}
      </div>`
    : "";

  return `<div class="page narrow">
    <header class="page-head">
      <div class="head-text">
        <p class="crumb"><a href="/${escapeAttr(org.slug)}">${escapeHTML(org.name)}</a>
          <span aria-hidden="true">${icons.chevron(12)}</span>
          <a href="/${escapeAttr(org.slug)}/${escapeAttr(repo.slug)}">${escapeHTML(repo.name)}</a></p>
        <h1>${escapeHTML(text.t(edit ? "form.editTitle" : "board.report"))}</h1>
        <p class="lead">${escapeHTML(text.t(edit ? "form.editLead" : "form.lead"))}</p>
      </div>
    </header>

    <form class="report">
      ${
        edit
          ? ""
          : `      <div class="kind-choices">${choices}</div>

      <!--
        The honeypot. Hidden from people by CSS and from assistive technology by
        aria-hidden and tabindex, so nobody who can see or hear the page is ever
        offered it; something filling in every input it finds will fill it in.
      -->
      <div class="trap" aria-hidden="true">
        <label for="report-website">Website</label>
        <input id="report-website" name="website" type="text" tabindex="-1" autocomplete="off" />
      </div>`
      }

      <div class="wizard-card">
        ${field(
          {
            id: "report-title",
            name: "title",
            label: text.t("form.title"),
            required: true,
            example: text.t("form.titlePlaceholder"),
          },
          undefined,
        )}

        <div class="similar" hidden></div>

        ${areaField({
          id: "report-body",
          name: "body",
          label: text.t("form.body"),
          example: text.t("form.bodyPlaceholder"),
          rows: 6,
        })}

        ${bugFields}

        ${ownQuestions}

        ${pictures > 0 ? pictureTray("report-pictures", pictures, text) : ""}

        ${
          // Only when there is a relay to notify with. Asking for an address the
          // server cannot use is collecting personal data for nothing.
          repo.can_notify && !edit
            ? field(
                {
                  id: "report-email",
                  name: "email",
                  label: text.t("form.email"),
                  type: "email",
                  hint: text.t("form.emailHelp"),
                  autocomplete: "email",
                },
                undefined,
              )
            : ""
        }
      </div>

      <p class="form-error" role="alert" hidden></p>
      <div class="wizard-actions">
        <span class="spacer"></span>
        ${edit ? `<button class="button ghost" type="button" data-cancel-edit>${escapeHTML(text.t("action.cancel"))}</button>` : ""}
        <button class="button primary" type="submit">${escapeHTML(text.t(edit ? "action.save" : "form.send"))}</button>
      </div>
    </form>
  </div>`;
}

/**
 * The place to choose pictures, small enough not to change the form around it:
 * one row with a tile to add and the previews beside it. It holds nothing until
 * something is chosen, and the tile goes once the ceiling is reached.
 */
export function pictureTray(id: string, max: number, text: Text, compact = false): string {
  const hint = text.t("pictures.hint", { count: text.number(max) });
  // In the box the team writes in, the way in is one quiet button and what it
  // takes is said on it.
  if (compact) {
    return `<div class="tray compact" data-tray data-max="${max}">
      <ul class="tray-thumbs" data-tray-thumbs hidden></ul>
      <label class="tray-add" for="${escapeAttr(id)}" title="${escapeAttr(`${hint} ${text.t("pictures.privacy")}`)}" data-tray-add>${icons.image(16)}<span class="tray-add-label">${escapeHTML(text.t("pictures.add"))}</span></label>
      <input id="${escapeAttr(id)}" class="tray-input" type="file" accept="image/*" multiple data-tray-input />
    </div>`;
  }
  return `<div class="tray" data-tray data-max="${max}">
    <ul class="tray-thumbs" data-tray-thumbs hidden></ul>
    <label class="tray-add" for="${escapeAttr(id)}" data-tray-add>
      ${icons.image(18)}
      <span class="tray-add-label">${escapeHTML(text.t("pictures.add"))}</span>
      <span class="tray-add-hint">${escapeHTML(hint)}</span>
    </label>
    <input id="${escapeAttr(id)}" class="tray-input" type="file" accept="image/*" multiple data-tray-input />
    <p class="hint">${escapeHTML(text.t("pictures.privacy"))}</p>
  </div>`;
}

/** How the pictures on a page are drawn for this reader. */
export interface PictureView {
  /** Who may take a picture out: "team" any, "reporter" their own, or nobody. */
  remove?: "team" | "reporter";
  /** The reporter's follow link, added to the address of a picture that is
   *  not public yet so their own page can show it. */
  token?: string;
}

/**
 * A row of small pictures. Each opens at full size; the bin, when this reader
 * may use it, takes one out. The width and height are the picture's own, so
 * the row keeps its place before the pictures arrive.
 */
export function pictureStrip(pictures: readonly ReportPicture[], text: Text, view: PictureView = {}, removable = false): string {
  if (pictures.length === 0) return "";
  const withToken = (address: string) =>
    view.token ? `${address}${address.includes("?") ? "&" : "?"}k=${encodeURIComponent(view.token)}` : address;
  return `<ul class="pictures">${pictures
    .map(
      (p, i) => `<li class="picture">
        <a class="picture-open" href="${escapeAttr(withToken(p.url))}" target="_blank" rel="noopener"
           data-picture="${escapeAttr(p.id)}" title="${escapeAttr(text.t("pictures.open"))}">
          <img src="${escapeAttr(withToken(p.thumb))}" width="${p.width}" height="${p.height}" loading="lazy" decoding="async"
               alt="${escapeAttr(text.t("pictures.alt", { n: text.number(i + 1), count: text.number(pictures.length) }))}" />
        </a>
        ${
          removable
            ? `<button type="button" class="picture-remove" data-remove-picture="${escapeAttr(p.id)}"
                 aria-label="${escapeAttr(text.t("pictures.remove"))}" title="${escapeAttr(text.t("pictures.remove"))}">${icons.close(12)}</button>`
            : ""
        }
      </li>`,
    )
    .join("")}</ul>`;
}

/**
 * The viewer a picture opens in: the picture as large as the screen allows,
 * over the page, with the way back and the way to its neighbours. Built once
 * and reused; what it shows is set when it opens.
 */
export function pictureViewer(text: Text): string {
  return `<dialog class="viewer" aria-label="${escapeAttr(text.t("pictures.viewer"))}">
    <figure class="viewer-figure">
      <img class="viewer-picture" alt="" />
      <figcaption class="viewer-count" aria-live="polite"></figcaption>
    </figure>
    <button type="button" class="viewer-close" data-viewer-close
            aria-label="${escapeAttr(text.t("action.close"))}" title="${escapeAttr(text.t("action.close"))}">${icons.close(18)}</button>
    <button type="button" class="viewer-step viewer-prev" data-viewer-step="-1"
            aria-label="${escapeAttr(text.t("pictures.previous"))}" title="${escapeAttr(text.t("pictures.previous"))}">${icons.chevron(22)}</button>
    <button type="button" class="viewer-step viewer-next" data-viewer-step="1"
            aria-label="${escapeAttr(text.t("pictures.next"))}" title="${escapeAttr(text.t("pictures.next"))}">${icons.chevron(22)}</button>
  </dialog>`;
}

/** The pictures on the report itself, or on one message (by its id). */
function picturesOn(item: ItemDetail, commentID: number): ReportPicture[] {
  return (item.images ?? []).filter((p) => p.comment_id === commentID);
}

export function similarItems(
  items: Array<{ public_id: string; title: string; status?: string; closed?: boolean }>,
  text: Text,
): string {
  if (items.length === 0) return "";
  // A closed one wears what the team decided. The help says to vote, and a closed
  // report takes no vote, so when one is in the list the line that says what a
  // closed report is goes with it.
  const anyClosed = items.some((i) => i.closed === true);
  return `<p class="similar-head">${escapeHTML(text.t("form.similar"))}</p>
    <ul>${items
      .map(
        (i) =>
          `<li><a href="/i/${escapeAttr(i.public_id)}">${escapeHTML(i.title)}</a>${
            i.closed && i.status ? ` ${stateChip({ status: i.status }, text)}` : ""
          }</li>`,
      )
      .join("")}</ul>
    <p class="hint">${escapeHTML(text.t("form.similarHelp"))}${
      anyClosed ? ` ${escapeHTML(text.t("form.similarClosedHelp"))}` : ""
    }</p>`;
}

/**
 * Sent, and the link back to it.
 *
 * The link is the whole page: it is the only way the person who just wrote a
 * report — with no account, by design — ever reaches it again. So it sits in a
 * card of its own with the copy button beside it, rather than as the fourth
 * paragraph of a page of prose.
 */
export function submitted(
  sent: {
    link: string;
    path: string;
    org: string;
    repo: string;
    board: string;
    /** Why some of the pictures did not go in, when some did not. */
    problem?: string;
  },
  text: Text,
): string {
  return `<div class="page narrow">
    <header class="page-head">
      <div class="head-text">
        <p class="crumb">${icons.check(14)}<span>${escapeHTML(text.t("sent.title"))}</span></p>
        <h1>${escapeHTML(text.t("sent.waiting"))}</h1>
      </div>
    </header>
    ${sent.problem ? `<p class="notice">${icons.info()}<span>${escapeHTML(sent.problem)}</span></p>` : ""}
    <section class="bento-card">
      <div class="card-head">${icons.copy()}<h3>${escapeHTML(text.t("sent.copy"))}</h3></div>
      <span class="card-sub">${escapeHTML(text.t("sent.keepLink"))}</span>
      <div class="follow-link">
        <input readonly value="${escapeAttr(sent.link)}" aria-label="${escapeAttr(text.t("sent.copy"))}" />
        <button class="button" data-copy>${escapeHTML(text.t("sent.copy"))}</button>
      </div>
    </section>
    <!--
      The same row the wizard and the form use: the way back on the end the eye
      starts from, the way on at the other one, and the width of the page
      between them. Two buttons side by side at the start of the line give the
      same weight to going back and to going on, and read as one control that
      was cut in half.
    -->
    <div class="wizard-actions">
      <a class="button with-icon back" href="/${escapeAttr(sent.org)}/${escapeAttr(sent.repo)}">
        ${icons.chevron(14)}<span>${escapeHTML(sent.board)}</span>
      </a>
      <span class="spacer"></span>
      <a class="button primary" href="${escapeAttr(sent.path)}">${escapeHTML(text.t("sent.open"))}</a>
    </div>
  </div>`;
}

/**
 * The label a question is shown under, in the reader's language.
 *
 * The answer carries a label of its own and it is stored in English, because it
 * travels into the forge issue, which the team reads — not necessarily in the
 * language the reporter's browser happened to be in. Drawing that stored label
 * here put two English words in the middle of an otherwise Arabic page.
 *
 * So the questions the form asks now are translated, and anything else falls
 * back to what was stored: a question reworded or retired next month still
 * reads the way it was sent, which is the reason the label is kept at all.
 */
// The noun, not the question. The form asks "Which version"; a report shows
// "Version" over the answer, which is what a definition list is for.
const questionKeys: Record<string, string> = { version: "field.version", steps: "field.steps" };

function questionLabel(field: ReportField, text: Text): string {
  const key = questionKeys[field.key];
  return key ? text.t(key) : field.label;
}

/** The answers to the form, drawn where the report is. */
function answers(fields: ReportField[], text: Text): string {
  if (fields.length === 0) return "";
  // The heading sits outside the list. A <dl> may only hold dt/dd pairs, or
  // divs wrapping them — a loose div of text in there is markup that renders
  // and does not parse.
  return `<section class="answers">
    <p class="answers-head">${escapeHTML(text.t("item.answers"))}</p>
    <dl>${fields
      .map(
        (f) => `<div>
          <dt>${escapeHTML(questionLabel(f, text))}</dt>
          <dd>${escapeHTML(f.value)}</dd>
        </div>`,
      )
      .join("")}</dl>
  </section>`;
}

/**
 * The days a report went from one status to the next: when it was reported,
 * then each change with its own day. Folded away until somebody asks, as one
 * quiet line, because most readers want the status and not how it got there.
 * Nothing is drawn for one that has never changed, whose only day is the one
 * already beside its title.
 */
export function statusTimeline(
  item: { created_at: number; history?: Array<{ to: string; at: number }> },
  text: Text,
): string {
  const history = item.history ?? [];
  if (history.length === 0) return "";
  const step = (label: string, at: number) =>
    `<li>${label}<time class="when" datetime="${escapeAttr(new Date(at * 1000).toISOString())}">${escapeHTML(text.date(at))}</time></li>`;
  return `<details class="timeline">
    <summary>${icons.chevron(14)}<span>${escapeHTML(text.t("item.timeline"))}</span></summary>
    <ol>${step(`<span class="status status-new">${escapeHTML(text.t("item.reported"))}</span>`, item.created_at)}${history
      .map((c) => step(`<span class="status status-${escapeAttr(c.to)}">${escapeHTML(text.t(`status.${c.to}`))}</span>`, c.at))
      .join("")}</ol>
  </details>`;
}

/**
 * Changing and deleting, drawn at the end of the report's meta line: the same
 * two buttons in the same place whoever is allowed to press them.
 */
function reportTools(edit: string, remove: string): string {
  return `<span class="detail-tools">${edit}${remove}</span>`;
}

/** Changing and taking back a message, in the same place whoever may press them. */
function commentTools(text: Text, id: number, edit: string, remove: string): string {
  return `<span class="comment-tools">
    ${iconButton("edit", text.t("action.edit"), `class="icon-button" ${edit}="${id}"`)}
    ${iconButton("remove", text.t("action.delete"), `class="icon-button danger" ${remove}="${id}"`)}
  </span>`;
}

/** The pair its reporter gets while the report is still theirs to change. */
function ownTools(item: ItemDetail, text: Text): string {
  return reportTools(
    iconButton("edit", text.t("panel.rewrite"), "data-edit-own"),
    iconButton("remove", text.t("item.delete"), `class="icon-button danger" data-delete-own="${escapeAttr(item.public_id)}"`),
  );
}

/**
 * One report, in public.
 *
 * This is the page that travels. Every other screen is reached by walking the
 * product; this one arrives in somebody's chat as a bare link, and whoever
 * opens it has never seen the rest. So it says three things the old one did
 * not: which board it belongs to, and a way back to it; what state it is in,
 * in the colour the board uses rather than as one more grey word; and, for a
 * reporter following their own submission, whether it is on the board yet.
 *
 * The vote is a block rather than a button in a row. On an ideas board it is
 * the whole point of the page, and it was a grey rectangle the same weight as
 * "Send".
 */
/**
 * The report itself: what it is, what it says, and its votes. One function for
 * the page everybody reads and the team's, so the two cannot come to show the
 * same report differently. Whoever may change it gets `reportTools` in its meta
 * line.
 */
function reportArticle(item: ItemDetail, text: Text, pencil = "", view: PictureView = {}, team = false): string {
  // An answered idea keeps its count and loses the button: the number is then
  // the record of how many people wanted it when it was answered.
  // A project that does not take votes shows none: not a button, not a count.
  // The team reads it as a figure in the meta line, which still takes their vote.
  const vote =
    item.repository?.votes === false
      ? ""
      : team
      ? item.kind === "idea"
        ? voteFigure(item, text)
        : ""
      : item.kind === "idea" && item.votable === false
      ? `<div class="vote-block closed">
           <span class="count">${escapeHTML(text.number(item.votes))}</span>
           <span class="label">${escapeHTML(text.t("item.votesLabel"))}</span>
         </div>`
      : item.kind === "idea"
      ? `<button class="vote-block${item.voted ? " voted" : ""}" data-vote
           aria-pressed="${item.voted ? "true" : "false"}">
           <span class="count">${escapeHTML(text.number(item.votes))}</span>
           <span class="label">${escapeHTML(item.voted ? text.t("item.voted") : text.t("item.vote"))}</span>
         </button>`
      : "";

  // The forge issue, when the team has bridged this one. It is what a reporter
  // came to find out — whether anybody is actually working on it — and it was
  // already in the payload, drawn only for signed-in staff.
  const issue = item.issue
    ? `<a class="tracked" href="${escapeAttr(item.issue.url)}" target="_blank" rel="noopener">
         ${icons.open(14)}<span>${escapeHTML(text.t("item.trackedAs", { number: text.number(item.issue.number) }))}</span>
       </a>`
    : "";

  // Blank lines are how people write a report: what happened, then what they
  // expected, then their version. Rendered as one run-on paragraph, a careful
  // report reads like a worse one than it is.
  const body = item.body
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHTML(part)}</p>`)
    .join("");

  return `<article class="detail">
      <div class="detail-main">
        <p class="meta">
          <span class="kind kind-${escapeAttr(item.kind)}">
            ${item.kind === "bug" ? icons.bug(14) : icons.idea(14)}
            <span>${escapeHTML(text.t(`kind.${item.kind}`))}</span>
          </span>
          ${stateChip(item, text)}
          <span class="when">${escapeHTML(text.date(item.created_at))}</span>
          ${team ? vote : issue}
          ${pencil}
        </p>
        <div class="detail-words">
          <h1>${escapeHTML(item.title)}</h1>
          <div class="body">${body}</div>
        </div>
        ${answers(item.fields ?? [], text)}
        ${team ? "" : statusTimeline(item, text)}
        ${
          // The report's own pictures are the reporter's: they or the team take
          // one out.
          pictureStrip(picturesOn(item, 0), text, view, view.remove !== undefined)
        }
      </div>
      ${team ? "" : vote}
    </article>`;
}

/** The votes of an idea as the team reads them: a figure beside the date, pressed to add one's own. */
function voteFigure(item: ItemDetail, text: Text): string {
  const label = text.t("item.votesLabel");
  const count = `${icons.up(13)}<span class="count">${escapeHTML(text.number(item.votes))}</span>`;
  return item.votable === false
    ? `<span class="vote-figure" title="${escapeAttr(label)}">${count}<span class="visually-hidden">${escapeHTML(label)}</span></span>`
    : `<button type="button" class="vote-figure${item.voted ? " voted" : ""}" data-vote title="${escapeAttr(label)}"
         aria-pressed="${item.voted ? "true" : "false"}">${count}<span class="label visually-hidden">${escapeHTML(text.t(item.voted ? "item.voted" : "item.vote"))}</span></button>`;
}

export function itemView(
  item: ItemDetail,
  text: Text,
  view: PictureView = {},
  /** How many pictures a follow-up may carry; 0 draws no tray. */
  pictures = 0,
): string {
  const board = item.repository;
  const org = board?.organization;
  const crumb = board
    ? `<p class="crumb">${
        org
          ? `<a href="/${escapeAttr(org.slug)}">${escapeHTML(org.name)}</a> <span aria-hidden="true">${icons.chevron(12)}</span> `
          : ""
      }<a href="/${escapeAttr(org?.slug ?? "")}/${escapeAttr(board.slug)}">${escapeHTML(board.name)}</a></p>`
    : "";

  const merged = item.merged_into
    ? `<p class="notice">${icons.info()}<a href="/i/${escapeAttr(item.merged_into)}">${escapeHTML(text.t("item.merged"))}</a></p>`
    : "";

  // Waiting to be read, said to the person who wrote it. Somebody on the team
  // is told the same thing by the card carrying the decision, and saying it
  // twice on one page is how a screen stops being read at all. It used to be
  // drawn for anybody holding a follow link, which meant a published report
  // told its own author, forever, that it was still waiting.
  const waiting =
    item.mine && item.moderation && item.moderation !== "published"
      ? `<p class="notice">${icons.queue()}<span>${escapeHTML(text.t("item.waiting"))}</span></p>`
      : "";

  // The way back to their own report, for the person who has it. The link they
  // were given at submission time is this page's address plus the token, and
  // this is the one place they can find it again without a browser history.
  const yours = item.mine
    ? `<section class="bento-card yours">
        <div class="card-head">${icons.person()}<h3>${escapeHTML(text.t("item.yours"))}</h3></div>
        <span class="card-sub">${escapeHTML(text.t("item.yoursHelp"))}</span>
        <div class="follow-link">
          <input readonly data-follow-link value="" aria-label="${escapeAttr(text.t("sent.copy"))}" />
          ${actionButton("copy", text.t("sent.copy"), "data-copy")}
        </div>
        ${item.editable ? `<span class="card-sub">${escapeHTML(text.t("item.yoursEditable"))}</span>` : ""}
      </section>`
    : "";

  const thread =
    item.comments.length === 0
      ? `${emptyState(text.t("item.threadEmpty"), icons.people(28))}`
      : `<ul class="comments">${item.comments
          .map((c) => {
            const who = c.name || text.t(`comment.${c.author}`);
            return `<li class="comment comment-${escapeAttr(c.author)}">
              <p class="who">
                ${avatar(c.author === "team" ? c.avatar : undefined, { guest: c.author !== "team" })}
                <span class="who-name">${escapeHTML(who)}</span>
                ${c.author === "team" ? `<span class="who-badge">${escapeHTML(text.t("comment.team"))}</span>` : ""}
                <span class="when">${escapeHTML(text.date(c.created_at))}</span>
                ${c.own && c.editable && c.id !== undefined ? commentTools(text, c.id, "data-edit-own-comment", "data-delete-own-comment") : ""}
              </p>
              <p class="what">${escapeHTML(c.body)}</p>
              ${
                c.id !== undefined
                  ? pictureStrip(picturesOn(item, c.id), text, view,
                      view.remove === "team" || (view.remove === "reporter" && c.author === "reporter"))
                  : ""
              }
            </li>`;
          })
          .join("")}</ul>`;

  // What the reporter wrote that is not on the page yet, so it can still be
  // changed: their own, and only to them.
  const unread = item.waiting?.length
    ? `<div class="own-waiting">
        <p class="card-sub">${escapeHTML(text.t("item.waitingHead"))}</p>
        <ul class="comments">${item.waiting
          .map(
            (c) => `<li class="comment comment-reporter">
              <p class="who">
                <span class="who-name">${escapeHTML(text.t("comment.reporter"))}</span>
                <span class="when">${escapeHTML(text.date(c.created_at))}</span>
                ${c.editable ? commentTools(text, c.id, "data-edit-own-comment", "data-delete-own-comment") : ""}
              </p>
              <p class="what">${escapeHTML(c.body)}</p>
            </li>`,
          )
          .join("")}</ul>
      </div>`
    : "";

  return `<div class="page">
    ${crumb}${merged}${waiting}
    ${reportArticle(item, text, item.editable ? ownTools(item, text) : "", view)}

    ${yours}

    <section class="thread">
      <h2>${escapeHTML(text.t("item.comments"))}
        <span class="count-chip">${escapeHTML(text.number(item.comments.length))}</span></h2>
      ${thread}
      ${unread}
      ${
        item.commentable === false
          ? `<p class="hint comment-closed">${escapeHTML(text.t("item.commentsClosed"))}</p>`
          : `${commentWindow(item, text)}<form class="comment-form bento-card">
        <label for="comment-body">${escapeHTML(text.t("item.addComment"))}</label>
        <textarea id="comment-body" name="body" rows="3"
                  placeholder="${escapeAttr(text.t("item.commentPlaceholder"))}"></textarea>
        <p class="hint">${escapeHTML(text.t("item.commentHint"))}</p>
        ${pictures > 0 ? pictureTray("comment-pictures", pictures, text) : ""}
        <div class="comment-actions">
          <button class="button primary" type="submit">${escapeHTML(text.t("form.send"))}</button>
          <p class="comment-sent" role="status" hidden>${escapeHTML(text.t("item.commentWaiting"))}</p>
        </div>
      </form>`
      }
    </section>
  </div>`;
}

/**
 * Signing in, once the instance has been claimed.
 *
 * Claiming goes through the wizard, so this no longer takes a flag for it: a
 * parameter that nothing passes is a branch nobody tests. It wears the same card
 * as the wizard steps, because a login that looks like a different product is
 * how a page reads as bolted on.
 */
/**
 * Signing in: the first screen of the day for everybody on the team.
 *
 * It was a heading reading "Sign in" over two boxes and a button reading "Sign
 * in", under a bar with a link reading "Sign in" — the same word three times
 * and nothing else on the page. What it says now is where you are: the mark and
 * the name of the installation, which is the thing somebody is signing in to.
 *
 * The card is the only thing on a plain field, centred, with the action full
 * width under it. The eye on the password comes from the service that puts one
 * on every password field in the product.
 */
export function signInForm(text: Text, instance?: { name?: string; logo?: string }, passkeys = false): string {
  // One card holding all of it — mark, where you are, the fields, the way in —
  // which is what the setup does and what the reference's own entrance does.
  // The mark and the name used to float above the card with the button hanging
  // below it: three groups on two consecutive screens answering the same
  // question two different ways.
  const mark = `<img class="wizard-mark" src="${escapeAttr(
    instance?.logo && instance.logo.trim() !== "" ? instance.logo : "/logo.svg",
  )}" alt="" width="64" height="64" />`;
  return `<section class="signin">
    <form class="auth">
      <div class="wizard-card">
        ${mark}
        <header class="signin-head">
          <h1>${escapeHTML(instance?.name || text.t("app.name"))}</h1>
        </header>
        <div class="wizard-fields">
          ${field({ id: "auth-username", name: "username", label: text.t("auth.username"), required: true, autocomplete: "username" }, text)}
          ${field({ id: "auth-password", name: "password", label: text.t("auth.password"), type: "password", required: true, autocomplete: "current-password" }, text)}
        </div>
        <label class="signin-remember" for="auth-remember">
          <input type="checkbox" id="auth-remember" name="remember" class="tick" checked />
          <span>${escapeHTML(text.t("auth.remember"))}</span>
        </label>
        <p class="form-error" role="alert" hidden></p>
        <div class="wizard-actions">
          <button class="button primary signin-go" type="submit">${escapeHTML(text.t("nav.signIn"))}</button>
        </div>
        ${
          // Only when some account has one, and shown only where one can work.
          passkeys
            ? `<div class="signin-other" data-passkey-row hidden>
          <p class="signin-or">${escapeHTML(text.t("auth.orWith"))}</p>
          <button class="button with-icon signin-go" type="button" data-passkey-signin>${icons.key(18)}<span>${escapeHTML(
            text.t("auth.passkey"),
          )}</span></button>
        </div>`
            : ""
        }
        <details class="signin-forgot">
          <summary>${escapeHTML(text.t("auth.forgot"))}</summary>
          <p>${escapeHTML(text.t("auth.forgotUsers"))}</p>
          <p>${escapeHTML(text.t("auth.forgotServer"))}</p>
          <p><code dir="ltr">lasthelp password reset &lt;username&gt;</code></p>
        </details>
      </div>
    </form>
    ${secondStepForm(text, mark)}
  </section>`;
}

/**
 * The code after the password, for an account with a second step: the same
 * card, the code from the app — or, one press away, a recovery code — and the
 * way back to the password. Hidden until the password asks for it.
 */
export function secondStepForm(text: Text, mark = ""): string {
  return `<form class="auth-code" hidden>
      <div class="wizard-card">
        ${mark}
        <header class="signin-head">
          <h1>${escapeHTML(text.t("twoStep.title"))}</h1>
          <p class="lead" data-code-hint>${escapeHTML(text.t("twoStep.enterCode"))}</p>
        </header>
        <div class="wizard-fields">
          <div class="field">
            <label for="auth-code" data-code-label>${escapeHTML(text.t("twoStep.code"))}</label>
            <input id="auth-code" name="code" type="text" required inputmode="numeric" autocomplete="one-time-code"
              maxlength="${CODE_MAX_LENGTH}" autocapitalize="none" spellcheck="false" dir="ltr" />
          </div>
        </div>
        <p class="form-error" role="alert" hidden></p>
        <div class="wizard-actions">
          <button class="button primary signin-go" type="submit">${escapeHTML(text.t("nav.signIn"))}</button>
          <button class="button ghost" type="button" data-code-switch>${escapeHTML(text.t("twoStep.useRecovery"))}</button>
          <button class="button ghost" type="button" data-code-back>${escapeHTML(text.t("nav.back"))}</button>
        </div>
      </div>
    </form>`;
}

/**
 * The triage queue for one repository.
 *
 * It used to say "Waiting" and nothing else — not which repository, not how
 * many, and with a breadcrumb that pointed at the public page without saying
 * so. Somebody who triages three repositories had no way to tell which one they
 * were looking at.
 *
 * The three actions carry icons and keep their weights apart: publishing is the
 * one that happens most and is the primary, spam is destructive and reads as
 * it, rejecting sits between them.
 */
export interface WaitingComment {
  /** Its changes so far, so that publishing names the text that was read. */
  revision?: number;
  id: number;
  author: string;
  body: string;
  created_at: number;
  item: { public_id: string; title: string };
  /**
   * Which board it came from. Absent on the queue of one board, where the
   * answer is the page itself; present on the one that spans them, where a
   * decision without it would be taken about a message from nowhere.
   */
  board?: { organization?: string; repository?: string; name?: string };
}

/* ------------------------------------------------------------------ wizards
 *
 * Every one of these used to be a form dumped on a page with no order, no
 * examples and no sense of how far along you were. The operator's words: he did
 * not know what went in each box, because the boxes asked for formats and
 * showed none.
 *
 * The field helpers live in wizard.ts and carry a real example each.
 */

/**
 * The picture, as one control: the circle is the button.
 *
 * A label, a separate upload button and a sentence explaining that a picture is optional is three pieces of
 * furniture for something somebody either clicks or ignores. The badge on the
 * corner is what says it can be changed, and it says it in two words.
 *
 * The same in every CodigoSH product: somebody who has set up one should
 * recognise this.
 */
export interface PickerSpec {
  /** Where the click and the clear are wired: "avatar" or "logo". */
  what: "avatar" | "logo";
  /** The current image as a data URL, or empty. */
  current?: string;
  label: string;
  /** Drawn at the size the setup uses, which is bigger than a row's. */
  big?: boolean;
}

/**
 * Choosing an image, everywhere it is chosen.
 *
 * The circle is the button, a badge on the corner says it can be changed, and a
 * small cross clears it — the cross only when there is something to clear,
 * because a control that does nothing is a control somebody presses once and
 * distrusts afterwards.
 *
 * One function for all four places: the account and the installation in the
 * wizard, the profile and the personalisation screen. Three of them used to be
 * a label, an upload button and a remove button in a row; the setup had this;
 * and the difference was invisible until somebody used both.
 */
export function imagePicker(spec: PickerSpec, text: Text): string {
  const id = spec.what === "avatar" ? "avatar-file" : "logo-file";
  // A logo nobody has chosen is LastHelp's own, the same one the sign-in and
  // the bar show, rather than initials that appear nowhere else.
  const preview =
    spec.what === "logo"
      ? `<img class="logo-preview" src="${escapeAttr(spec.current || "/logo.svg")}" alt="" />`
      : avatar(spec.current ?? "", { big: spec.big });

  return `<div class="picker">
    <button type="button" class="avatar-pick" data-pick-${spec.what}
      aria-label="${escapeAttr(spec.label)}">
      ${preview}
      <span class="avatar-pick-badge">${escapeHTML(text.t("action.change"))}</span>
    </button>
    ${
      spec.current
        ? `<button type="button" class="picker-clear" data-clear-${spec.what}
             title="${escapeAttr(text.t("action.remove"))}"
             aria-label="${escapeAttr(text.t("action.remove"))}">${icons.close(12)}</button>`
        : ""
    }
    <!-- A sibling of the button, not a child: a button may not contain
         interactive content, and an input inside it takes the click the button
         forwards, which bubbles back to the button, forever. -->
    <input type="file" accept="image/*" id="${id}" hidden />
  </div>`;
}

function pictureField(text: Text, picture = ""): string {
  return imagePicker(
    { what: "avatar", current: picture, label: text.t("profile.picture"), big: true },
    text,
  );
}

function accountFields(text: Text, picture = "", typed: { username?: string; password?: string } = {}): string {
  return (
    // The picture first, because it is the one optional thing here and putting
    // it after two required fields makes it look like a third.
    `<div class="field picture-field">${pictureField(text, picture)}</div>` +
    field({
      id: "username",
      name: "username",
      label: text.t("auth.username"),
      required: true,
      autocomplete: "username",
      value: typed.username,
    }, text) +
    field({
      id: "password",
      name: "password",
      label: text.t("auth.password"),
      type: "password",
      required: true,
      autocomplete: "new-password",
      hint: text.t("auth.passwordHelp"),
      value: typed.password,
    }, text) +
    // Confirm password, spelled the way every application spells it. A second
    // box is what stops the first install being locked out by a typo nobody
    // can see, and there is no reset to fall back on here.
    field({
      id: "password-again",
      name: "password_again",
      label: text.t("auth.passwordAgain"),
      type: "password",
      value: typed.password,
      required: true,
      autocomplete: "new-password",
    }, text)
  );
}

/** The first thing the wizard asks, and the one thing every later screen uses. */
function preferenceFields(
  text: Text,
  languages: { code: string; name: string }[],
  language: string,
  theme: string,
): string {
  return (
    choiceField({
      id: "setup-language",
      name: "language",
      label: text.t("shell.language"),
      options: languages.map((l) => [l.code, l.name] as [string, string]),
      selected: language,
    }) +
    `<div class="field">
      <label>${escapeHTML(text.t("shell.theme"))}</label>
      ${themeChoice(theme, text)}
    </div>`
  );
}

export function organizationFields(text: Text, forge: string): string {
  const example = exampleFor(forge === "none" ? "forgejo" : forge);
  return (
    field({
      id: "org-name",
      name: "name",
      label: text.t("panel.name"),
      hint: text.t("panel.nameHelp"),
      example: "Acme",
      required: true,
    }, text) +
    field({
      id: "org-slug",
      name: "slug",
      label: text.t("panel.address"),
      hint: text.t("panel.addressHelp"),
      example: "acme",
      required: true,
      pattern: "[a-z0-9]+(-[a-z0-9]+)*",
    }, text) +
    choiceField({
      id: "org-forge",
      name: "forge",
      label: text.t("panel.forge"),
      options: forgeOptions(text),
      selected: forge,
      hint: text.t("panel.forgeHelp"),
    }) +
    `<div class="forge-fields"${forge === "none" ? " hidden" : ""}>
      ${field({
        id: "org-url",
        name: "base_url",
        label: text.t("panel.forgeURL"),
        hint: text.t("panel.forgeURLHelp"),
        example: example.url,
      }, text)}
      ${field({
        id: "org-owner",
        name: "forge_owner",
        label: text.t("panel.forgeOwner"),
        hint: text.t("panel.forgeOwnerHelp"),
        example: example.owner,
      }, text)}
    </div>` +
    visibilityField(text, false)
  );
}

/* -------------------------------------------------------- project options */

/** What the project dialog and the project's settings need besides the choices themselves. */
export interface ProjectFormContext {
  options: ProjectOptions;
  /** "create" asks for the name and the address; "settings" for the name only, the address being fixed. */
  mode: "create" | "settings";
  forge: string;
  name?: string;
  icon?: string;
  forgeRepo?: string;
  /** Create only: the server's channel, offered when it would send something. */
  serverChannel?: { configured: boolean };
}

/** The words of one option: what it is, and what it means. */
function optionWords(text: Text, key: OptionKey): { name: string; help: string } {
  switch (key) {
    case "bugs":
      return { name: text.t("repo.acceptsBugs"), help: text.t("project.bugsHelp") };
    case "version":
      return { name: text.t("repo.askVersion"), help: text.t("repo.askVersionHelp") };
    case "steps":
      return { name: text.t("repo.askSteps"), help: text.t("repo.askStepsHelp") };
    case "ideas":
      return { name: text.t("repo.acceptsIdeas"), help: text.t("project.ideasHelp") };
    case "votes":
      return { name: text.t("project.votes"), help: text.t("project.votesHelp") };
    case "images":
      return { name: text.t("project.images"), help: text.t("repo.imagesHelp") };
    case "private":
      return { name: text.t("project.private"), help: text.t("visibility.help") };
    case "roadmap":
      return { name: text.t("project.roadmap"), help: text.t("project.roadmapHelp") };
  }
}

/** The request field an option travels as, which is also its checkbox's name. */
const OPTION_FIELD: Record<OptionKey, string> = {
  bugs: "accepts_bugs",
  version: "asks_version",
  steps: "asks_steps",
  ideas: "accepts_ideas",
  votes: "votes",
  images: "accepts_images",
  private: "private",
  roadmap: "roadmap_public",
};

/** One option: a checkbox and its name, the "i" beside it, indented under the one it depends on. */
function optionRow(text: Text, o: ProjectOptions, def: OptionDef, prefix: string): string {
  const { name, help } = optionWords(text, def.key);
  const blocked = isBlocked(o, def.key);
  const id = `${prefix}-${def.key}`;
  return `<div class="po-opt${def.needs ? " is-sub" : ""}${blocked ? " is-blocked" : ""}">
      <label class="po-check" for="${escapeAttr(id)}">
        <input type="checkbox" id="${escapeAttr(id)}" name="${OPTION_FIELD[def.key]}" data-option="${def.key}"
          aria-describedby="${escapeAttr(id)}-tip"${o[def.key] && !blocked ? " checked" : ""}${blocked ? " disabled" : ""} />
        <span>${escapeHTML(name)}</span>
      </label>
      ${infoTip(help, `${id}-tip`)}
    </div>`;
}

/** The four cards: the three uses and "custom", the one these choices are marked. */
export function projectPresets(text: Text, chosen: PresetName): string {
  return [...PRESET_IDS, "custom" as const]
    .map(
      (id) => `<button type="button" class="po-preset${id === chosen ? " is-selected" : ""}" role="radio"
        aria-checked="${id === chosen}" data-preset="${id}">
        <span class="po-preset-name">${escapeHTML(text.t(`project.preset.${id}`))}</span>
        <span class="po-preset-desc">${escapeHTML(text.t(`project.preset.${id}Help`))}</span>
      </button>`,
    )
    .join("");
}

/** "It will have / It will not have", then who sees it and who is told. */
export function projectSummary(text: Text, o: ProjectOptions, channel?: { server: boolean }): string {
  const s = summary(o);
  const list = (keys: OptionKey[], cls: string) =>
    keys.length
      ? `<ul class="po-list ${cls}">${keys.map((k) => `<li>${escapeHTML(optionWords(text, k).name)}</li>`).join("")}</ul>`
      : `<p class="po-none">${escapeHTML(text.t("project.summaryNothing"))}</p>`;
  const lines = [o.private ? text.t("project.summaryPrivate") : text.t("project.summaryPublic")];
  if (channel) lines.push(channel.server ? text.t("project.summaryChannel") : text.t("project.summaryNoChannel"));
  return `<div class="po-summary-col">
      <div class="po-summary-head">${escapeHTML(text.t("project.summaryOn"))}</div>
      ${list(s.on, "is-on")}
    </div>
    <div class="po-summary-col">
      <div class="po-summary-head">${escapeHTML(text.t("project.summaryOff"))}</div>
      ${list(s.off, "is-off")}
    </div>
    <p class="po-summary-note">${lines.map(escapeHTML).join(" ")}</p>
    ${receivesSomething(o) ? "" : `<p class="po-summary-warn" role="alert">${escapeHTML(text.t("error.accepts_nothing"))}</p>`}`;
}

/**
 * A project's choices, the same in the dialog that creates it and on its
 * settings: who it is, what it receives — a use to start from, and the options
 * folded under it — and what it all comes to.
 */
export function projectForm(text: Text, ctx: ProjectFormContext): string {
  const o = ctx.options;
  const prefix = ctx.mode === "create" ? "np" : "ps";
  const example = exampleFor(ctx.forge);
  const hasForge = ctx.forge !== "none";
  const channelOn = ctx.mode === "create" && ctx.serverChannel?.configured === true;

  const step = (n: number, title: string, body: string, extra = "") =>
    `<section class="po-step"${extra}>
      <h3 class="po-step-title"><span class="po-num">${n}</span>${escapeHTML(title)}</h3>
      ${body}
    </section>`;

  const identity = `<div class="po-identity">
      <div class="icon-field po-icon">
        <span class="visually-hidden">${escapeHTML(text.t("icon.label"))}</span>
        <div class="picker">
          <button type="button" class="avatar-pick icon-pick" data-pick-icon
            title="${escapeAttr(text.t("icon.help"))}" aria-label="${escapeAttr(text.t("icon.label"))}">
            ${markOf(ctx.name || "?", ctx.icon ?? "", "card-mark icon-preview")}
          </button>
          <button type="button" class="picker-clear" data-clear-icon ${ctx.icon ? "" : "hidden"}
            title="${escapeAttr(text.t("action.remove"))}" aria-label="${escapeAttr(text.t("action.remove"))}">${icons.close(12)}</button>
          <input type="file" accept="image/*" id="${prefix}-icon-file" data-icon-file hidden />
        </div>
        <input type="hidden" name="icon" value="${escapeAttr(ctx.icon ?? "")}" />
      </div>
      ${field({ id: `${prefix}-name`, name: "name", label: text.t("panel.name"), hint: text.t("panel.nameHelp"), example: ctx.mode === "create" ? example.repo : undefined, required: true, value: ctx.name }, ctx.mode === "create" ? text : undefined)}
      ${
        ctx.mode === "create"
          ? field({ id: `${prefix}-slug`, name: "slug", label: text.t("panel.address"), hint: text.t("panel.addressHelp"), example: example.repo.toLowerCase(), required: true, pattern: "[a-z0-9]+(-[a-z0-9]+)*" }, text)
          : ""
      }
    </div>`;

  const group = (g: OptionGroup, tail = "") =>
    `<div class="po-group">
      <div class="po-group-title">${escapeHTML(text.t(`project.group.${g.id}`))}</div>
      ${g.options.map((d) => optionRow(text, o, d, prefix)).join("")}
      ${tail}
    </div>`;

  const forgeRow = hasForge
    ? `<div class="po-field">
        <label for="${prefix}-forge">${escapeHTML(text.t("panel.forgeRepo"))}</label>
        <div class="po-field-row">
          <input id="${prefix}-forge" name="forge_repo" type="text" placeholder="${escapeAttr(example.repo)}" value="${escapeAttr(ctx.forgeRepo ?? "")}" />
          ${infoTip(text.t("panel.forgeRepoHelp"), `${prefix}-forge-tip`)}
        </div>
      </div>`
    : "";
  const channelRow = channelOn
    ? `<div class="po-field">
        <label for="${prefix}-channel">${escapeHTML(text.t("project.channel"))}</label>
        <div class="po-field-row">
          <select id="${prefix}-channel" name="channel" data-channel>
            <option value="server" selected>${escapeHTML(text.t("panel.channelServer"))}</option>
            <option value="none">${escapeHTML(text.t("panel.channelNone"))}</option>
          </select>
          ${infoTip(text.t("project.channelHelp"), `${prefix}-channel-tip`)}
        </div>
      </div>`
    : "";

  const [reports, visibility] = OPTION_GROUPS as [OptionGroup, OptionGroup];
  const chosen = presetOf(o);
  return `<div class="po" data-project-options data-mode="${ctx.mode}">
    ${step(1, text.t("project.stepProject"), identity)}
    ${step(
      2,
      text.t("project.stepReceives"),
      `<div class="po-presets" role="radiogroup" aria-label="${escapeAttr(text.t("project.stepReceives"))}" data-presets>${projectPresets(text, chosen)}</div>
      <details class="po-custom" data-custom${ctx.mode === "settings" || chosen === "custom" ? " open" : ""}>
        <summary>${icons.chevron(14)}<span>${escapeHTML(text.t("project.customize"))}</span></summary>
        <div class="po-groups">${group(reports)}${group(visibility, forgeRow + channelRow)}</div>
      </details>`,
    )}
    ${step(3, text.t("project.stepSummary"), `<div class="po-summary" aria-live="polite" data-summary>${projectSummary(text, o, channelOn ? { server: true } : undefined)}</div>`)}
  </div>`;
}

/** Who may see an organisation: the same row, for the whole of it. */
export function visibilityField(text: Text, isPrivate: boolean): string {
  return `<div class="toggle-rows">${toggleRow("private", text.t("visibility.private"), text.t("visibility.orgHelp"), isPrivate)}</div>`;
}

/** One setting that is on or off: what it is and what it means on one side, the switch on the other. */
function toggleRow(name: string, title: string, help: string, on: boolean): string {
  return `<div class="settings-row">
    <div class="settings-info">
      <h4>${escapeHTML(title)}${help ? infoTip(help) : ""}</h4>
    </div>
    <label class="toggle">
      <input type="checkbox" role="switch" name="${escapeAttr(name)}"${on ? " checked" : ""}
        aria-label="${escapeAttr(title)}" />
      <span class="toggle-track" aria-hidden="true"></span>
    </label>
  </div>`;
}

/**
 * The first run, and it configures the installation — not the work.
 *
 * Language and look first, because everything after them is read in whatever
 * they choose. Then the administrator: there is no sign-up afterwards and no
 * password reset, so the account this step makes is the only way back in. Then
 * what this installation calls itself.
 *
 * Organisations and repositories deliberately are not here. They are the daily
 * work rather than the installation, they are created and deleted for years
 * after this screen is gone, and putting the first one in a wizard implies the
 * shape of everything that follows has to be decided before you have seen the
 * product.
 */
export function setupWizard(
  step: number,
  text: Text,
  prefs: {
    languages: { code: string; name: string }[];
    language: string;
    theme: string;
    picture?: string;
    logo?: string;
    username?: string;
    password?: string;
    instance?: string;
  } = {
    languages: [],
    language: "en",
    theme: "system",
  },
): string {
  const names = setupSteps(text);

  if (step === 1) {
    return wizard(
      {
        step: 1,
        names,
        mark: prefs.logo || "/logo.svg",
        // No supporting sentence. The title says what the step is, and a
        // settings screen that introduces itself is a screen explaining that
        // it exists.
        title: text.t("setup.languageTitle"),
        body: preferenceFields(text, prefs.languages, prefs.language, prefs.theme),
        submit: text.t("wizard.continue"),
        formClass: "setup-preferences",
      },
      text,
    );
  }

  if (step === 2) {
    return wizard(
      {
        step: 2,
        names,
        mark: prefs.logo || "/logo.svg",
        title: text.t("auth.setupTitle"),
        body: accountFields(text, prefs.picture ?? "", prefs),
        submit: text.t("wizard.continue"),
        back: { href: "/setup", label: text.t("wizard.back") },
        formClass: "setup-account",
      },
      text,
    );
  }

  return wizard(
    {
      step: 3,
      names,
      mark: prefs.logo || "/logo.svg",
      // The same yardstick as the other two steps: the title says what the
      // step is, the hint says the one thing that would otherwise be found out
      // by getting it wrong, and there is nothing else.
      title: text.t("setup.instanceTitle"),
      body:
        // The logo first, and as one control, exactly like the picture on the
        // step before. Two identical jobs on two consecutive screens should
        // not be two different arrangements.
        `<div class="field picture-field">${imagePicker(
          { what: "logo", current: prefs.logo, label: text.t("personalization.logo"), big: true },
          text,
        )}</div>` +
        field(
          {
            id: "instance-name",
            name: "name",
            label: text.t("setup.instanceName"),
            maxlength: 60,
            hint: text.t("setup.instanceNameHelp"),
            value: prefs.instance,
          },
          text,
        ),
      submit: text.t("wizard.continue"),
      back: { href: "/setup/account", label: text.t("wizard.back") },
      formClass: "setup-instance",
    },
    text,
  );
}

function setupSteps(text: Text): string[] {
  return [text.t("setup.stepLanguage"), text.t("setup.stepAccount"), text.t("setup.stepInstance"), text.t("setup.stepReview")];
}

/** What the first run is about to make, read before it is made. */
export function setupReview(
  text: Text,
  chosen: { username: string; instance: string; language: string; theme: string; picture: string; logo: string },
): string {
  const theme = chosen.theme === "light" ? "shell.themeLight" : chosen.theme === "dark" ? "shell.themeDark" : "shell.themeSystem";
  const image = (src: string) => (src ? `<img class="setup-thumb" src="${escapeAttr(src)}" alt="" width="24" height="24" />` : "");
  const row = (label: string, value: string, picture = "") =>
    `<div><dt>${escapeHTML(text.t(label))}</dt><dd>${picture}<bdi>${escapeHTML(value)}</bdi></dd></div>`;
  return wizard(
    {
      step: 4,
      names: setupSteps(text),
      mark: chosen.logo || "/logo.svg",
      title: text.t("setup.reviewTitle"),
      body: `<dl class="setup-summary">
        ${row("shell.language", chosen.language)}
        ${row("shell.theme", text.t(theme))}
        ${row("auth.username", chosen.username, image(chosen.picture))}
        ${row("setup.instanceName", chosen.instance || text.t("app.name"), image(chosen.logo))}
      </dl>`,
      submit: text.t("auth.create"),
      back: { href: "/setup/instance", label: text.t("wizard.back") },
      formClass: "setup-review",
    },
    text,
  );
}

/** Adding an organisation on its own, once the instance is running. */
export function organizationWizard(step: number, text: Text, forge = "none", icon = ""): string {
  const names = [text.t("org.stepIdentity"), text.t("org.stepForge")];

  if (step === 1) {
    return wizard(
      {
        step: 1,
        names,
        title: text.t("panel.newOrganization"),
        lead: text.t("setup.orgLead"),
        body: iconField(text, "", icon, "ow-icon") + organizationFields(text, forge),
        submit: text.t("wizard.continue"),
        back: { href: "/panel", label: text.t("nav.back") },
        formClass: "setup-organization",
      },
      text,
    );
  }

  const example = exampleFor(forge);
  return wizard(
    {
      step: 2,
      names,
      title: text.t("panel.connection"),
      lead: forge === "none" ? text.t("org.noForgeLead") : text.t("org.forgeLead"),
      body:
        forge === "none"
          ? ""
          : field({
              id: "org-token",
              name: "token",
              label: text.t("panel.token"),
              hint: text.t("panel.tokenHelp") + " " + text.t("org.tokenWhere", { where: example.where, scope: example.scope }),
              type: "password",
              secret: true,
              example: "glpat-… / ghp_… / " + example.scope,
            }, text),
      submit: text.t("wizard.finish"),
      back: { href: "/panel", label: text.t("nav.back") },
      formClass: "setup-token",
    },
    text,
  );
}

/** Adding a board to an organisation that already exists, as a page of its own: the dialog's form. */
export function repositoryWizard(
  org: OrganizationSummary & { forge?: string },
  text: Text,
  serverChannel?: { configured: boolean },
): string {
  return wizard(
    {
      step: 1,
      names: [text.t("panel.newRepository")],
      title: text.t("panel.newRepository"),
      lead: text.t("repo.lead"),
      body: projectForm(text, { options: defaultOptions(), mode: "create", forge: org.forge ?? "none", serverChannel }),
      submit: text.t("auth.create"),
      back: { href: `/panel/${escapeAttr(org.slug)}`, label: text.t("nav.back") },
      formClass: "setup-repository repo-form",
    },
    text,
  );
}

/**
 * The end of the first run.
 *
 * It hands over rather than congratulating: the installation is configured and
 * the next thing is an organisation, which is work rather than setup. A last
 * screen that only says "done" leaves somebody looking for the next door.
 */
export function setupDone(text: Text, logo?: string): string {
  // One card, as every step before it: the mark, where you are, what comes
  // next, and the way there at full width. It was a heading, a card and a
  // button loose on the page with nothing between them.
  return `<section class="wizard">
    <div class="wizard-done">
      <div class="wizard-card">
        <img class="wizard-mark" src="${escapeAttr(logo && logo.trim() !== "" ? logo : "/logo.svg")}" alt="" width="64" height="64" />
        <header class="wizard-head">
          <h1 class="wizard-where">${escapeHTML(text.t("setup.doneTitle"))}</h1>
          <p class="lead">${escapeHTML(text.t("setup.doneLead"))}</p>
        </header>
        <p class="wizard-next">${escapeHTML(text.t("setup.doneNext"))}</p>
        <div class="wizard-actions">
          <a class="button primary" href="/panel/new">${escapeHTML(text.t("panel.newOrganization"))}</a>
          <a class="button ghost" href="/panel">${escapeHTML(text.t("setup.goToPanel"))}</a>
        </div>
      </div>
    </div>
  </section>`;
}

/* -------------------------------------------------------------- admin shell */

export interface SideOrganization {
  slug: string;
  name: string;
  repos?: { slug: string; name: string }[];
}

export interface ShellSpec {
  /** The path of the page being shown, so exactly one item is current. */
  path: string;
  organizations: SideOrganization[];
  /** Shown at the foot, so it is obvious which account is acting. */
  who: string;
  /** What the account is, written under the name; empty says nothing. */
  role: string;
  isAdmin: boolean;
  /** On a team somewhere, or the administrator: only they have anything that could notify them. */
  onTeam: boolean;
  /** True for anybody who may create an organisation. */
  mayAddOrganization: boolean;
  avatar?: string;
  content: string;
  /** What is waiting, already narrowed by the server to what this account may open. */
  waiting?: { reports: number; messages: number };
  /** Something newer is released: Info in the menu says so. */
  updateAvailable?: boolean;
}

/**
 * The administration, grouped.
 *
 * One flat list answers "where do I click" and nothing else. Grouped, it also
 * answers "what kind of thing is this" — the daily work, how it looks, your own
 * account, and the server — which is the difference between a menu and an
 * inventory.
 *
 * What each account sees is what it may do. The groups are built from the
 * permissions rather than rendered and then hidden, because an item you can see
 * and cannot use is worse than one that was never there.
 */
export function adminShell(spec: ShellSpec, text: Text): string {
  // A count, or nothing. Zero is nothing: a badge that says 0 is a badge that
  // teaches people to stop looking at badges.
  const badge = (n: number): string =>
    n > 0
      ? `<span class="side-count" aria-label="${escapeAttr(text.t("shell.waitingCount", { count: String(n) }))}">${escapeHTML(String(n))}</span>`
      : "";

  const item = (href: string, label: string, icon: string, extra = "", count = 0, after = ""): string => {
    // An organization and its projects live at /panel/<org>, not under /panel/organizations, and are
    // still that place: without this the band marked nothing while one was open.
    const insideOrganization =
      href === "/panel/organizations" && spec.organizations.some((o) => spec.path === `/panel/${o.slug}` || spec.path.startsWith(`/panel/${o.slug}/`));
    const current = spec.path === href || (href !== "/panel" && spec.path.startsWith(href + "/")) || insideOrganization;
    return `<a class="side-item ${extra}" href="${escapeAttr(href)}"${current ? ' aria-current="page"' : ""}>${icon}<span>${escapeHTML(label)}</span>${badge(count)}${after}</a>`;
  };

  const group = (label: string, items: string): string =>
    items.trim() === "" ? "" : `<p class="side-label">${escapeHTML(label)}</p>${items}`;

  return `<div class="admin">
    <aside class="side">
      <!-- No installation mark here: the bar above carries it. What heads the
           menu is who is acting: the picture, the name and the role. -->
      <div class="side-head">
        ${avatar(spec.avatar)}
        <span class="who">${escapeHTML(spec.who)}</span>
        ${spec.role ? `<span class="side-role">${escapeHTML(spec.role)}</span>` : ""}
      </div>
      <!-- The places to go. A wrapper with no box on a wide screen; on a phone it is the part of the
           band that scrolls, between the picture and sign out, which stay where they are. -->
      <div class="side-band">
      <!--
        The way out to what everybody else sees, first and in the accent so it is found: somebody
        administering this should not have to scroll to the end of the menu to see the pages
        they are administering, or type the address.
      -->
      <a class="side-item side-public" href="/" title="${escapeAttr(text.t("shell.publicSite"))}">
        ${icons.globe(16)}<span>${escapeHTML(text.t("shell.publicSite"))}</span>
      </a>
      <nav aria-label="${escapeAttr(text.t("nav.panel"))}">
        ${group(
          text.t("shell.groupWork"),
          item("/panel", text.t("shell.overview"), icons.overview()) +
            // Reports are not here any more. What is waiting is a job rather
            // than a place, so it lives on its own full-width screen reached
            // from the bar above — and the count that used to sit here added
            // reports and messages into one number the tabs below it then
            // contradicted.
            item("/panel/organizations", text.t("shell.organizations"), icons.organization()),
        )}
        ${group(
          text.t("shell.groupAccount"),
          item("/panel/account", text.t("shell.profile"), icons.person()) +
            // Everybody on a team: the devices that get a notification are a thing each person turns on for themselves.
            (spec.onTeam ? item("/panel/notifications", text.t("shell.notifications"), icons.bell()) : "") +
            item("/panel/appearance", text.t("shell.appearance"), icons.palette()),
        )}
        ${group(
          text.t("shell.groupSystem"),
          spec.isAdmin
            ? item("/panel/people", text.t("shell.people"), icons.people()) +
                item("/panel/personalization", text.t("shell.personalization"), icons.brush()) +
                item("/panel/antiabuse", text.t("shell.antiabuse"), icons.shield()) +
                item("/panel/backups", text.t("shell.backups"), icons.backup()) +
                // Updates live inside About: what is running
                // and whether it is the one to run are one question.
                item("/panel/about", text.t("shell.about"), icons.info(), "", 0, spec.updateAvailable ? sideUpdateBadge(text) : "")
            : "",
        )}
      </nav>
      </div>
      <div class="side-foot">
        <!-- Named on the button itself: on a phone only its icon shows. -->
        <button class="link with-icon" data-signout aria-label="${escapeAttr(text.t("nav.signOut"))}" title="${escapeAttr(
          text.t("nav.signOut"),
        )}">${icons.signOut(16)}<span>${escapeHTML(text.t("nav.signOut"))}</span></button>
      </div>
    </aside>
    <main class="admin-main">${spec.content}</main>
  </div>`;
}

/**
 * The mark this installation wears.
 *
 * The operator's logo once they set one, and the product's until then — rather
 * than nothing, which is what every screen showed before: a name in text and an
 * empty space where a mark belongs. The default lives in web/public and is
 * served like any other asset, so it costs one cached request and no bytes in
 * the bundle.
 */
export function brandMark(logo: string | undefined, size = 24): string {
  const src = logo && logo.trim() !== "" ? logo : "/logo.svg";
  // The size is a class, not a style attribute: there are four of them in the
  // whole product, and the policy this page is served under does not allow an
  // inline style. A width attribute would not do — it does not beat a
  // stylesheet, which is what put the size in a variable in the first place.
  return `<img class="brand-logo mark-${size}" src="${escapeAttr(src)}" alt=""
    width="${size}" height="${size}" />`;
}

/**
 * The mark of a repository or an organisation: its icon when it has one, the
 * initials of its name when it does not. One function for every place either
 * is drawn, so an icon chosen in the panel is the icon on every public page.
 */
export function markOf(name: string, icon: string | undefined, cls: string): string {
  return `<span class="${cls}${icon ? " has-icon" : ""}" aria-hidden="true">${
    icon ? `<img src="${escapeAttr(icon)}" alt="" />` : escapeHTML(initials(name))
  }</span>`;
}

/**
 * Choosing the icon of a repository or an organisation: the product's picture
 * control, square like the mark it fills. The data URL rides in a hidden field
 * of the form, so the form sends it like any other field and nothing is
 * redrawn while choosing. The id keeps two of them apart on one page — an
 * organisation's settings and the dialog that adds a repository to it.
 */
export function iconField(text: Text, name: string, icon = "", id = "icon"): string {
  return `<div class="field icon-field">
    <div class="field-head"><label for="${escapeAttr(id)}-file">${escapeHTML(text.t("icon.label"))}</label>${infoTip(text.t("icon.help"))}</div>
    <div class="picker">
      <button type="button" class="avatar-pick icon-pick" data-pick-icon aria-label="${escapeAttr(text.t("icon.label"))}">
        ${markOf(name, icon, "card-mark icon-preview")}
        <span class="avatar-pick-badge">${escapeHTML(text.t("action.change"))}</span>
      </button>
      <button type="button" class="picker-clear" data-clear-icon ${icon ? "" : "hidden"}
        title="${escapeAttr(text.t("action.remove"))}" aria-label="${escapeAttr(text.t("action.remove"))}">${icons.close(12)}</button>
      <input type="file" accept="image/*" id="${escapeAttr(id)}-file" data-icon-file hidden />
    </div>
    <input type="hidden" name="icon" value="${escapeAttr(icon)}" />
  </div>`;
}

/**
 * The picture beside a name, or the default when there is none.
 *
 * Never initials: two people with the same letters are the same circle, and a stranger
 * who reported something is not somebody the page has any reason to name twice. There
 * is one figure and two ways of wearing it, and they say who is speaking. Everybody
 * but the team — whoever reported, whoever commented — gets it in the page's light
 * grey, the figure darker than its circle. The team gets the same figure with the
 * colours turned round and a stronger grey, so a reply from the team reads as one at a
 * glance without a colour of its own. A team member's own picture, when they have
 * chosen one, replaces theirs.
 */
export function avatar(src?: string, options: { big?: boolean; guest?: boolean } = {}): string {
  const kind = options.guest ? "is-guest" : "is-team";
  return `<span class="avatar ${kind}${options.big ? " big" : ""}" aria-hidden="true">${
    src
      ? `<img src="${escapeAttr(src)}" alt="" />`
      : `<svg class="avatar-fig" viewBox="0 0 24 24" focusable="false"><circle cx="12" cy="8.5" r="4"/><path d="M4 21c0-4.4 3.6-7.2 8-7.2s8 2.8 8 7.2z"/></svg>`
  }</span>`;
}

/** One report as a line in a list: enough to recognise it and to go to it. */
export interface Brief {
  public_id: string;
  title: string;
  kind: string;
  status: string;
  /** Absent means published: only the panel's lists carry anything else. */
  moderation?: string;
  votes: number;
  created_at: number;
  /** When its status last changed; absent means it never has. */
  status_changed_at?: number;
}

export interface OverviewData {
  /** The numbers are the whole server's, which only its administrator sees;
   *  otherwise they are the reader's boards, and people is not theirs. */
  server?: boolean;
  organizations: number;
  repositories: number;
  people: number;
  pending: number;
  published: number;
  votes: number;
  kinds: Record<string, number>;
  statuses: Record<string, number>;
  /** The same count split by kind: a bug and an idea do not share a vocabulary. */
  statuses_by_kind?: Record<string, Record<string, number>>;
  moderation: Record<string, number>;
  last_report: number;
  /** What a team answering people needs: what waits, for how long, what nobody answered, how fast the team does. */
  waiting_reports: number;
  waiting_messages: number;
  waiting_oldest: number;
  unanswered: number;
  unanswered_oldest: number;
  unanswered_most_votes: number;
  answerable: number;
  answered: number;
  first_reply: number;
  not_on_forge: number;
  failed_jobs: number;
  /** How many of the boards this person sees tell their team through Push. */
  push_boards: number;
  series: { day: number; reports: number; bugs: number; ideas: number }[];
  top: Brief[];
  recent: Brief[];
  boards: {
    org: string;
    repo: string;
    name: string;
    organization: string;
    published: number;
    pending: number;
    /** What is published, by kind. */
    ideas: number;
    bugs: number;
  }[];
}

/**
 * The state of a report as one chip: what it is waiting for, or what it is.
 *
 * A report that has not been published is not open — nobody outside the team
 * can see it — and showing its status there said "Open" beside a row that was
 * sitting in the queue. Until it is published the state is the moderation
 * state; after that it is the status, which is the thing the roadmap and the
 * board are built from.
 */
export function stateChip(
  of: { status: string; moderation?: string },
  text: Text,
): string {
  const waiting = of.moderation !== undefined && of.moderation !== "published";
  const name = waiting ? String(of.moderation) : of.status;
  const label = text.t(waiting ? `moderation.${name}` : `status.${name}`);
  return `<span class="status status-${escapeAttr(name)}">${escapeHTML(label)}</span>`;
}

/** The mark of a kind, in the tile the rest of the product uses for it. */
function kindMark(kind: string, size = 16): string {
  return `<span class="kind-mark kind-${escapeAttr(kind)}" aria-hidden="true">${
    kind === "bug" ? icons.bug(size) : icons.idea(size)
  }</span>`;
}

/**
 * What a repository takes, as the marks of its kinds rather than as words:
 * the same coloured mark Review puts beside a report of that kind, so the bug
 * on a repository's row is the bug on every report in it. Bare, not in a
 * tile: a tile beside the row's buttons reads as one more button. Named for
 * whoever cannot see the picture, since the picture is all there is.
 */
/** The small word on anything only the team can see. */
function privateMark(text: Text): string {
  return `<span class="mono-tag" data-private="true">${escapeHTML(text.t("visibility.tag"))}</span>`;
}

function acceptsMarks(repo: { accepts_bugs: boolean; accepts_ideas: boolean }, text: Text, size = 15): string {
  const mark = (kind: string) =>
    `<span class="kind kind-${kind}" role="img" title="${escapeAttr(text.t(`kind.${kind}`))}"
       aria-label="${escapeAttr(text.t(`kind.${kind}`))}" data-accepts="${kind}">${
      kind === "bug" ? icons.bug(size) : icons.idea(size)
    }</span>`;
  return (repo.accepts_bugs ? mark("bug") : "") + (repo.accepts_ideas ? mark("idea") : "");
}

/** How many of one kind a project has, and what that number is called. */
interface ProjectCount {
  label: string;
  count: number;
  attrs: string;
}

/**
 * What a project's row says, wherever it is listed: its name over where it is,
 * how much of each kind it has, and what waits for the team. A kind the project
 * does not take and has nothing of is left out, with its place kept, so the
 * columns still line up.
 */
function projectCells(
  p: { name: string; sub: string; mark?: string; tags?: string; pending: number; bugs: ProjectCount | null; ideas: ProjectCount | null },
  text: Text,
): string {
  const count = (icon: string, c: ProjectCount | null) =>
    c === null
      ? `<span class="project-n"></span>`
      : `<span class="project-n" role="img" ${c.attrs} title="${escapeAttr(c.label)}" aria-label="${escapeAttr(c.label)}: ${escapeAttr(text.number(c.count))}">${icon}<span class="project-w">${escapeHTML(c.label)}:</span> ${escapeHTML(text.number(c.count))}</span>`;
  return `${p.mark ?? ""}<span class="project-name"><b>${escapeHTML(p.name)}</b><small>${escapeHTML(p.sub)}</small>${p.tags ?? ""}</span>
    ${count(icons.bug(13), p.bugs)}${count(icons.idea(13), p.ideas)}
    <span class="project-wait">${
      p.pending > 0
        ? `<span class="ov-chip warn" data-pending="${p.pending}">${escapeHTML(text.t("panel.queue"))}: ${escapeHTML(text.number(p.pending))}</span>`
        : `<span class="project-calm">${escapeHTML(text.t("overview.nothingPending"))}</span>`
    }</span>`;
}

/** A project as the panel's pages about organisations receive it. */
export interface ProjectRow {
  slug: string;
  name: string;
  accepts_bugs: boolean;
  accepts_ideas: boolean;
  icon?: string;
  private?: boolean;
  /** What waits for the team, and what is published and still open. */
  pending: number;
  open_bugs: number;
  open_ideas: number;
}

/** The projects of one organisation as rows: each opens its page, and what can be done to it is beside it. */
function projectRows(org: string, projects: ProjectRow[], text: Text, actions?: (p: ProjectRow) => string): string {
  // One project with a picture gives every row its place for one, or the names would not line up.
  const marked = projects.some((p) => p.icon);
  const open = (takes: boolean, count: number, kind: string, key: string): ProjectCount | null =>
    takes || count > 0 ? { label: text.t(key), count, attrs: takes ? `data-accepts="${kind}"` : "" } : null;
  return projects
    .map((p) => {
      const cells = projectCells(
        {
          name: p.name,
          sub: `/${org}/${p.slug}`,
          mark: marked ? markOf(p.name, p.icon, "si-mark repo-si-mark") : "",
          tags: p.private ? privateMark(text) : "",
          pending: p.pending,
          bugs: open(p.accepts_bugs, p.open_bugs, "bug", "org.openBugs"),
          ideas: open(p.accepts_ideas, p.open_ideas, "idea", "org.openIdeas"),
        },
        text,
      );
      const cls = `project${marked ? " marked" : ""}`;
      return `<li data-repo="${escapeAttr(p.slug)}"><a class="${cls}" href="/panel/${escapeAttr(org)}/repos/${escapeAttr(p.slug)}">${cells}${
        actions ? "" : `<span class="project-go">${icons.chevron(14)}</span>`
      }</a>${actions ? `<span class="project-acts">${actions(p)}</span>` : ""}</li>`;
    })
    .join("");
}

/** The way to a public page, as an icon. A link, so it can open in a tab of its own. */
function publicLink(href: string, text: Text): string {
  return `<a class="icon-button" href="${escapeAttr(href)}" title="${escapeAttr(text.t("shell.publicBoard"))}" aria-label="${escapeAttr(text.t("shell.publicBoard"))}">${icons.open(16)}</a>`;
}

/** The ranges the chart can go back, in days. The server answers these and no others. */
export const overviewRanges = [7, 30, 90] as const;

/**
 * The chart of what arrived, as its own piece so that choosing another range
 * redraws it without redrawing the page around it.
 *
 * Two lines, one per kind, on one scale: "three reports" and "three bugs" are
 * different news, and the line for each is the only place that can say which it
 * was. The column under the pointer carries the day and both numbers.
 */
export function overviewActivity(data: OverviewData, text: Text): string {
  const series = data.series ?? [];
  const arrived = series.reduce((sum, day) => sum + day.reports, 0);
  const days = series.length;
  const range = overviewRanges
    .map(
      (n) => `<button type="button" class="ov-seg-btn" data-days="${n}" aria-pressed="${n === days}">${escapeHTML(text.t("overview.rangeDays", { count: n }))}</button>`,
    )
    .join("");

  return `<div class="ov-card ov-chart" data-ov="activity">
    <div class="ov-chart-head">
      <div>
        <span class="ov-lbl">${escapeHTML(text.t("overview.reports"))}</span>
        <span class="ov-chip">${escapeHTML(text.number(arrived))}</span>
        <div class="ov-legend">
          <span><i class="ov-key idea"></i>${escapeHTML(text.t("overview.ideas"))}</span>
          <span><i class="ov-key bug"></i>${escapeHTML(text.t("overview.bugs"))}</span>
        </div>
      </div>
      <span class="ov-seg" role="group" aria-label="${escapeAttr(text.t("overview.range"))}">${range}</span>
    </div>
    ${trendChart(
      [
        { key: "idea", values: series.map((day) => day.ideas ?? 0) },
        { key: "bug", values: series.map((day) => day.bugs ?? 0) },
      ],
      {
        width: 640,
        height: 190,
        from: series.length > 0 ? text.date(series[0]!.day) : "",
        to: series.length > 0 ? text.date(series[series.length - 1]!.day) : "",
        meta: series.map((day) => ({ day: day.day, bug: day.bugs ?? 0, idea: day.ideas ?? 0, reports: day.reports })),
      },
    )}
  </div>`;
}

/** One thing somebody can act on now, and where acting on it starts. */
export interface Need {
  tone: "bad" | "warn";
  icon: "queue" | "idea" | "bug" | "bell";
  title: string;
  why: string;
  action: string;
  href: string;
}

/** How long a wait has to be before it is no longer ordinary, in seconds. */
const LONG_WAIT = 2 * 86400;
const LONG_SILENCE = 7 * 86400;

/**
 * What needs this person, most urgent first. Each is read from a number the
 * server counted and leads to the list it counted, so that "7 have no reply"
 * and the seven it opens cannot be two different sevens.
 *
 * Nothing is drawn for a thing that is zero: a list of "0 of this, 0 of that"
 * is a list somebody has to read to learn that nothing is wrong.
 */
export function overviewNeeds(data: OverviewData, text: Text, now: number, pushOff = false): Need[] {
  const out: Need[] = [];
  const age = (at: number) => text.age(Math.max(0, now - at));
  const wait = (n: number, key: string, oldest: number, href: string, icon: Need["icon"], action: string) => {
    if (n <= 0) return;
    const late = oldest > 0 && now - oldest > LONG_WAIT;
    out.push({
      tone: late ? "bad" : "warn",
      icon,
      title: text.t(key, { count: text.number(n) }),
      why: oldest > 0 ? text.t("overview.oldest", { age: age(oldest) }) : "",
      action: text.t(action),
      href,
    });
  };
  wait(data.waiting_messages, "overview.needsComments", data.waiting_oldest, "/review?mode=pending", "queue", "overview.actReview");
  wait(data.waiting_reports, "overview.needsReports", data.waiting_oldest, "/review?mode=pending", "queue", "overview.actReview");

  if (data.unanswered > 0) {
    const silent = data.unanswered_oldest > 0 && now - data.unanswered_oldest > LONG_SILENCE;
    out.push({
      tone: silent ? "bad" : "warn",
      icon: "idea",
      title: text.t("overview.needsUnanswered", { count: text.number(data.unanswered) }),
      why: [
        data.unanswered_oldest > 0 ? text.t("overview.oldest", { age: age(data.unanswered_oldest) }) : "",
        data.unanswered_most_votes > 0 ? text.t("overview.mostVoted", { count: text.number(data.unanswered_most_votes) }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      action: text.t("overview.actAnswer"),
      href: "/review?mode=all&reply=none&state=open",
    });
  }
  if (data.not_on_forge > 0) {
    out.push({
      tone: "warn",
      icon: "bug",
      title: text.t("overview.needsForge", { count: text.number(data.not_on_forge) }),
      why: "",
      action: text.t("overview.actOpen"),
      href: "/review?mode=all&kind=bug&status=confirmed",
    });
  }
  if (data.failed_jobs > 0) {
    out.push({
      tone: "warn",
      icon: "bell",
      title: text.t("overview.needsFailed", { count: text.number(data.failed_jobs) }),
      why: text.t("overview.needsFailedWhy"),
      action: text.t("overview.actCheck"),
      href: "/panel/notifications",
    });
  }
  // Their team is told through Push and this browser is not on the list: nobody is told until each person turns it on.
  if (pushOff && data.push_boards > 0) {
    out.push({
      tone: "warn",
      icon: "bell",
      title: text.t("overview.needsPush"),
      why: text.t("overview.needsPushWhy"),
      action: text.t("overview.actTurnOn"),
      href: "/panel/notifications",
    });
  }
  // The urgent ones first, and otherwise in the order above.
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1));
}

/**
 * The front page of the panel, the same one for everybody on the team.
 *
 * It answers what a person looking after support asks first: what is waiting
 * for me, how busy has it been, and where is the work. The numbers on top are
 * the ones somebody acts on, each a way into the listing it counts; beside the
 * last thirty days are the newest reports, and underneath, one tile per
 * repository with what is waiting in it.
 *
 * One order, decided here. A page that every account rearranges is one nobody
 * can talk about: "the third card" and "the one at the top" stop meaning
 * anything, and a card somebody hid is a screen the person beside them cannot
 * see. The counting is the server's, not the browser's: a portal that has been
 * useful for two years opens as fast as one installed this morning.
 *
 * `now` is given rather than read so the age of the last report can be tested.
 */
export function overviewScreen(
  data: OverviewData,
  text: Text,
  now: number = Math.floor(Date.now() / 1000),
  pushOff = false,
): string {
  const number = (value: number) => escapeHTML(text.number(value));
  const label = (key: string, params?: Record<string, string | number>) => escapeHTML(text.t(key, params));
  const total = Object.values(data.kinds).reduce((a, b) => a + b, 0);
  const team = data.server === false;

  /** What the number counts, read from the same place the listing reads it. */
  const count = (name: string, n: number) => `<span>${label(name)}: ${number(n)}</span>`;
  /** A number with the icon of what it counts; the name is for the pointer and for a screen reader. */
  const iconCount = (mark: string, name: string, n: number) =>
    `<span title="${label(name)}" aria-label="${label(name)}: ${number(n)}">${mark} ${number(n)}</span>`;

  /** "See more" that opens the detail in a dialog, at the foot of what it is about. */
  const seeMore = (detail: string, key: string) =>
    `<button type="button" class="ov-more" data-ov-open="${detail}">${label(key)}${icons.chevron(12)}</button>`;

  const fill = (value: number, of: number, hue: string) =>
    `<span class="bar-track"><span class="bar-fill hue-${escapeAttr(hue)}" data-fill="${
      of > 0 ? Math.min(20, Math.max(0, Math.round((value / of) * 20))) : 0
    }"></span></span>`;

  // The whole tile is what opens the detail: a line of "see more" under every
  // figure was a second thing to aim at, and the figure itself is the thing
  // somebody wants more of. A div that says it is a button and can be reached
  // and pressed from the keyboard, because the tile holds blocks and a button
  // element may not.
  const kpi = (id: string, name: string, icon: string, value: string, sub: string[], detail: string, meter = "") => `
    <div class="ov-kpi" data-ov="${id}" data-ov-open="${detail}" role="button" tabindex="0" aria-haspopup="dialog">
      <div class="ov-kpi-top"><span class="ov-lbl">${label(name)}</span>${icon}</div>
      <div class="ov-kpi-main"><span class="ov-kpi-v">${value}</span></div>
      <div class="ov-meter">${meter}</div>
      <div class="ov-kpi-sub">${sub.filter(Boolean).join("")}</div>
    </div>`;

  const box = (id: string, title: string, body: string, tail = "") => `
    <section class="ov-box" data-ov="${id}">
      <span class="ov-pill">${escapeHTML(title)}${tail ? `<span class="ov-pill-n">${tail}</span>` : ""}</span>
      ${body}
    </section>`;

  const nothing = `<p class="ov-empty">${label("overview.nothingYet")}</p>`;

  /** A line in a list: a mark, a name, and what to say about it on the right. */
  const row = (href: string | null, lead: string, title: string, right: string) => {
    const inner = `${lead}<span class="ov-row-main"><b>${title}</b></span><span class="ov-row-r">${right}</span>`;
    const cls = lead ? "ov-row" : "ov-row bare";
    return href
      ? `<a class="${cls}" href="${escapeAttr(href)}">${inner}</a>`
      : `<div class="${cls}">${inner}</div>`;
  };

  const age = (at: number) => text.age(Math.max(0, now - at));
  const waiting = data.waiting_reports + data.waiting_messages;
  const kpis = `<div class="ov-kpis">
    ${kpi(
      "pending",
      "panel.queue",
      icons.queue(),
      number(waiting),
      [
        count("overview.reports", data.waiting_reports),
        count("review.messages", data.waiting_messages),
        data.waiting_oldest > 0 ? `<span>${label("overview.oldest", { age: age(data.waiting_oldest) })}</span>` : "",
      ],
      "waiting",
    )}
    ${kpi(
      "unanswered",
      "overview.unanswered",
      icons.idea(),
      number(data.unanswered),
      [
        data.unanswered_oldest > 0 ? `<span>${label("overview.oldest", { age: age(data.unanswered_oldest) })}</span>` : `<span>${label("overview.nothingYet")}</span>`,
        data.unanswered_most_votes > 0 ? `<span>${label("overview.mostVoted", { count: text.number(data.unanswered_most_votes) })}</span>` : "",
      ],
      "unanswered",
    )}
    ${kpi(
      "reply",
      "overview.firstReply",
      icons.check(),
      data.answered > 0 ? escapeHTML(text.age(data.first_reply)) : "—",
      [
        data.answerable > 0
          ? `<span>${label("overview.answeredOf", { answered: text.number(data.answered), total: text.number(data.answerable) })}</span>`
          : `<span>${label("overview.nothingYet")}</span>`,
      ],
      "replies",
      fill(data.answered, data.answerable, "published"),
    )}
    ${kpi(
      "reports",
      "overview.reports",
      icons.repository(),
      number(total),
      [iconCount(icons.bug(12), "overview.bugs", data.kinds.bug ?? 0), iconCount(icons.idea(12), "overview.ideas", data.kinds.idea ?? 0)],
      "arrived",
    )}
  </div>`;

  const activity = overviewActivity(data, text);

  const needs = overviewNeeds(data, text, now, pushOff);
  const needsBox = box(
    "needs",
    text.t("overview.needsYou"),
    needs.length === 0
      ? `<div class="ov-allok">${icons.check(22)}<span>${label("overview.nothingNeedsYou")}</span></div>`
      : `<div class="ov-needs">${needs
          .map(
            (n) => `<a class="ov-need ${n.tone}" href="${escapeAttr(n.href)}">
              <span class="ov-need-mark">${icons[n.icon](14)}</span>
              <span class="ov-need-text"><b>${escapeHTML(n.title)}</b>${n.why ? `<span>${escapeHTML(n.why)}</span>` : ""}</span>
              <span class="ov-chip">${escapeHTML(n.action)}</span>
            </a>`,
          )
          .join("")}</div>`,
    needs.length > 0 ? number(needs.length) : "",
  );

  const recent = box(
    "recent",
    text.t("overview.recent"),
    (data.recent ?? []).length === 0
      ? nothing
      : `<div class="ov-rows">${data.recent
          .map((b) =>
            row(
              `/i/${b.public_id}`,
              kindMark(b.kind),
              escapeHTML(b.title),
              `${stateChip(b, text)}<span class="ov-when">${escapeHTML(text.age(Math.max(0, now - b.created_at)))}</span>`,
            ),
          )
          .join("")}</div>`,
  );

  // The repositories, busiest first, each a way into its own share of the work.
  // What is waiting is the number somebody acts on, so it wears the colour of a
  // thing that is waiting rather than being the third grey number in a row.
  const boards = box(
    "boards",
    text.t("portal.boards"),
    (data.boards ?? []).length === 0
      ? nothing
      : `<div class="projects">${data.boards
          .map(
            (b) => `<button type="button" class="project" data-ov-open="repo" data-board="${escapeAttr(`${b.org}/${b.repo}`)}">${projectCells(
              {
                name: b.name,
                sub: b.organization,
                pending: b.pending,
                bugs: { label: text.t("overview.bugs"), count: b.bugs, attrs: "data-ov-bugs" },
                ideas: { label: text.t("overview.ideas"), count: b.ideas, attrs: "data-ov-ideas" },
              },
              text,
            )}<span class="project-go">${icons.chevron(14)}</span></button>`,
          )
          .join("")}</div>`,
    number(data.repositories),
  );

  const top = box(
    "top",
    text.t("board.sortVotes"),
    (data.top ?? []).length === 0
      ? nothing
      : `<div class="ov-rows">${data.top
          .map((b) =>
            row(
              `/i/${b.public_id}`,
              `<span class="ov-score">${number(b.votes)}</span>`,
              escapeHTML(b.title),
              stateChip(b, text),
            ),
          )
          .join("")}</div><div class="ov-box-foot">${seeMore("voted", "overview.seeTop")}</div>`,
  );

  /** The order work moves in, so a list reads as a pipeline rather than as a ranking. */
  const flow: Record<string, string[]> = {
    idea: ["new", "planned", "in_progress", "done", "declined"],
    bug: ["new", "confirmed", "in_progress", "closed", "declined"],
  };

  /**
   * A list of counts. With a vocabulary it lists every state the kind can be
   * in, the empty ones too: a team deciding what to tell people is working
   * from the states that exist, and a state with nobody in it is a state that
   * looks as if it were missing. Without one it lists what has something.
   */
  const split = (id: string, title: string, counts: Record<string, number>, name: (key: string) => string, order: string[] = []) => {
    const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
    const entries = [
      ...order.map((key): [string, number] => [key, counts[key] ?? 0]),
      ...Object.entries(counts).filter(([key, n]) => !order.includes(key) && n > 0),
    ]
      .filter(([, n]) => order.length > 0 || n > 0)
      .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1]);
    const most = Math.max(1, ...entries.map(([, n]) => n));
    return `<section class="ov-share" data-ov="${id}">
        <h2>${escapeHTML(title)}<span class="ov-share-n">${number(Object.values(counts).reduce((a, b) => a + b, 0))}</span></h2>
        ${
          entries.length === 0
            ? nothing
            : `<div class="ov-rows">${entries
                .map(([key, n]) => row(null, "", escapeHTML(name(key)), `<span class="ov-bar">${fill(n, most, key)}</span><b>${number(n)}</b>`))
                .join("")}</div>`
        }
      </section>`;
  };

  const byKind = data.statuses_by_kind ?? {};
  const ideaStatuses = split("idea-statuses", text.t("overview.ideasByStatus"), byKind.idea ?? {}, (k) => text.t(`status.${k}`), flow.idea);
  const bugStatuses = split("bug-statuses", text.t("overview.bugsByStatus"), byKind.bug ?? {}, (k) => text.t(`status.${k}`), flow.bug);
  const moderation = split("moderation", text.t("overview.byModeration"), data.moderation, (k) => text.t(`moderation.${k}`));

  return `<header class="ov-head">
      <h1 class="ov-title">${icons.overview(18)}<span>${label("shell.overview")}</span></h1>
      <div class="ov-sum">
        <span><i class="ov-dot ok"></i>${label("overview.published")}: <b>${number(data.published)}</b></span>
        ${team ? "" : `<span>${label("shell.organizations")}: <b>${number(data.organizations)}</b></span>
        <span>${label("shell.people")}: <b>${number(data.people)}</b></span>`}
      </div>
      <span class="ov-spacer"></span>
      <a class="ov-btn" href="/review?mode=pending">${icons.queue(15)}<span>${label("review.title")}</span></a>
    </header>
    <div class="ov-body">
      ${total === 0 ? `<p class="ov-lead">${label("overview.emptyLead")}</p>` : ""}
      ${kpis}
      <div class="ov-grid ov-main">${activity}${needsBox}</div>
      ${boards}
      <div class="ov-grid ov-two">${recent}${top}</div>
      <div class="ov-box ov-shares">
        <span class="ov-pill">${label("overview.breakdown")}</span>
        ${ideaStatuses}${bugStatuses}${moderation}
      </div>
    </div>
    ${overviewDialog(text)}`;
}

/**
 * Everything this account may triage, wherever it lives.
 *
 * The panel had a queue per board and a public page per board, and nothing
 * else: somebody looking after four repositories had no screen that answered
 * "what is waiting for me", and no way to find a report that had already been
 * published — which is most of them, and the ones people write in asking about.
 *
 * What it shows is decided by the server from the roles this account holds, so
 * a collaborator with one repository sees one repository here. The filters are
 * in the address, which is what makes a filtered view something you can send to
 * somebody else.
 */
export interface ReportRow extends Brief {
  moderation: string;
  /** Already sent by /api/reports; the row needs it to be decidable at a
      glance, which is the whole point of the review screen. */
  body?: string;
  board?: { org: string; repo: string; name: string; organization: string };
  /** The version of the report this row lists. */
  revision?: number;
  /** Who is responsible for it, where more than one person works on its project. */
  assignee?: { name: string; me: boolean };
}

export interface ReportsData {
  items: ReportRow[];
  /**
   * The messages waiting across every board this account may triage. Here
   * rather than on a screen of their own: somebody working through what has
   * arrived does not care which of the two kinds it is, and a second screen is
   * a second place to remember to look.
   */
  comments?: WaitingComment[];
  boards: { org: string; repo: string; name: string; organization: string }[];
  /** Whether more than one person works on any of them, so that "mine" is a question. */
  shared?: boolean;
  counts: {
    moderation: Record<string, number>;
    status: Record<string, number>;
    kind: Record<string, number>;
    /** What each switch would show under the other filters: all, open, closed, done, undone. */
    state?: Record<string, number>;
    /** Reports waiting on each board, keyed "org/repo". */
    waiting?: Record<string, number>;
  };
}

export interface ReportFilters {
  moderation: string;
  kind: string;
  status: string;
  /** "", "open" or "closed": of the published reports, the way the public board splits them. */
  state: string;
  /** "", "done" or "undone", only with state "closed". */
  outcome: string;
  /** "" or "none": of the published reports that are not finished, the ones no member of the team has written on. */
  reply: string;
  /** "" or "me": the ones the reader is responsible for. */
  assignee: string;
  board: string;
  sort: string;
  /** "", "day", "week", "month" or "older": how old a report is, by when it was made. */
  age: string;
  q: string;
}

/** Every status either kind can be in, in the order the work goes through. */
const everyStatus = [
  "new",
  "confirmed",
  "planned",
  "in_progress",
  "done",
  "closed",
  "declined",
];

/** What the review screen is showing, all of it read from the address. */
export interface ReviewView {
  mode: "pending" | "all";
  chosen: string;
  /** Only the archive narrows; what is waiting is never filtered. */
  filters: ReportFilters;
  /** Whether a further page may exist past what is drawn. */
  more: boolean;
  /** Seconds since the epoch, given rather than read so the rows can be tested. */
  now: number;
  /** What waits, as the bar counts it: shown on its tab from either mode. */
  waiting?: number;
  /** The repositories whose reports are folded away, by the name their heading carries. */
  folded?: ReadonlySet<string>;
}

/**
 * Reviewing what is waiting: one screen, two panes, one job.
 *
 * It replaces a list that did three jobs at once — decide what is pending,
 * search the archive, and moderate messages — with the controls of the second
 * stacked on top of the first. Measured on that screen with six messages
 * waiting: the reports visible without scrolling were **none**, on a screen
 * titled Reports.
 *
 * The shape is the house's, not an invention and not a mail client: a list
 * of 545px capped at 52% with its border, the
 * detail beside it, starting below the top bar because the bar stays (the icon
 * that opens this is also the way out). The rows are the menu's recipe, which
 * is what this product already uses for a chosen row.
 *
 * Two rules the old screen broke and this one keeps:
 *
 *   - **One counter.** What the bar says is what is in here. The badge used to
 *     add reports and messages together while the tabs below counted only
 *     reports, so the same screen showed 19, 16 and 13.
 *   - **A filter narrows, it never reveals.** The messages used to vanish the
 *     moment any report filter was touched. That is why the filters live only
 *     in the archive: what is waiting is a queue to empty, and a queue you can
 *     narrow is a queue where something waits unseen.
 */
export function reviewScreen(data: ReportsData, view: ReviewView, text: Text): string {
  return `<div class="review" data-page-title="${escapeAttr(text.t("review.title"))}">
    <div class="rev-head">
      <span class="rev-where">${icons.queue(15)}<span>${escapeHTML(text.t("review.title"))}</span></span>
      <div class="rev-modes">
        <button class="tab${view.mode === "pending" ? " on" : ""}" data-mode="pending">
          ${escapeHTML(text.t("review.pending"))}
          ${
            // The waiting count stays on its tab from either mode. It is the
            // server's, the number the bar shows — the two never disagree.
            `<span class="count-chip">${escapeHTML(text.number(view.waiting ?? 0))}</span>`
          }</button>
        <button class="tab${view.mode === "all" ? " on" : ""}" data-mode="all">${escapeHTML(text.t("review.history"))}</button>
      </div>
      <span class="rev-spacer"></span>
      <button type="button" class="icon-button" data-leave
        title="${escapeAttr(text.t("action.close"))}"
        aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(18)}</button>
    </div>
    <div class="rev-body">
      <aside class="rev-side">
        ${view.mode === "all" ? reviewFilters(data, view.filters, text) : ""}
        ${
          (data.items ?? []).some((r) => r.moderation === "pending")
            ? `<div class="rev-select"><button type="button" class="fb-reset" data-bulk-toggle aria-pressed="false">${escapeHTML(text.t("board.select"))}</button></div>`
            : ""
        }
        <div class="rev-list" data-list>${reviewList(data, view, text)}</div>
        <div class="rev-bulk" data-bulk hidden>
          <button type="button" class="rev-bulk-all" role="checkbox" aria-checked="false" data-bulk-all><span class="rev-check" aria-hidden="true"></span><span>${escapeHTML(text.t("board.selectAll"))}</span></button>
          <span class="rev-bulk-n" data-bulk-n role="status" aria-live="polite"></span>
          <span class="rev-bulk-do">
            <button type="button" class="button small primary" data-bulk-do="published" disabled>${escapeHTML(text.t("panel.approve"))}</button>
            <button type="button" class="button small" data-bulk-do="rejected" disabled>${escapeHTML(text.t("panel.reject"))}</button>
            <button type="button" class="button small danger" data-bulk-do="spam" disabled>${escapeHTML(text.t("panel.spam"))}</button>
            <button type="button" class="icon-button" data-bulk-cancel aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(16)}</button>
          </span>
        </div>
      </aside>
      <div class="rev-veil" data-shut></div>
      <section class="rev-detail">
        <button type="button" class="rev-shut" data-shut
          title="${escapeAttr(text.t("action.close"))}"
          aria-label="${escapeAttr(text.t("action.close"))}">${icons.chevron(18)}</button>
        <div data-detail></div>
      </section>
    </div>
    <div class="rev-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> ${escapeHTML(text.t("review.keyMove"))}</span>
      <span><kbd>P</kbd> ${escapeHTML(text.t("panel.approve"))}</span>
      <span><kbd>R</kbd> ${escapeHTML(text.t("panel.reject"))}</span>
      <span><kbd>S</kbd> ${escapeHTML(text.t("panel.spam"))}</span>
      <span><kbd>${escapeHTML(modKey())}</kbd><kbd>K</kbd> ${escapeHTML(text.t("board.search"))}</span>
      <span><kbd>Esc</kbd> ${escapeHTML(text.t("review.keyLeave"))}</span>
    </div>
  </div>`;
}

/**
 * The archive's controls: a search box, the sides, and one menu for everything
 * else that narrows the list, the same menu every list has.
 *
 * It used to be four selects, two rows of tabs and a switch in a column of
 * 545px, and was the screen where the filters crowded each other most. An option
 * that would find nothing is not offered.
 */
function reviewFilters(data: ReportsData, filters: ReportFilters, text: Text): string {
  const counts = data.counts ?? { moderation: {}, status: {}, kind: {} };
  const states = counts.state ?? {};
  const some = (values: FilterOption[], chosen: string) => values.filter((v) => v.count === undefined || v.count > 0 || chosen.split(",").includes(v.value));
  const all = { value: "", label: text.t("board.all") };

  const groups: FilterGroup[] = [
    {
      name: "kind",
      label: text.t("overview.colType"),
      value: filters.kind,
      options: [all, ...some([{ value: "bug", label: text.t("kind.bug"), count: counts.kind.bug ?? 0 }, { value: "idea", label: text.t("kind.idea"), count: counts.kind.idea ?? 0 }], filters.kind)],
    },
    {
      name: "moderation",
      label: text.t("board.moderation"),
      multi: true,
      value: filters.moderation,
      options: [
        all,
        ...some(["pending", "published", "rejected", "spam"].map((m) => ({ value: m, label: text.t(`moderation.${m}`), count: counts.moderation[m] ?? 0 })), filters.moderation),
      ],
    },
    {
      name: "status",
      label: text.t("overview.colStatus"),
      // Shipped and fixed are one word, completed, so they are one option that finds both and counts both.
      // An old address that asks for fixed shows completed as the one chosen.
      multi: true,
      value: filters.status.split(",").map((v) => (v === "closed" ? "done" : v)).join(","),
      options: [
        all,
        ...some(
          everyStatus
            .filter((s) => s !== "closed")
            .map((s) => ({ value: s, label: text.t(`status.${s}`), count: (counts.status[s] ?? 0) + (s === "done" ? (counts.status.closed ?? 0) : 0) })),
          filters.status.split(",").map((v) => (v === "closed" ? "done" : v)).join(","),
        ),
      ],
    },
    {
      // How old: the last day, week or month, or what has been there longer than a month.
      name: "age",
      label: text.t("board.date"),
      value: filters.age,
      options: [
        all,
        { value: "day", label: text.t("board.ageDay") },
        { value: "week", label: text.t("board.ageWeek") },
        { value: "month", label: text.t("board.ageMonth") },
        { value: "older", label: text.t("board.ageOlder") },
      ],
    },
    {
      // Under "Closed", what the team decided; the other sides have nothing to choose here.
      name: "outcome",
      label: text.t("board.result"),
      value: filters.outcome,
      options:
        filters.state === "closed"
          ? [
              all,
              { value: "done", label: text.t("board.outcomeDone"), count: states.done ?? 0 },
              { value: "undone", label: text.t("board.outcomeUndone"), count: states.undone ?? 0 },
            ]
          : [],
    },
  ];

  // The side the list is really on. What nobody has answered means what is still open, and the server reads
  // it so even with no side chosen: the tab that is on and the count have to say the side the rows are of.
  const onSide = filters.state || (filters.reply === "none" ? "open" : "");
  // How many the list holds under everything chosen: the number on the tab that is on, or on its outcome.
  const shown = states[onSide === "closed" && filters.outcome ? filters.outcome : onSide || "all"] ?? 0;

  // The repository is a control of its own beside the filters: it has the most answers and is chosen the most.
  const repository: FilterGroup = {
    name: "board",
    label: text.t("overview.colRepository"),
    value: filters.board,
    options: data.boards.length < 2 ? [] : [all, ...data.boards.map((b) => ({ value: `${b.org}/${b.repo}`, label: `${b.organization} / ${b.name}` }))],
  };

  // Open and closed as the public board has them, with what each would show.
  const count = (key: string) => `<span class="count-chip">${escapeHTML(text.number(states[key] ?? 0))}</span>`;
  const side = (value: string, icon: string, label: string, key: string) =>
    `<button class="tab${onSide === value ? " on" : ""}" data-rstate="${value}" aria-pressed="${onSide === value}">
      ${icon}<span class="rev-side-name">${escapeHTML(label)}</span>${count(key)}</button>`;
  const sides = `<div class="tabs rev-sides">
      ${side("", icons.bullets(14), text.t("board.all"), "all")}${side("open", icons.circle(14), text.t("board.open"), "open")}${side("closed", icons.circleCheck(14), text.t("board.closed"), "closed")}
    </div>`;

  // Only their own where there is somebody else to have the others. One that is on stays in sight to be turned off.
  const mine = data.shared === true || filters.assignee === "me";
  const toggle = (attribute: string, on: boolean, label: string) =>
    `<button type="button" class="fb-switch" role="switch" ${attribute} aria-checked="${on}"><span>${escapeHTML(label)}</span><i class="fb-switch-track" aria-hidden="true"><i class="fb-switch-knob"></i></i></button>`;

  const chips = filterChips(
    [...groups, repository].flatMap((g) =>
      // One chip for each thing chosen, and each comes off by itself.
      chosenValues(g).flatMap((v) => {
        const chosen = g.options.find((o) => o.value === v);
        return chosen ? [{ name: g.multi ? `${g.name}:${v}` : g.name, label: chosen.label }] : [];
      }),
    ),
    text.t("board.clear"),
  );

  return `<div class="rev-filter">
    <label class="search-box">
      ${icons.search(14)}
      <input type="search" data-q value="${escapeAttr(filters.q)}"
        placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" />
    </label>
    ${sides}
    <div class="fb${mine ? " with-mine" : ""}">${filterMenu(groups, text.t("board.filters"), text)}${choiceMenu(repository, text, icons.repository(14))}${sortMenu(
      {
        name: "sort",
        label: text.t("board.sort"),
        value: filters.sort,
        options: [
          { value: "", label: text.t("review.sortUpdated") },
          { value: "reported", label: text.t("review.sortReported") },
          { value: "oldest", label: text.t("board.sortOldest") },
          { value: "votes", label: text.t("board.sortVotes") },
        ],
      },
      text.t("board.sort"),
      text,
    )}${toggle("data-rreply", filters.reply === "none", text.t("overview.colUnanswered"))}${mine ? toggle("data-rmine", filters.assignee === "me", text.t("review.mine")) : ""}</div>
    ${chips}
    <p class="fb-results" role="status" aria-live="polite">${escapeHTML(text.t("board.results", { count: text.number(shown) }))}</p>
  </div>`;
}

/**
 * The rows, on their own so a further page can be drawn without the screen.
 */
export function reviewList(data: ReportsData, view: ReviewView, text: Text): string {
  const rows = data.items ?? [];
  const waiting = data.comments ?? [];
  const chosen = view.chosen;

  // Grouped by board, because moderating is already context-switching and
  // jumping between projects on every row makes it worse.
  const boards = new Map<string, { name: string; slug: string; rows: ReportRow[] }>();
  for (const r of rows) {
    const key = r.board ? `${r.board.organization} / ${r.board.name}` : text.t("portal.boards");
    const slug = r.board ? `${r.board.org}/${r.board.repo}` : "";
    if (!boards.has(key)) boards.set(key, { name: key, slug, rows: [] });
    boards.get(key)!.rows.push(r);
  }

  // Messages hang under the report they are about: six comments on one thing
  // are one context, not six unrelated rows.
  const under = new Map<string, WaitingComment[]>();
  for (const c of waiting) {
    const key = c.item?.public_id ?? "";
    if (!under.has(key)) under.set(key, []);
    under.get(key)!.push(c);
  }

  const preview = (body: string) =>
    `<p class="rev-p">${escapeHTML(body.replace(/\s+/g, " ").trim().slice(0, 180))}</p>`;

  // How long it has been waiting, short, with the date in the title for
  // whoever needs the day. A queue is read for which has waited longest, and
  // "23 Sept 2026" makes you do the subtraction in a column a third as wide.
  const when = (at: number) =>
    `<span class="rev-w" title="${escapeAttr(text.date(at))}">${escapeHTML(
      text.age(Math.max(0, view.now - at)),
    )}</span>`;

  const commentRow = (c: WaitingComment, onItsOwn: boolean) =>
    `<button type="button" class="rev-row${onItsOwn ? "" : " child"}${
      `c:${c.id}` === chosen ? " on" : ""
    }" data-pick="c:${escapeAttr(String(c.id))}" data-what="comment">
      <span class="rev-kind msg">${icons.comment(15)}</span>
      <span class="rev-main">
        <span class="rev-t">${escapeHTML(
          onItsOwn && c.item?.title ? c.item.title : text.t("review.message"),
        )}</span>
        ${preview(c.body ?? "")}
      </span>
      ${when(c.created_at)}
    </button>`;

  const reportRow = (r: ReportRow) => {
    const kids = under.get(r.public_id) ?? [];
    // Only what is waiting can be decided, one by one or many: a report that is already published or turned down has no box.
    const box = r.moderation === "pending" ? `<span class="rev-check" aria-hidden="true"></span>` : "";
    return `<button type="button" class="rev-row${r.public_id === chosen ? " on" : ""}${
      // In the archive, what was turned away is dimmed rather than hidden:
      // it is what somebody searches the archive for, and it should still
      // read as not part of the product's public face.
      r.moderation === "rejected" || r.moderation === "spam" ? " out" : ""
    }"
        data-pick="${escapeAttr(r.public_id)}" data-what="report"${r.moderation === "pending" ? " data-pending" : ""}>
        ${box}<span class="rev-kind ${escapeAttr(r.kind)}">${r.kind === "bug" ? icons.bug(15) : icons.idea(15)}</span>
        <span class="rev-main">
          <span class="rev-t">${escapeHTML(r.title)}</span>
          ${preview(r.body ?? "")}
        </span>
        <span class="rev-end">${when(r.status_changed_at ?? r.created_at)}${
          r.assignee
            ? `<span class="rev-by${r.assignee.me ? " me" : ""}" title="${escapeAttr(`${text.t("item.assignee")}: ${r.assignee.name}`)}">${escapeHTML(r.assignee.me ? text.t("item.you") : r.assignee.name)}</span>`
            : ""
        }</span>
      </button>
      ${kids.map((c) => commentRow(c, false)).join("")}`;
  };

  // A message whose report is not in this list — because the report was dealt
  // with weeks ago and only the message is waiting — still has to be drawn.
  // Counting something the list does not show is the fault this screen exists
  // to fix: the old one said 19 in the bar, 16 on one tab and 13 on the next.
  const shown = new Set(rows.map((r) => r.public_id));
  const orphans = waiting.filter((c) => !shown.has(c.item?.public_id ?? ""));

  const list =
    [...boards.values()]
      .map(
        (b) => {
          // The heading folds its reports away. The fold stays in the list, hidden,
          // so a further page or a redraw puts the rows back where they were.
          if (view.mode !== "all") {
            // What waits is never put away: a folded heading would hide work.
            return `<p class="rev-group">${escapeHTML(b.name)}
              <span class="count-chip">${escapeHTML(text.number(data.counts?.waiting?.[b.slug] ?? b.rows.length))}</span></p>
            ${b.rows.map(reportRow).join("")}`;
          }
          const folded = view.folded?.has(b.name) ?? false;
          return `<button type="button" class="rev-group fold${folded ? " shut" : ""}" data-fold="${escapeAttr(b.name)}"
            aria-expanded="${!folded}">${icons.chevron(12)}<span class="rev-group-name">${escapeHTML(b.name)}</span>
            <span class="count-chip">${escapeHTML(text.number(b.rows.length))}</span></button>
          <div class="rev-fold"${folded ? " hidden" : ""}>${b.rows.map(reportRow).join("")}</div>`;
        },
      )
      .join("") +
    (orphans.length === 0
      ? ""
      : `<p class="rev-group">${escapeHTML(text.t("review.messages"))}
          <span class="count-chip">${escapeHTML(text.number(orphans.length))}</span></p>
        ${orphans.map((c) => commentRow(c, true)).join("")}`);

  if (rows.length + waiting.length === 0) {
    const narrowed = view.mode === "all" && Object.values(view.filters).some((v) => v !== "");
    return narrowed
      ? `<div class="rev-empty">${emptyState(text.t("review.nothingMatches"), icons.search(28))}
           <p class="rev-unfilter"><button type="button" class="button small" data-unfilter>${escapeHTML(
             text.t("review.clearFilters"),
           )}</button></p></div>`
      : `<div class="rev-empty">${emptyState(text.t("review.clear"), icons.check(28))}</div>`;
  }

  return (
    list +
    (view.more
      ? `<p class="rev-more"><button type="button" class="button small" data-more>${escapeHTML(
          text.t("review.more"),
        )}</button></p>`
      : "")
  );
}

/**
 * What the right-hand pane shows for whatever is selected.
 *
 * A report or a message: the list is deliberately heterogeneous — for whoever
 * is moderating there is one job, and which of the two kinds a row is is a
 * detail of the row. So this takes either, and both end in the same three
 * decisions taken with the same keys.
 */
export function reviewDetail(text: Text, comment?: WaitingComment | null): string {
  if (!comment) return `<p class="rev-nothing">${escapeHTML(text.t("review.pickOne"))}</p>`;
  // The report it is about stands above the decision: a message read without
  // knowing what it answers is a decision taken blind.
  const about = comment.item?.public_id
    ? `<p class="rev-onwhat">${escapeHTML(text.t("review.onReport"))}
         <a href="/i/${escapeAttr(comment.item.public_id)}">${escapeHTML(comment.item.title)}</a></p>`
    : "";
  return `<div class="item-team">
    <div class="team-bar">
      <p class="crumb">${escapeHTML(comment.board?.name ?? "")}</p>
      <div class="decide-actions">
        <button class="button ghost with-icon" data-act="rejected">${icons.close(16)}<span>${escapeHTML(text.t("panel.reject"))}</span></button>
        <button class="button primary with-icon" data-act="published">${icons.check(16)}<span>${escapeHTML(text.t("panel.approve"))}</span></button>
      </div>
    </div>
    <div class="team-body"><div class="team-cols alone"><div class="team-main">
      <p class="meta">
        <span class="kind">${icons.comment(14)}<span>${escapeHTML(text.t("review.message"))}</span></span>
        <span class="when">${escapeHTML(text.date(comment.created_at))} · ${escapeHTML(comment.author)}</span>
      </p>
      ${about}
      <h1 class="rev-title">${escapeHTML(comment.body)}</h1>
    </div></div></div>
  </div>`;
}

/**
 * A card of the settings panel.
 *
 * The recipe every panel screen wears: no icon, the card's name in
 * small quiet capitals, what it is for underneath, then its contents. An
 * action that belongs to the whole card — adding a user, adding a repository
 * — sits at the end of the title's line.
 */
function settingsCard(title: string, body: string, opts: { lead?: string; action?: string; tag?: string } = {}): string {
  return `<section class="bento-card settings-card">
    <div class="card-top"><h3>${escapeHTML(title)}</h3>${opts.action ?? ""}</div>
    ${opts.lead ? `<p class="card-sub">${escapeHTML(opts.lead)}</p>` : ""}
    ${body}
  </section>`;
}

/**
 * One thing in a list: a row with what it is on
 * one side and what can be done to it on the other.
 */
function settingsItem(spec: {
  lead: string;
  name: string;
  sub?: string;
  /** What the thing is, in a tag right after its name rather than at the far end of the row. */
  nameMarks?: string;
  tags?: string;
  href?: string;
  actions?: string;
  attrs?: string;
}): string {
  const main = `${spec.lead}<span class="si-text">${
    spec.nameMarks
      ? `<span class="si-name-line"><span class="si-name">${escapeHTML(spec.name)}</span>${spec.nameMarks}</span>`
      : `<span class="si-name">${escapeHTML(spec.name)}</span>`
  }${
    spec.sub ? `<span class="si-sub">${escapeHTML(spec.sub)}</span>` : ""
  }</span>${spec.tags ? `<span class="si-tags">${spec.tags}</span>` : ""}`;
  return `<li class="settings-item" ${spec.attrs ?? ""}>
    ${spec.href ? `<a class="si-main" href="${escapeAttr(spec.href)}">${main}</a>` : `<div class="si-main">${main}</div>`}
    ${spec.actions ? `<div class="si-actions">${spec.actions}</div>` : ""}
  </li>`;
}

/**
 * What an account is, in one word, for under its name: the administrator, or
 * the team. Roles are per organisation and per repository — one account can
 * own one organisation and collaborate on a repository of another — so a
 * single role written under the name would be true in one place and false in
 * the next. The word the team's replies already carry says what is true
 * everywhere.
 */
export function accountRole(me: { admin?: boolean; memberships?: Array<{ role: string }> } | null, text: Text): string {
  if (!me) return "";
  if (me.admin) return text.t("people.administrator");
  return (me.memberships ?? []).length > 0 ? text.t("comment.team") : "";
}

export function profileScreen(
  me: { username: string; avatar?: string; role: string },
  text: Text,
  sessions: SessionRow[] | null = null,
  twoStep: TwoStepView | null = null,
  passkeys: PasskeysView | null = null,
  page = "",
): string {
  const root = "/panel/account";
  const back = { href: root, label: text.t("nav.back") };
  const twoStepState = twoStep ? text.t(twoStep.enabled ? "twoStep.on" : "twoStep.off") : "";
  const passkeyCount = passkeys ? text.t("passkey.count", { count: text.number(passkeys.items.length) }) : "";
  const sessionCount = sessions ? text.t("sessions.count", { count: text.number(sessions.length) }) : "";

  if (page === "name") {
    return pageHtml(
      { title: text.t("auth.username"), note: me.username, iconHtml: icons.person(30), back },
      settingsCard(
        text.t("shell.profile"),
        `<div class="profile-head">
          ${imagePicker({ what: "avatar", current: me.avatar, label: text.t("profile.picture"), big: true }, text)}
          <div class="profile-who">
            <span class="profile-name">${escapeHTML(me.username)}</span>
            ${me.role ? `<span class="profile-role">${escapeHTML(me.role)}</span>` : ""}
          </div>
        </div>
        <form class="profile-name">
          <div class="field">
            <div class="field-head"><label for="profile-username">${escapeHTML(text.t("auth.username"))}</label>${infoTip(text.t("profile.usernameHelp"))}</div>
            <div class="input-row">
              <input type="text" id="profile-username" name="username" value="${escapeAttr(me.username)}" required
                minlength="2" maxlength="60" autocomplete="username" autocapitalize="none" spellcheck="false" />
              <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button>
            </div>
          </div>
          <p class="form-error" role="alert" hidden></p>
        </form>`,
      ),
    );
  }
  if (page === "password") {
    return pageHtml(
      { title: text.t("profile.password"), note: text.t("profile.passwordHelp"), iconHtml: icons.lock(30), back },
      settingsCard(
        text.t("profile.password"),
        `<form class="profile-password">
          ${field({ id: "current-password", name: "current", label: text.t("profile.current"), type: "password", required: true, autocomplete: "current-password" }, text)}
          ${field({ id: "new-password", name: "new", label: text.t("profile.new"), type: "password", required: true, autocomplete: "new-password" }, text)}
          ${field({ id: "new-password-again", name: "again", label: text.t("auth.passwordAgain"), type: "password", required: true, autocomplete: "new-password" }, text)}
          <p class="form-error" role="alert" hidden></p>
          <div class="settings-actions">
            <button class="button primary" type="submit">${escapeHTML(text.t("profile.change"))}</button></div>
        </form>`,
      ),
    );
  }
  if (page === "two-step" && twoStep) {
    return pageHtml(
      { title: text.t("twoStep.title"), note: twoStepState, tone: twoStep.enabled ? "ok" : "idle", iconHtml: icons.shield(30), back },
      `<div class="two-step-host" data-two-step-host>${twoStepCard(twoStep, text)}</div>${twoStepPasswordDialog(text)}`,
    );
  }
  if (page === "passkeys" && passkeys) {
    return pageHtml(
      { title: text.t("passkey.title"), note: passkeyCount, iconHtml: icons.key(30), back },
      `<div class="two-step-host" data-passkeys-host>${passkeysCard(passkeys, text)}</div>`,
    );
  }
  if (page === "sessions" && sessions) {
    return pageHtml(
      { title: text.t("sessions.title"), note: sessionCount, iconHtml: icons.monitor(30), back },
      sessionsCard(sessions, text),
    );
  }

  const account = rowHtml({ title: text.t("auth.username"), note: me.username, iconHtml: icons.person(20), href: `${root}/name` });
  const access = [
    rowHtml({ title: text.t("profile.password"), note: text.t("profile.passwordHelp"), iconHtml: icons.lock(20), href: `${root}/password` }),
    twoStep
      ? rowHtml({ title: text.t("twoStep.title"), note: twoStepState, noteTone: twoStep.enabled ? "ok" : undefined, iconHtml: icons.shield(20), href: `${root}/two-step` })
      : "",
    passkeys ? rowHtml({ title: text.t("passkey.title"), note: passkeyCount, iconHtml: icons.key(20), href: `${root}/passkeys` }) : "",
    sessions ? rowHtml({ title: text.t("sessions.title"), note: sessionCount, iconHtml: icons.monitor(20), href: `${root}/sessions` }) : "",
  ].join("");
  const signedIn = sessions ? sessionCount : "";
  return pageHtml(
    {
      title: me.username,
      note: [me.role, signedIn].filter(Boolean).join(" · ") || undefined,
      tone: sessions ? "ok" : "idle",
      figureHtml: avatar(me.avatar ?? "", { big: true }),
      actHtml: `<button type="button" class="button ghost" data-pick-avatar>${escapeHTML(text.t("profile.changeImage"))}</button>
        <input type="file" accept="image/*" id="avatar-file" hidden />`,
    },
    boxHtml(text.t("profile.boxAccount"), account) + boxHtml(text.t("profile.boxAccess"), access),
  );
}

/**
 * The account's second step, as the card shows it: `step` is which screen of
 * the card is up — the plain state, the setup (QR, key and the code that
 * confirms it) or the recovery codes, which are shown once.
 */
export interface TwoStepView {
  enabled: boolean;
  recoveryLeft: number;
  step: "state" | "setup" | "codes";
  secret: string;
  /** The QR as markup, drawn by the caller. */
  qr: string;
  codes: string[];
}

export const twoStepIdle: TwoStepView = { enabled: false, recoveryLeft: 0, step: "state", secret: "", qr: "", codes: [] };

/** Below this many recovery codes left, the card says to draw new ones. */
const RECOVERY_LOW = 2;

export function twoStepCard(v: TwoStepView, text: Text): string {
  const button = (action: string, label: string, kind = "") =>
    `<button class="button ${kind}" type="button" data-two-step="${action}">${escapeHTML(label)}</button>`;
  let body: string;
  let lead: string | undefined;
  if (v.step === "setup") {
    body = `<p class="card-sub">${escapeHTML(text.t("twoStep.scan"))}</p>
      <div class="two-step-qr">${v.qr}</div>
      <div class="field">
        <label>${escapeHTML(text.t("twoStep.setupKey"))}</label>
        <div class="input-row">
          <code class="two-step-secret" dir="ltr">${escapeHTML(formatSecret(v.secret))}</code>
          ${button("copy-key", text.t("twoStep.copyKey"))}
        </div>
      </div>
      <div class="field">
        <label for="two-step-code">${escapeHTML(text.t("twoStep.confirmCode"))}</label>
        <input id="two-step-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="${CODE_MAX_LENGTH}"
          placeholder="123456" spellcheck="false" dir="ltr" />
      </div>
      <p class="form-error" role="alert" hidden></p>
      <div class="settings-actions">${button("cancel", text.t("action.cancel"), "ghost")}${button("confirm", text.t("action.confirm"), "primary")}</div>`;
  } else if (v.step === "codes") {
    body = `<p class="card-sub">${escapeHTML(text.t("twoStep.codesWarning"))}</p>
      <ul class="two-step-codes" dir="ltr">${v.codes.map((c) => `<li>${escapeHTML(c)}</li>`).join("")}</ul>
      <div class="settings-actions">${button("copy-codes", text.t("twoStep.copy"))}${button("download-codes", text.t("twoStep.download"))}${button(
        "done",
        text.t("twoStep.done"),
        "primary",
      )}</div>`;
  } else if (!v.enabled) {
    lead = text.t("twoStep.offHint");
    body = `<div class="settings-actions">${button("start", text.t("twoStep.turnOn"), "primary")}</div>`;
  } else {
    const left = text.t("twoStep.recoveryLeft", { count: text.number(v.recoveryLeft) });
    body = `<p class="card-sub${v.recoveryLeft <= RECOVERY_LOW ? " two-step-low" : ""}">${escapeHTML(left)}${
      v.recoveryLeft <= RECOVERY_LOW ? ` ${escapeHTML(text.t("twoStep.recoveryLow"))}` : ""
    }</p>
      <div class="settings-actions">${button("new-codes", text.t("twoStep.newCodes"))}${button("off", text.t("twoStep.turnOff"), "danger")}</div>`;
  }
  const chip = v.enabled && v.step === "state" ? `<span class="ov-chip two-step-on">${escapeHTML(text.t("twoStep.on"))}</span>` : "";
  return settingsCard(text.t("twoStep.title"), body, { lead, action: chip });
}

/** One of the account's passkeys, as the server lists it. */
export interface PasskeyRow {
  id: number;
  name: string;
  created_at: number;
  last_used_at: number | null;
}

/** The account's passkeys, and whether a new one can be made here: the server and the browser both have to say yes. */
export interface PasskeysView {
  canAdd: boolean;
  items: PasskeyRow[];
}

export function passkeysCard(v: PasskeysView, text: Text): string {
  const rows = v.items
    .map((p) => {
      const added = text.t("passkey.added", { date: text.date(p.created_at) });
      const used = p.last_used_at ? text.t("passkey.lastUsed", { date: text.date(p.last_used_at) }) : text.t("passkey.neverUsed");
      return settingsItem({
        lead: `<span class="passkey-mark">${icons.key(16)}</span>`,
        name: p.name,
        sub: `${added} · ${used}`,
        actions: iconButton(
          "remove",
          text.t("passkey.remove"),
          `class="icon-button danger" data-remove-passkey="${p.id}" data-name="${escapeAttr(p.name)}"`,
        ),
      });
    })
    .join("");
  const body = `${rows ? `<ul class="settings-list">${rows}</ul>` : ""}
    ${
      v.canAdd
        ? `<div class="settings-actions">${actionButton("add", text.t("passkey.add"), "data-add-passkey", "primary")}</div>`
        : `<p class="card-sub">${escapeHTML(text.t("passkey.needHttps"))}</p>`
    }`;
  return settingsCard(text.t("passkey.title"), body, { lead: text.t("passkey.hint") });
}

/** The password asked before new recovery codes or turning it off; the words are set for each. */
function twoStepPasswordDialog(text: Text): string {
  return modal(
    {
      id: "two-step-password",
      title: text.t("twoStep.turnOff"),
      lead: text.t("twoStep.turnOffMessage"),
      body: field(
        { id: "two-step-current", name: "current", label: text.t("profile.current"), type: "password", required: true, autocomplete: "current-password" },
        text,
      ),
      submit: text.t("twoStep.turnOff"),
      formClass: "two-step-password",
    },
    text,
  );
}

/** One sign-in of this account, as the server lists it. */
export interface SessionRow {
  id: string;
  current: boolean;
  last_seen: number;
  user_agent: string;
  ip: string;
}

const BROWSER_NAMES: Record<Exclude<BrowserId, "unknown">, string> = {
  firefox: "Firefox",
  chrome: "Chrome",
  edge: "Edge",
  safari: "Safari",
  opera: "Opera",
};
const OS_NAMES: Record<Exclude<OsId, "unknown">, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
  chromeos: "ChromeOS",
};

/**
 * "Firefox · Linux". The names are products and stay as they are in every language, and a dot joins
 * them rather than a word, which would put a name first in a sentence in some languages and last in
 * others for nothing it adds.
 */
export function deviceName(userAgent: string, text: Text): string {
  const { browser, os } = userAgentLabel(userAgent);
  if (browser === "unknown" && os === "unknown") return text.t("sessions.unknownDevice");
  const b = browser === "unknown" ? text.t("sessions.unknownBrowser") : BROWSER_NAMES[browser];
  return os === "unknown" ? b : `${b} · ${OS_NAMES[os]}`;
}

/** One sign-in, on one line, in the columns the head names. */
function sessionRow(s: SessionRow, text: Text): string {
  const name = deviceName(s.user_agent, text);
  // What the confirmation calls it: the name, and the address when there is one to tell two apart.
  const called = s.ip ? `${name} (${s.ip})` : name;
  const online = text.t("sessions.online");
  return `<div class="sessions-row${s.current ? " is-current" : ""}" data-session="${escapeAttr(s.id)}">
      <span class="sessions-row__who">${
        sessionIsOnline(s)
          ? `<i class="sessions-dot sessions-dot--on" role="img" title="${escapeAttr(online)}" aria-label="${escapeAttr(online)}"></i>`
          : `<i class="sessions-dot" aria-hidden="true"></i>`
      }<b class="sessions-row__device">${escapeHTML(name)}</b></span>
      <span class="sessions-row__ip" dir="ltr">${escapeHTML(s.ip || "—")}</span>
      <span class="sessions-row__seen">${escapeHTML(text.dateTime(s.last_seen))}</span>
      <span class="sessions-row__act">${
        s.current
          ? `<span class="mono-tag accent">${escapeHTML(text.t("sessions.thisDevice"))}</span>`
          : `<button class="button" type="button" data-session-close="${escapeAttr(s.id)}" data-device="${escapeAttr(called)}">${escapeHTML(
              text.t("sessions.closeShort"),
            )}</button>`
      }</span>
    </div>`;
}

/**
 * What is inside the sessions dialog: the list under its column heads, which scrolls when it is long,
 * and the one action on all the others.
 */
export function sessionsList(sessions: SessionRow[], text: Text): string {
  const others = sessions.some((s) => !s.current)
    ? `<div class="ov-modal-foot"><button class="button danger" type="button" data-sessions-close-others>${escapeHTML(
        text.t("sessions.closeOthers"),
      )}</button></div>`
    : "";
  return `<div class="sessions-list">
      <div class="sessions-head" aria-hidden="true"><span>${escapeHTML(text.t("sessions.colDevice"))}</span><span>${escapeHTML(
        text.t("sessions.colAddress"),
      )}</span><span>${escapeHTML(text.t("sessions.colSeen"))}</span><span></span></div>
      ${sessionsInOrder(sessions)
        .map((s) => sessionRow(s, text))
        .join("")}
    </div>
    <p class="form-error" data-sessions-error role="alert" hidden></p>
    ${others}`;
}

/** Where this account is signed in: the list, on its own page. */
export function sessionsCard(sessions: SessionRow[], text: Text): string {
  return `<section class="bento-card settings-card">
    <div class="card-top"><h3>${escapeHTML(text.t("sessions.title"))}</h3></div>
    <p class="card-sub">${escapeHTML(text.t("sessions.lead"))}</p>
    <div data-sessions-body>${sessionsList(sessions, text)}</div>
  </section>`;
}

/**
 * The account's own devices for push notifications: a switch for this browser, and the list of every
 * browser the account has turned on, each of which can be taken off. A browser that cannot take part
 * says why instead of showing a switch that would do nothing.
 */
export function pushCard(view: PushView, text: Text): string {
  const blocked =
    view.support === "ready"
      ? ""
      : `<p class="hint" data-push-state="${view.support}">${escapeHTML(
          text.t(
            view.support === "denied" ? "push.denied" : view.support === "needs-install" ? "push.needsInstall" : "push.unsupported",
          ),
        )}</p>`;

  const row =
    view.support !== "ready"
      ? ""
      : controlRowHtml({
          title: text.t("push.thisDevice"),
          note: text.t("push.thisDeviceHelp"),
          iconHtml: icons.bell(20),
          ctlHtml: `<label class="toggle"><input type="checkbox" role="switch" data-push-toggle${view.thisDevice !== null ? " checked" : ""}
              aria-label="${escapeAttr(text.t("push.thisDevice"))}" /><span class="toggle-track" aria-hidden="true"></span></label>`,
        });

  const devices = view.devices.length
    ? `<ul class="settings-list push-devices">${view.devices
        .map((d) =>
          settingsItem({
            attrs: `data-push-device="${d.id}"`,
            lead: `<span class="si-mark">${icons.bell(16)}</span>`,
            name: d.label,
            sub: d.last_ok_at !== null ? text.t("push.lastOk", { date: text.dateTime(d.last_ok_at) }) : undefined,
            tags: d.id === view.thisDevice ? `<span class="mono-tag accent">${escapeHTML(text.t("push.thisDevice"))}</span>` : "",
            actions: iconButton("remove", text.t("action.delete"), `class="icon-button danger" data-push-remove="${d.id}"`),
          }),
        )
        .join("")}</ul>`
    : "";

  const test =
    view.devices.length === 0
      ? ""
      : `<div class="settings-actions"><button class="button" type="button" data-push-test>${escapeHTML(text.t("push.test"))}</button></div>`;

  return boxHtml(
    text.t("push.title"),
    `${row}<div class="set-box__body">${blocked}<p class="card-sub">${escapeHTML(text.t("push.lead"))}</p>${devices}${test}<p class="form-error" data-push-error role="alert" hidden></p></div>`,
  );
}

/** Language and look, which belong to the reader rather than to the server. */
export function appearanceScreen(
  languages: { code: string; name: string }[],
  language: string,
  theme: string,
  text: Text,
): string {
  const themeKey = theme === "system" ? "shell.themeSystem" : theme === "light" ? "shell.themeLight" : "shell.themeDark";
  const spoken = languages.find((l) => l.code === language)?.name ?? language;
  return pageHtml(
    {
      title: text.t("appearance.themeNow", { theme: text.t(themeKey) }),
      note: `${text.t("shell.language")}: ${spoken}`,
      tone: "accent",
      iconHtml: icons.palette(30),
    },
    boxHtml(text.t("shell.theme"), themeChoice(theme, text)) +
      boxHtml(
        text.t("shell.language"),
        controlRowHtml({
          title: text.t("shell.language"),
          note: text.t("appearance.lead"),
          iconHtml: icons.globe(20),
          ctlHtml: choiceField({
            id: "appearance-language",
            name: "language",
            label: text.t("shell.language"),
            options: languages.map((l) => [l.code, l.name] as [string, string]),
            selected: language,
          }),
        }),
      ),
  );
}

/** Each theme drawn as what it looks like; the chosen one is ringed. */
function themeChoice(theme: string, text: Text): string {
  const label = { light: "shell.themeLight", dark: "shell.themeDark", system: "shell.themeSystem" };
  return `<div class="theme-pictures" role="group" aria-label="${escapeAttr(text.t("shell.theme"))}">
    ${(["light", "dark", "system"] as const)
      .map(
        (value) =>
          `<button type="button" data-theme-choice="${value}" aria-pressed="${theme === value}">
            <i class="theme-thumb is-${value}" aria-hidden="true"></i><span>${escapeHTML(text.t(label[value]))}</span></button>`,
      )
      .join("")}
  </div>`;
}

/**
 * The form that says where notifications go, for a repository and for the
 * server alike.
 *
 * What it shows again is the address and the recipient, which are somebody's
 * own to read; the token is only said to be there, and left empty it keeps what
 * is stored. A form that hid the address too left nobody able to tell what they
 * had saved, or to fix one character of it.
 *
 * `server` is the server's channel as the repository sees it, and its absence
 * is the server's own form, which cannot choose itself.
 */
function channelForm(
  text: Text,
  spec: {
    /** The channel being changed; a new one has none. */
    entry?: ChannelEntry;
    /** Every channel of the list it is on, since some kinds may be there once. */
    all: ChannelEntry[];
    /** Set for a project's form; the server's own has none. */
    repo?: string;
    server?: { configured: boolean };
  },
): string {
  const entry = spec.entry;
  const current = entry?.kind ?? "ntfy";
  const kinds: [string, string][] = [
    ["ntfy", "ntfy"],
    ["gotify", "Gotify"],
    ["webhook", "Webhook"],
    ["smtp", "Email"],
    ["push", text.t("panel.channelPush")],
  ];
  if (spec.server) kinds.push(["server", text.t("panel.channelServer")]);
  // The team's browsers and the server's channels point nowhere of their own: a second would repeat the message.
  const once = new Set(spec.all.filter((c) => c.id !== entry?.id && (c.kind === "push" || c.kind === "server")).map((c) => c.kind));
  const free = kinds.filter(([kind]) => !once.has(kind));

  const serverNote = spec.server
    ? `<p class="hint" data-channel-server hidden>${escapeHTML(
        spec.server.configured ? text.t("panel.channelServerSet") : text.t("panel.channelServerUnset"),
      )}</p>`
    : "";

  const pushNote = `<p class="hint" data-channel-push hidden>${escapeHTML(text.t("panel.channelPushNote"))}</p>`;

  return `<form class="channel"${spec.repo === undefined ? " data-server-channel" : ""} data-kind="${escapeAttr(current)}"${
    entry ? ` data-id="${entry.id}"` : ""
  }${entry?.has_token ? " data-has-token" : ""}>
    ${choiceField({ id: "chan-kind", name: "kind", label: text.t("panel.channel"), options: free, selected: current })}
    <div class="channel-fields" hidden>
      ${field({ id: "chan-url", name: "url", label: text.t("panel.address2"), example: "https://ntfy.sh/acme-feedback", value: entry?.url ?? "" }, text)}
      ${field(
        {
          id: "chan-token",
          name: "token",
          label: text.t("panel.token"),
          type: "password",
          secret: true,
          autocomplete: "new-password",
          // A saved token is dots: it is there, and which one it is cannot be seen.
          value: entry?.has_token ? SECRET_MASK : undefined,
          hint: entry?.has_token ? text.t("panel.tokenSaved") : undefined,
        },
        text,
      )}
    </div>
    <div class="channel-mail" hidden>
      ${field({ id: "chan-to", name: "to", label: text.t("panel.mailTo"), type: "email", example: "team@example.com", value: entry?.to ?? "" }, text)}
    </div>
    ${serverNote}
    ${pushNote}
    <p class="form-error" role="alert" hidden></p>
    <p class="hint channel-result" role="status" hidden></p>
    <div class="settings-actions">
      ${entry ? `<button class="button danger" type="button" data-channel-delete>${escapeHTML(text.t("action.delete"))}</button>` : ""}
      <button class="button" type="button" data-channel-test>${escapeHTML(text.t("panel.channelTest"))}</button>
      <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>
  </form>`;
}

/**
 * What an answered report says above the form it still offers: until when. The
 * reporter and the team keep writing for a while after the answer, and a form
 * that was there and is suddenly not, with no word about it, reads as broken.
 */
function commentWindow(item: { comment_until?: number }, text: Text): string {
  if (item.comment_until === undefined) return "";
  return `<p class="hint comment-window">${escapeHTML(text.t("item.commentsUntil", { date: text.dateTime(item.comment_until) }))}</p>`;
}

/** The word list and the refusals, as the anti-abuse endpoint returns them. */
export interface AntiabuseData {
  words: { word: string; count: number }[];
  layers: { org: string; org_name: string; repo: string; repo_name: string; layer: string; count: number }[];
  max_words: number;
  max_length: number;
}

/**
 * The server's word list and what each layer of the anti-abuse checks turned
 * away. One list for the whole server and no language on it: it is the
 * operator's notebook of what turns up in their own queue.
 */
/** How many words a page of the list shows. */
export const WORDS_PER_PAGE = 10;

/**
 * The words as they are looked for: lower case and without accents, the way the
 * server compares them, so what is typed in the search box finds what the list
 * would refuse. Only used to narrow what is shown; the server decides what is
 * refused.
 */
export function foldForSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/** How many a word or a check has turned away: a label and a number, so it reads
 *  the same in every language without a plural to get right, and in the accent
 *  once it has done something. */
function refusedTag(n: number, text: Text): string {
  return `<span class="mono-tag${n > 0 ? " accent" : ""}">${escapeHTML(text.t("antiabuse.refused"))} ${escapeHTML(text.number(n))}</span>`;
}

/**
 * The rows of the list for one page of one search, and the pager under them.
 * Drawn on its own so a search or a page turn replaces this and nothing else on
 * the screen.
 */
export function antiabuseWordRows(
  words: { word: string; count: number }[],
  view: { query: string; page: number },
  text: Text,
): string {
  if (words.length === 0) return `<p class="card-sub">${escapeHTML(text.t("antiabuse.noWords"))}</p>`;
  const wanted = foldForSearch(view.query);
  const found = wanted === "" ? words : words.filter((w) => foldForSearch(w.word).includes(wanted));
  if (found.length === 0) {
    return `<p class="card-sub">${escapeHTML(text.t("antiabuse.noMatches", { query: view.query.trim() }))}</p>`;
  }
  const pages = Math.ceil(found.length / WORDS_PER_PAGE);
  const page = Math.min(Math.max(view.page, 0), pages - 1);
  const shown = found.slice(page * WORDS_PER_PAGE, (page + 1) * WORDS_PER_PAGE);

  const rows = shown
    .map((w) =>
      settingsItem({
        lead: "",
        name: w.word,
        tags: refusedTag(w.count, text),
        attrs: `data-word="${escapeAttr(w.word)}"`,
        actions:
          iconButton("edit", text.t("action.edit"), `data-edit-word="${escapeAttr(w.word)}"`) +
          iconButton("remove", text.t("action.remove"), `class="icon-button danger" data-remove-word="${escapeAttr(w.word)}"`),
      }),
    )
    .join("");

  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="${escapeAttr(text.t("antiabuse.pages"))}">
          <button type="button" class="icon-button pager-prev" data-page="${page - 1}"${page === 0 ? " disabled" : ""}
            title="${escapeAttr(text.t("antiabuse.prev"))}" aria-label="${escapeAttr(text.t("antiabuse.prev"))}">${icons.chevron(16)}</button>
          <span class="pager-range">${escapeHTML(
            text.t("antiabuse.range", {
              from: text.number(page * WORDS_PER_PAGE + 1),
              to: text.number(page * WORDS_PER_PAGE + shown.length),
              total: text.number(found.length),
            }),
          )}</span>
          <button type="button" class="icon-button pager-next" data-page="${page + 1}"${page === pages - 1 ? " disabled" : ""}
            title="${escapeAttr(text.t("antiabuse.next"))}" aria-label="${escapeAttr(text.t("antiabuse.next"))}">${icons.chevron(16)}</button>
        </nav>`
      : "";
  return `<ul class="settings-list words">${rows}</ul>${pager}`;
}

/**
 * The server's word list and what each layer of the anti-abuse checks turned
 * away. One list for the whole server and no language on it: it is the
 * operator's notebook of what turns up in their own queue.
 *
 * The search and the pages only appear once the list is longer than a page: a
 * box that filters four words is a box in the way.
 */
export function antiabuseScreen(data: AntiabuseData, text: Text, page = ""): string {
  const layerName = (layer: string) => {
    const key = `antiabuse.layer.${layer}`;
    const named = text.t(key);
    return named === key ? layer : named;
  };
  const layers = data.layers.length
    ? `<ul class="settings-list layers">${data.layers
        .map((l) =>
          settingsItem({
            lead: "",
            name: l.repo_name,
            sub: `${l.org_name} · ${layerName(l.layer)}`,
            tags: refusedTag(l.count, text),
          }),
        )
        .join("")}</ul>`
    : `<p class="card-sub">${escapeHTML(text.t("antiabuse.layersNone"))}</p>`;

  const search =
    data.words.length > WORDS_PER_PAGE
      ? `<label class="search-box word-search">
          ${icons.search(14)}
          <input type="search" name="q" autocomplete="off"
            placeholder="${escapeAttr(text.t("antiabuse.search"))}" aria-label="${escapeAttr(text.t("antiabuse.search"))}" />
        </label>`
      : "";

  const root = "/panel/antiabuse";
  const back = { href: root, label: text.t("nav.back") };
  const count = `${text.number(data.words.length)} / ${text.number(data.max_words)}`;

  if (page === "words") {
    return pageHtml(
      { title: text.t("antiabuse.wordsTitle"), note: count, iconHtml: icons.filter(30), back },
      settingsCard(
        text.t("antiabuse.wordsTitle"),
        `<form class="word-add">
        ${field({ id: "new-word", name: "word", label: text.t("antiabuse.addLabel"), autocomplete: "off" }, text)}
        <button class="button primary" type="submit">${escapeHTML(text.t("antiabuse.add"))}</button>
      </form>
      <p class="hint word-help">${escapeHTML(text.t("antiabuse.wordsHelp", { max: data.max_words, length: data.max_length }))}</p>
      <p class="form-error" role="alert" hidden></p>
      ${search}
      <div class="word-results">${antiabuseWordRows(data.words, { query: "", page: 0 }, text)}</div>`,
      ),
    );
  }
  if (page === "refusals") {
    return pageHtml(
      { title: text.t("antiabuse.layersTitle"), note: text.t("antiabuse.layersLead"), iconHtml: icons.shield(30), back },
      settingsCard(text.t("antiabuse.layersTitle"), layers),
    );
  }
  const refused = data.layers.reduce((sum, l) => sum + l.count, 0);
  return pageHtml(
    {
      title: text.t("antiabuse.count", { count: text.number(data.words.length) }),
      note: `${text.t("antiabuse.refused")} ${text.number(refused)}`,
      tone: "ok",
      iconHtml: icons.shield(30),
      actHtml: `<a class="button primary with-icon" href="${root}/words">${icons.add()}<span>${escapeHTML(text.t("antiabuse.add"))}</span></a>`,
    },
    boxHtml(
      text.t("shell.antiabuse"),
      rowHtml({ title: text.t("antiabuse.wordsTitle"), note: count, iconHtml: icons.filter(20), href: `${root}/words` }) +
        rowHtml({
          title: text.t("antiabuse.layersTitle"),
          note: `${text.t("antiabuse.refused")} ${text.number(refused)}`,
          iconHtml: icons.shield(20),
          href: `${root}/refusals`,
        }),
    ),
  );
}

/**
 * Everything about being told, in one place and for everybody on the team: the devices of this account
 * that get a notification, and — for the administrator only, who is the one that runs the server — the
 * channel every repository can choose. A person who is not the administrator has no channel to set, so
 * the second card is not drawn for them rather than drawn empty.
 */
/** One delivery the server gave up on: what it was, about which report, and what the other side answered. */
export interface FailedJob {
  id: number;
  kind: string;
  title: string;
  public_id: string;
  error: string;
}

/** The deliveries that failed, each to be tried again or forgotten. Nothing when there are none. */
function failedJobs(jobs: FailedJob[], text: Text): string {
  if (!jobs.length) return "";
  const known = ["create_issue", "tell_reporter", "announce", "tell_assignee"];
  return boxHtml(
    text.t("jobs.title"),
    jobs
      .map((job) => {
        const what = known.includes(job.kind) ? text.t(`jobs.${job.kind}`) : job.kind;
        const about = job.title ? `<a href="/i/${escapeAttr(job.public_id)}">${escapeHTML(job.title)}</a>` : "";
        return `<div class="set-row set-row--ctl">
          <span class="set-row__text"><b>${escapeHTML(what)}</b>${about}<span class="is-warn" dir="auto">${escapeHTML(job.error)}</span></span>
          <span class="set-row__ctl">
            <button type="button" class="button" data-job-retry="${job.id}">${escapeHTML(text.t("update.retry"))}</button>
            <button type="button" class="button danger" data-job-discard="${job.id}">${escapeHTML(text.t("action.delete"))}</button>
          </span>
        </div>`;
      })
      .join(""),
  );
}

/** One channel of a list, as the server describes it to whoever may change it. */
export interface ChannelEntry {
  id: number;
  kind: string;
  url?: string;
  to?: string;
  has_token?: boolean;
  /** When a message last went to it, and why that one did not arrive. */
  last_at?: number;
  error?: string;
}

/** The server's channels, and whether the administrators hear of new versions through them. */
export interface ServerChannels {
  channels: ChannelEntry[];
  updates: boolean;
}

/** How many channels a list holds. */
export const CHANNEL_LIMIT = 10;

function channelName(kind: string, text: Text): string {
  const names: Record<string, string> = { ntfy: "ntfy", gotify: "Gotify", webhook: "Webhook", smtp: "Email" };
  if (kind in names) return names[kind]!;
  return text.t(kind === "server" ? "panel.channelServer" : "panel.channelPush");
}

const channelNameList = (all: ChannelEntry[], text: Text): string => all.map((c) => channelName(c.kind, text)).join(", ");

/** A list of channels: a row each, with where it points and how its last message went, and the way to add one. */
function channelList(all: ChannelEntry[], root: string, title: string, text: Text, moreHtml = ""): string {
  const rows = all
    .map((c) => {
      const when = c.last_at ? text.dateTime(c.last_at) : "";
      const last = c.error
        ? [when, text.t(c.error)].filter(Boolean).join(" · ")
        : c.last_at
          ? text.t("channels.sentAt", { date: when })
          : c.kind === "server"
            ? ""
            : text.t("channels.neverSent");
      return rowHtml({
        title: channelName(c.kind, text),
        note: [c.url || c.to || "", last].filter(Boolean).join(" · "),
        noteTone: c.error ? "warn" : c.last_at ? "ok" : undefined,
        iconHtml: icons.bell(20),
        href: `${root}/${c.id}`,
        attrs: "data-channel-row",
      });
    })
    .join("");
  const add =
    all.length < CHANNEL_LIMIT
      ? rowHtml({ title: text.t("channels.add"), iconHtml: icons.add(20), href: `${root}/new`, attrs: "data-channel-add" })
      : "";
  return boxHtml(title, rows + add + moreHtml);
}

export function notificationsScreen(
  server: ServerChannels | null,
  push: PushView | null,
  text: Text,
  page = "",
  failed: FailedJob[] = [],
): string {
  const root = "/panel/notifications";
  const listRoot = `${root}/channel`;
  const state = !server ? "" : server.channels.length === 0 ? text.t("notifications.off") : channelNameList(server.channels, text);
  const tone = server?.channels.some((c) => c.error) ? "warn" : server?.channels.length ? "ok" : "idle";

  if (page && server) {
    const head = { title: text.t("panel.channelServer"), note: state, tone, iconHtml: icons.bell(30) } as const;
    if (page === "channel") {
      // A notice about a new version needs a channel to go through.
      const updates = server.channels.length
        ? controlRowHtml({
            title: text.t("notifications.updates"),
            note: text.t("notifications.updatesHelp"),
            iconHtml: icons.download(20),
            ctlHtml: `<label class="toggle" data-channel-updates><input type="checkbox" role="switch" name="updates"${server.updates ? " checked" : ""} aria-label="${escapeAttr(text.t("notifications.updates"))}" /><span class="toggle-track" aria-hidden="true"></span></label>`,
          })
        : "";
      return pageHtml(
        { ...head, back: { href: root, label: text.t("nav.back") } },
        `<p class="card-sub">${escapeHTML(text.t("notifications.lead"))}</p>${channelList(server.channels, listRoot, text.t("panel.channel"), text, updates)}`,
      );
    }
    const form = channelForm(text, { entry: server.channels.find((c) => String(c.id) === page), all: server.channels });
    return pageHtml({ ...head, back: { href: listRoot, label: text.t("nav.back") } }, settingsCard(text.t("panel.channel"), form));
  }
  const channels = server?.channels ?? [];
  const head = server
    ? {
        title: text.t("channels.count", { count: text.number(channels.length) }),
        note: channels.length ? state : text.t("channels.none"),
        tone: (channels.length === 0 || channels.some((c) => c.error) ? "warn" : "ok") as Tone,
        iconHtml: icons.bell(30),
        actHtml:
          channels.length < CHANNEL_LIMIT
            ? `<a class="button primary with-icon" href="${listRoot}/new">${icons.add()}<span>${escapeHTML(text.t("channels.add"))}</span></a>`
            : undefined,
      }
    : { title: text.t("shell.notifications"), iconHtml: icons.bell(30) };
  return pageHtml(
    head,
    `${push ? pushCard(push, text) : ""}${
      server
        ? boxHtml(
            text.t("panel.channelServer"),
            channels.length
              ? rowHtml({ title: text.t("panel.channel"), note: state, noteTone: tone === "idle" ? undefined : tone, iconHtml: icons.bell(20), href: listRoot })
              : rowHtml({ title: text.t("channels.first"), note: text.t("channels.kinds"), iconHtml: icons.bell(20), href: `${listRoot}/new` }),
          )
        : ""
    }${failedJobs(failed, text)}`,
  );
}

/** Everything about this installation that an operator chose rather than typed. */
export function personalizationScreen(
  instance: { name: string; logo: string; accent: string },
  text: Text,
  page = "",
): string {
  const root = "/panel/personalization";
  const name = instance.name || text.t("app.name");
  if (page === "name") {
    // The mark and the name side by side: they are what the header shows together.
    return pageHtml(
      { title: text.t("setup.instanceName"), note: name, iconHtml: icons.brush(30), back: { href: root, label: text.t("nav.back") } },
      `<form class="instance-settings">
        ${settingsCard(
          text.t("setup.instanceName"),
          `<div class="field">
            <label for="instance-name">${escapeHTML(text.t("setup.instanceName"))}</label>
            <div class="logo-row">
              ${imagePicker({ what: "logo", current: instance.logo, label: text.t("personalization.logo") }, text)}
              <input type="text" id="instance-name" name="name" maxlength="60" value="${escapeAttr(instance.name)}" placeholder="Acme" />
            </div>
            <p class="hint">${escapeHTML(text.t("setup.instanceNameHelp"))} ${escapeHTML(text.t("personalization.logoHelp"))}</p>
          </div>
          <p class="form-error" role="alert" hidden></p>
          <div class="settings-actions">
            <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>`,
        )}
      </form>`,
    );
  }
  return pageHtml(
    {
      title: name,
      note: text.t("personalization.lead"),
      iconHtml: icons.brush(30),
      actHtml: `<button type="button" class="button ghost" data-pick-logo>${escapeHTML(text.t("personalization.changeLogo"))}</button>
        <input type="file" accept="image/*" id="logo-file" hidden />`,
    },
    boxHtml(
      text.t("shell.personalization"),
      rowHtml({ title: text.t("setup.instanceName"), note: name, iconHtml: icons.edit(20), href: `${root}/name` }) +
        controlRowHtml({
          title: text.t("personalization.accent"),
          note: text.t("personalization.accentHelp"),
          iconHtml: icons.palette(20),
          ctlHtml: `<div data-accent-row>${accentChoice(instance.accent, text)}</div>`,
        }),
    ) + `<p class="form-error" role="alert" hidden></p>`,
  );
}

/**
 * The accent picker: seven swatches and an eighth for any colour, the
 * chosen one ringed in white with a tick.
 *
 * The house orange is one of the seven and choosing it stores nothing — the
 * default — so an installation that picked it follows the default rather than
 * freezing today's value. The colour of a swatch is its class, not a style:
 * this page's policy drops style attributes. The eighth takes whatever was
 * chosen through a rule, set from main.ts.
 */
export const ACCENTS: [string, string][] = [
  ["blue", "#228be6"],
  ["indigo", "#4c6ef5"],
  ["cyan", "#15aabf"],
  ["teal", "#12b886"],
  ["orange", "#e8520e"],
  ["red", "#fa5252"],
  ["grape", "#be4bdb"],
];

const TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.42L9 19 21 7l-1.42-1.42z"/></svg>`;

/** A palette, filled with its wells cut out. */
const PALETTE = `<svg class="acc-palette" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5 9c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm3-3c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm5 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm3 3c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/></svg>`;

function accentChoice(current: string, text: Text): string {
  const value = (current || "").toLowerCase();
  const preset = ACCENTS.find(([, hex]) => hex === (value || "#e8520e"));
  const custom = !preset;
  return `<div class="field">
    <div class="field-head"><label>${escapeHTML(text.t("personalization.accent"))}</label>${infoTip(text.t("personalization.accentHelp"))}</div>
    <input type="hidden" name="accent" id="accent" value="${escapeAttr(value)}" />
    <div class="color-grid" role="radiogroup" aria-label="${escapeAttr(text.t("personalization.accent"))}">
      ${ACCENTS.map(([name, hex]) => {
        const on = preset?.[0] === name;
        return `<button type="button" class="accent-swatch acc-${name}${on ? " on" : ""}" role="radio"
          aria-checked="${on}" aria-label="${escapeAttr(hex)}"
          data-accent="${name === "orange" ? "" : escapeAttr(hex)}">${TICK}</button>`;
      }).join("")}
      <label class="accent-swatch acc-custom${custom ? " on" : ""}" aria-label="${escapeAttr(text.t("personalization.accent"))}">
        ${PALETTE}
        <input type="color" data-accent-custom value="${escapeAttr(custom && value ? value : "#e8520e")}" />
      </label>
    </div>
  </div>`;
}

/** One organisation in the panel's list, as the server says it. */
export interface OrganizationRow {
  slug: string;
  name: string;
  forge: string;
  icon?: string;
  /** Hidden from everybody who is not on the team. */
  private?: boolean;
  /** The ones this reader works on, each with its work. */
  projects: ProjectRow[];
  /** What is waiting in those. */
  pending: number;
  /** What the reader is there: owner, collaborator or administrator. */
  role: string;
  /** Whether its forge has a token, for whoever connects it. */
  connected?: boolean;
  can_manage: boolean;
}

/** How many projects an organisation shows in the list before its own page has the rest. */
const PROJECTS_SHOWN = 6;

/**
 * The organisations the reader may open, each a sheet with what they are
 * there, whether its forge is connected, and its projects with the work in
 * them — so where the work is shows, and is one press away, before opening
 * anything. A project with something waiting comes first.
 */
export function organizationsScreen(
  orgs: OrganizationRow[],
  may: { canAdd: boolean; canDelete: boolean },
  text: Text,
): string {
  const forgeName = (forge: string) => forgeOptions(text).find(([value]) => value === forge)?.[1] ?? forge;
  const roleName = (role: string) => (role === "administrator" ? text.t("people.administrator") : text.t(`role.${role}`));
  const total = (of: (o: OrganizationRow) => number) => orgs.reduce((sum, o) => sum + of(o), 0);
  const sum = (key: string, n: number, dot = "") => `<span>${dot}${escapeHTML(text.t(key))}: <b>${escapeHTML(text.number(n))}</b></span>`;

  const sheet = (o: OrganizationRow) => {
    const tags = [
      o.forge && o.forge !== "none" ? `<span class="mono-tag" data-forge="${escapeAttr(o.forge)}">${escapeHTML(forgeName(o.forge))}</span>` : "",
      o.private ? privateMark(text) : "",
      o.connected === false
        ? `<span class="state-mark hold" role="img" data-connected="false"
             title="${escapeAttr(text.t("org.notConnected"))}" aria-label="${escapeAttr(text.t("org.notConnected"))}">${icons.warning(15)}</span>`
        : "",
      o.role ? `<span class="mono-tag${o.role === "owner" ? " accent" : ""}" data-role="${escapeAttr(o.role)}">${escapeHTML(roleName(o.role))}</span>` : "",
    ].join("");
    const first = [...o.projects].sort((a, b) => b.pending - a.pending).slice(0, PROJECTS_SHOWN);
    return `<li class="org-sheet" data-org="${escapeAttr(o.slug)}">
      <div class="org-sheet-head">
        ${markOf(o.name, o.icon, "card-mark org-sheet-mark")}
        <a class="org-sheet-name" href="/panel/${escapeAttr(o.slug)}"><b>${escapeHTML(o.name)}</b><small>/${escapeHTML(o.slug)}</small></a>
        <span class="org-sheet-tags">${tags}</span>
        <span class="project-acts">${publicLink(`/${o.slug}`, text)}${
          o.can_manage && may.canDelete
            ? iconButton("remove", text.t("action.delete"), `class="icon-button danger" data-delete-org="${escapeAttr(o.slug)}" data-name="${escapeAttr(o.name)}"`)
            : ""
        }</span>
      </div>
      ${
        o.projects.length === 0
          ? `<p class="ov-empty">${escapeHTML(text.t("organizations.noRepositories"))}</p>`
          : `<ul class="projects">${projectRows(o.slug, first, text)}</ul>`
      }
      ${
        o.projects.length > first.length
          ? `<div class="ov-box-foot"><a class="ov-more" href="/panel/${escapeAttr(o.slug)}">${escapeHTML(
              text.t("org.repoCount", { count: text.number(o.projects.length) }),
            )}${icons.chevron(12)}</a></div>`
          : ""
      }
    </li>`;
  };

  const pending = total((o) => o.pending);
  return `<header class="ov-head">
      <h1 class="ov-title">${icons.organization(18)}<span>${escapeHTML(text.t("shell.organizations"))}</span></h1>
      <div class="ov-sum">
        ${sum("panel.queue", pending, `<i class="ov-dot${pending > 0 ? " warn" : " ok"}"></i>`)}
        ${sum("shell.organizations", orgs.length)}
        ${sum("portal.boards", total((o) => o.projects.length))}
      </div>
      <span class="ov-spacer"></span>
      ${may.canAdd ? actionButton("add", text.t("panel.newOrganization"), 'data-add-org data-open-modal="org-modal"', "primary") : ""}
    </header>
    <div class="ov-body">
      ${
        orgs.length === 0
          ? `<p class="ov-lead">${escapeHTML(text.t("organizations.lead"))}</p>${emptyState(text.t("panel.firstStep"), icons.organization(28))}`
          : `<ul class="organizations">${orgs.map(sheet).join("")}</ul>`
      }
    </div>`;
}

/** Everything the panel's page for one organisation shows, as the server says it. */
export interface OrganizationPanel {
  organization: {
    slug: string;
    name: string;
    forge: string;
    icon?: string;
    private?: boolean;
    base_url?: string;
    forge_owner?: string;
    webhook_path?: string;
  };
  /** The ones the reader may triage, each with what is waiting in it. */
  repositories: ProjectRow[];
  /** Whether a token and a webhook secret are stored; never what they are. */
  connection?: { token: boolean; secret: boolean };
  can_manage: boolean;
  /** Ending the organisation: the administrator's. */
  can_delete: boolean;
  /** Deleting one of its repositories: whoever runs it. */
  can_delete_repos?: boolean;
  /** For whoever runs it: whether a new project can start on the server's channel. */
  server_channel?: { configured: boolean };
}

/**
 * One organisation, in sections: its repositories with what is waiting in
 * each, who works in it, its forge, its name, and ending it.
 *
 * It used to be one card of repositories with the forge's forms stacked under
 * it and nothing about the team at all, so an owner had to know that People
 * was where the organisation's own team lived. Each section is a settings
 * card, the one recipe the panel uses for what it configures. A
 * collaborator sees the first two: where they work, and the way into it.
 */
export function organizationScreen(
  data: OrganizationPanel,
  team: { members: TeamMember[]; accounts: { username: string }[] } | null,
  /** The account reading, so it is not offered a way to remove itself. */
  self: string,
  /** Where this instance answers, so the webhook address can be shown whole.
   *  Passed in rather than read from `location`: these templates are pure. */
  origin: string,
  text: Text,
  page = "",
): string {
  const org = data.organization;
  const hasForge = !!org.forge && org.forge !== "none";

  const root = `/panel/${org.slug}`;
  const back = { href: root, label: text.t("nav.back") };
  const figureHtml = markOf(org.name, org.icon, "card-mark ph-mark");

  const waiting = data.repositories.reduce((sum, r) => sum + r.pending, 0);
  const counted = `${text.t("org.repoCount", { count: text.number(data.repositories.length) })} · ${text.t("panel.queue")}: ${text.number(waiting)}`;
  const repositories = settingsCard(
    text.t("portal.boards"),
    data.repositories.length === 0
      ? emptyState(text.t("organizations.noRepositories"), icons.repository(28))
      : `<ul class="projects repositories">${projectRows(
          org.slug,
          data.repositories,
          text,
          (r) =>
            publicLink(`/${org.slug}/${r.slug}`, text) +
            (data.can_delete_repos
              ? iconButton("remove", text.t("action.delete"), `class="icon-button danger" data-delete-repo="${escapeAttr(r.slug)}" data-name="${escapeAttr(r.name)}"`)
              : ""),
        )}</ul>`,
    {
      action: data.can_manage ? actionButton("add", text.t("panel.newRepository"), 'data-add-repo data-open-modal="repo-modal"', "primary") : "",
    },
  );

  const connected = data.connection?.token === true;
  const connection = hasForge ? text.t(connected ? "org.connected" : "org.notConnected") : "";

  if (data.can_manage && page === "team" && team) {
    return pageHtml({ title: text.t("repo.team"), note: org.name, iconHtml: icons.people(30), back }, organizationTeam(data, team, self, text));
  }
  if (data.can_manage && page === "connection" && hasForge) {
    return pageHtml(
      { title: text.t("panel.connection"), note: connection, tone: connected ? "ok" : "warn", iconHtml: icons.disk(30), back },
      organizationForge(data, origin, text),
    );
  }
  if (data.can_manage && page === "settings") {
    const settings = settingsCard(
      text.t("repo.settings"),
      `<form class="org-settings">
      ${iconField(text, org.name, org.icon ?? "", "os-icon")}
      ${field({ id: "os-name", name: "name", label: text.t("panel.name"), hint: text.t("panel.nameHelp"), required: true, value: org.name }, text)}
      ${visibilityField(text, org.private ?? false)}
      <p class="form-error" role="alert" hidden></p>
      <div class="settings-actions">
        <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>
    </form>`,
    );
    const danger = data.can_delete
      ? settingsCard(
          text.t("repo.danger"),
          `<div class="settings-row">
          <div class="settings-info">
            <h4>${escapeHTML(text.t("org.delete"))}</h4>
            <p class="settings-danger">${escapeHTML(text.t("org.deleteHelp"))}</p>
          </div>
          ${actionButton("remove", text.t("action.delete"), `data-delete-org="${escapeAttr(org.slug)}" data-name="${escapeAttr(org.name)}"`, "danger")}
        </div>`,
        )
      : "";
    return pageHtml({ title: text.t("repo.settings"), note: org.name, iconHtml: icons.edit(30), back }, settings + danger);
  }

  const rows = data.can_manage
    ? boxHtml(
        org.name,
        (team
          ? rowHtml({ title: text.t("repo.team"), note: text.number(team.members.length), iconHtml: icons.people(20), href: `${root}/team` })
          : "") +
          (hasForge
            ? rowHtml({
                title: text.t("panel.connection"),
                note: connection,
                noteTone: connected ? "ok" : "warn",
                iconHtml: icons.disk(20),
                href: `${root}/connection`,
              })
            : "") +
          rowHtml({ title: text.t("repo.settings"), note: `/${org.slug}`, iconHtml: icons.edit(20), href: `${root}/settings` }),
      )
    : "";

  return pageHtml(
    {
      title: org.name,
      note: counted,
      tone: waiting > 0 ? "warn" : "idle",
      figureHtml,
      back: { href: "/panel/organizations", label: text.t("shell.organizations") },
      actHtml: `<a class="button ghost" href="/${escapeAttr(org.slug)}">${escapeHTML(text.t("shell.publicBoard"))}</a>`,
    },
    repositories + rows,
  );
}

/**
 * Who works in an organisation, all of it managed here: each member with a
 * pencil to change what they are and a bin to take them off the team, and a
 * form to add somebody as an owner of the organisation or a collaborator on one
 * of its repositories.
 *
 * Collaborators used to be only listed here and changed on each repository's
 * page, and the form here only knew one role — so adding a collaborator meant
 * knowing that the organisation's own team page could not do it.
 */
function organizationTeam(
  data: OrganizationPanel,
  team: { members: TeamMember[]; accounts: { username: string }[] },
  self: string,
  text: Text,
): string {
  const isOwner = (m: TeamMember) => m.roles.some((r) => r.role === "owner" && r.repository === "");
  const owners = team.members.filter(isOwner);
  const collaborators = team.members.filter((m) => !isOwner(m));
  const reposOf = (m: TeamMember) => m.roles.filter((r) => r.role === "collaborator" && r.repository !== "");

  const row = (m: TeamMember) => {
    const owner = isOwner(m);
    return settingsItem({
      attrs: `data-member="${escapeAttr(m.username)}"`,
      lead: avatar(m.avatar),
      name: m.username,
      // Where a collaborator works is what says what they are here.
      sub: owner ? "" : reposOf(m).map((r) => r.where).join(", "),
      nameMarks: owner
        ? `<span class="mono-tag accent" data-role="owner">${escapeHTML(text.t("role.owner"))}</span>`
        : `<span class="mono-tag" data-role="collaborator">${escapeHTML(text.t("role.collaborator"))}</span>`,
      // Not yourself: changing or taking away your own role from this page
      // would leave you on a page you may no longer open.
      actions:
        m.username === self
          ? ""
          : `${iconButton("edit", text.t("people.edit"), `data-edit-member="${escapeAttr(m.username)}" data-owner="${owner}" data-repos="${escapeAttr(reposOf(m).map((r) => r.repository).join(" "))}"`)}
            ${iconButton("remove", text.t("people.revoke"), `class="icon-button danger" data-remove-member="${escapeAttr(m.username)}" data-owner="${owner}" data-repos="${escapeAttr(reposOf(m).map((r) => r.repository).join(" "))}"`)}`,
    });
  };

  const taken = new Set(team.members.map((m) => m.username));
  const candidates = team.accounts.filter((a) => !taken.has(a.username));
  // The list is the card; adding somebody is a button on its head and a dialog,
  // the way a project is added — not a form left open under the list.
  const add =
    candidates.length === 0
      ? ""
      : modal(
          {
            id: "member-add-modal",
            title: text.t("org.addMember"),
            body: `<div class="member-add-fields">
              ${choiceField({
                id: "member-who",
                name: "username",
                label: text.t("auth.username"),
                options: candidates.map((a) => [a.username, a.username] as [string, string]),
              })}
              ${choiceField({
                id: "member-role",
                name: "role",
                label: text.t("people.role"),
                options: teamRoleOptions(data, text),
              })}
            </div>`,
            submit: text.t("org.addMember"),
            formClass: "member-add",
          },
          text,
        );

  return settingsCard(
    text.t("repo.team"),
    `<ul class="settings-list team">
      ${owners.map(row).join("")}
      ${collaborators.map(row).join("")}
    </ul>
    ${add}`,
    {
      lead: text.t("org.teamLead", { organization: data.organization.name }),
      action: add ? actionButton("add", text.t("org.addMember"), 'data-open-modal="member-add-modal"', "primary") : "",
    },
  );
}

/**
 * The roles a member can have in one organisation, as the values the add form
 * sends: "owner" for the organisation, "repo:<slug>" for a collaborator on one
 * repository. One select rather than a role and a repository shown and hidden
 * by script: each option says the whole thing.
 */
function teamRoleOptions(data: OrganizationPanel, text: Text): [string, string][] {
  return [
    ["owner", text.t("org.ownerOf", { organization: data.organization.name })],
    ...data.repositories.map(
      (r) => [`repo:${r.slug}`, text.t("org.collaboratorOn", { repository: r.name })] as [string, string],
    ),
  ];
}

/**
 * What one member is in the organisation, as boxes to tick: owner of the
 * organisation, and collaborator on each repository. Filled in by the page
 * when the pencil opens it; an empty set is taking them off the team.
 */
export function teamRolesFields(data: OrganizationPanel, text: Text): string {
  const box = (value: string, label: string) =>
    `<label class="check">
      <input type="checkbox" name="roles" value="${escapeAttr(value)}" />
      <span>${escapeHTML(label)}</span>
    </label>`;
  return `<div class="field">
    <label>${escapeHTML(text.t("people.roles"))}</label>
    <div class="checks">
      ${teamRoleOptions(data, text).map(([value, label]) => box(value, label)).join("")}
    </div>
  </div>`;
}

/**
 * The forge, in one card: where it is and whether it is connected, the token
 * and the secret, and the address the forge delivers to.
 */
function organizationForge(data: OrganizationPanel, origin: string, text: Text): string {
  const org = data.organization;
  const connected = data.connection?.token === true;
  // The forge by the name it goes by, from the same list the wizard offers.
  const forgeName = forgeOptions(text).find(([value]) => value === org.forge)?.[1] ?? org.forge;
  const where = [forgeName, org.base_url, org.forge_owner].filter(Boolean).join(" · ");
  return settingsCard(
    text.t("panel.connection"),
    `<div class="settings-row">
      <div class="settings-info">
        <h4>${escapeHTML(where)}${infoTip(text.t(connected ? "org.connectedHelp" : "org.notConnectedHelp"))}</h4>
      </div>
      <span class="mono-tag${connected ? " accent" : ""}" data-connected="${connected}">${escapeHTML(text.t(connected ? "org.connected" : "org.notConnected"))}</span>
    </div>
    <form class="credentials" ${data.connection?.token ? "data-has-token " : ""}${data.connection?.secret ? "data-has-secret" : ""}>
      ${field({ id: "cred-token", name: "token", label: text.t("panel.token"), type: "password", secret: true, autocomplete: "new-password", value: data.connection?.token ? SECRET_MASK : undefined, hint: text.t("panel.tokenHelp") }, text)}
      ${field({ id: "cred-secret", name: "webhook_secret", label: text.t("panel.webhookSecret"), type: "password", secret: true, autocomplete: "new-password", value: data.connection?.secret ? SECRET_MASK : undefined, hint: text.t("panel.secretHelp") }, text)}
      <p class="form-error" role="alert" hidden></p>
      <div class="settings-actions">
        <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>
    </form>
    ${
      org.webhook_path
        ? `<div class="settings-row">
            <div class="settings-info">
              <h4>${escapeHTML(text.t("panel.webhookPath"))}${infoTip(text.t("panel.webhookPathHelp"))}</h4>
              <code class="fact-value" data-webhook>${escapeHTML(origin + org.webhook_path)}</code>
            </div>
            ${actionButton("copy", text.t("action.copy"), "data-copy-webhook")}
          </div>`
        : ""
    }`,
  );
}

/** Everything the panel's page for one repository shows, as the server says it. */
export interface RepositoryPanel {
  slug: string;
  name: string;
  forge_repo: string;
  accepts_bugs: boolean;
  accepts_ideas: boolean;
  /** Whether reporters and the team may attach pictures. */
  accepts_images?: boolean;
  /** Which of the problem form's two questions this project asks. */
  asks_version?: boolean;
  asks_steps?: boolean;
  /** The project's own questions, in the order they are asked. */
  fields?: Question[];
  /** Hidden from everybody who is not on the team. */
  private?: boolean;
  /** Whether visitors vote on its ideas and read its roadmap. */
  votes?: boolean;
  roadmap_public?: boolean;
  /** A data URL, or absent for the initials of the name. */
  icon?: string;
  /** The channels that tell the team. Only a manager is told where they point, and nobody a token. */
  channels: ChannelEntry[];
  /** Whether the server has channels of its own, when somebody who may choose them asks. */
  server_channel?: { configured: boolean };
  pending: number;
  organization: { slug: string; name: string; forge: string };
  can_manage: boolean;
  can_delete: boolean;
}

/** Who works in an organisation, as the team endpoint returns it. */
export interface TeamMember {
  username: string;
  avatar?: string;
  admin: boolean;
  roles: { role: string; repository: string; where: string }[];
}

/**
 * One repository, in one place: what it takes, who is told, who works on it,
 * and what is waiting there.
 *
 * These used to be four places — a queue screen of its own, a pencil wired to
 * nothing, a channel picker on the organisation's page and People — and a
 * team member had to know all four to run one board. Each card is a settings
 * card, the one recipe the panel uses for everything it configures.
 */
export function repositoryScreen(
  repo: RepositoryPanel,
  /** The team of the organisation, or null when the reader may not see it. */
  team: { members: TeamMember[]; accounts: { username: string }[] } | null,
  text: Text,
  page = "",
): string {
  const org = repo.organization;
  const board = `${org.slug}/${repo.slug}`;
  const hasForge = !!org.forge && org.forge !== "none";

  // This board's reports, and what waits among them: both are the reports
  // screen filtered to it. A second list of the same reports here would be a
  // second place for the same work.
  const review = `/review?${new URLSearchParams({ mode: "all", moderation: "pending", board }).toString()}`;
  const reports = `/review?${new URLSearchParams({ mode: "all", board }).toString()}`;
  const root = `/panel/${org.slug}/repos/${repo.slug}`;
  const back = { href: root, label: text.t("nav.back") };
  const manage = repo.can_manage;

  if (manage && page === "settings") {
    const settings = settingsCard(
      text.t("repo.settings"),
      `<form class="repo-settings">
      ${projectForm(text, {
        options: fromProject(repo),
        mode: "settings",
        forge: hasForge ? org.forge : "none",
        name: repo.name,
        icon: repo.icon ?? "",
        forgeRepo: repo.forge_repo,
      })}
      <p class="form-error" role="alert" hidden></p>
      <div class="settings-actions">
        <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>
    </form>`,
    );
    const danger = repo.can_delete
      ? settingsCard(
          text.t("repo.danger"),
          `<div class="settings-row">
          <div class="settings-info">
            <h4>${escapeHTML(text.t("repo.delete"))}</h4>
            <p class="settings-danger">${escapeHTML(text.t("repo.deleteHelp"))}</p>
          </div>
          ${actionButton("remove", text.t("action.delete"), `data-delete-repo="${escapeAttr(repo.slug)}" data-name="${escapeAttr(repo.name)}"`, "danger")}
        </div>`,
        )
      : "";
    return pageHtml({ title: text.t("repo.settings"), note: repo.name, iconHtml: icons.edit(30), back }, settings + danger);
  }
  if (manage && page === "questions") {
    return pageHtml({ title: text.t("repo.questions"), note: repo.name, iconHtml: icons.comment(30), back }, questionsCard(repo.fields ?? [], text));
  }
  if (manage && page === "team" && team) {
    return pageHtml({ title: text.t("repo.team"), note: repo.name, iconHtml: icons.people(30), back }, repositoryTeam(repo, team, text));
  }
  if (manage && page === "channel") {
    const list = channelList(repo.channels, `${root}/channel`, text.t("panel.channel"), text);
    return pageHtml(
      { title: text.t("panel.channel"), note: repo.name, iconHtml: icons.bell(30), back },
      `<p class="card-sub">${escapeHTML(text.t("panel.channelHelp"))}</p>${list}`,
    );
  }
  if (manage && page.startsWith("channel/")) {
    const id = page.slice("channel/".length);
    const form = channelForm(text, {
      entry: repo.channels.find((c) => String(c.id) === id),
      all: repo.channels,
      repo: repo.slug,
      server: repo.server_channel ?? { configured: false },
    });
    return pageHtml(
      { title: text.t("panel.channel"), note: repo.name, iconHtml: icons.bell(30), back: { href: `${root}/channel`, label: text.t("nav.back") } },
      settingsCard(text.t("panel.channel"), form),
    );
  }

  const work = boxHtml(
    text.t("review.title"),
    rowHtml({ title: text.t("review.title"), note: text.t("repo.reportsHelp"), iconHtml: icons.queue(20), href: reports, attrs: "data-repo-reports" }) +
      rowHtml({
        title: text.t("repo.pending", { count: text.number(repo.pending) }),
        note: text.t("repo.pendingHelp"),
        iconHtml: icons.clock(20),
        href: review,
        attrs: "data-repo-review",
      }) +
      rowHtml({
        title: text.t("panel.export", { repository: repo.name }),
        note: text.t("repo.exportHelp"),
        iconHtml: icons.download(20),
        href: `/api/orgs/${org.slug}/repos/${repo.slug}/export`,
        attrs: "download data-export",
      }),
  );
  const rows = manage
    ? boxHtml(
        text.t("repo.settings"),
        rowHtml({ title: text.t("repo.settings"), note: `/${board}`, iconHtml: icons.edit(20), href: `${root}/settings` }) +
          rowHtml({ title: text.t("repo.questions"), note: text.number((repo.fields ?? []).length), iconHtml: icons.comment(20), href: `${root}/questions` }) +
          (team ? rowHtml({ title: text.t("repo.team"), note: org.name, iconHtml: icons.people(20), href: `${root}/team` }) : "") +
          rowHtml({ title: text.t("panel.channel"), note: channelNameList(repo.channels, text) || text.t("panel.channelNone"), iconHtml: icons.bell(20), href: `${root}/channel` }),
      )
    : "";

  return pageHtml(
    {
      title: repo.name,
      note: repo.pending > 0 ? `/${board} · ${text.t("shell.waitingCount", { count: text.number(repo.pending) })}` : `/${board}`,
      tone: repo.pending > 0 ? "warn" : "idle",
      figureHtml: markOf(repo.name, repo.icon, "card-mark ph-mark"),
      back: { href: `/panel/${org.slug}`, label: org.name },
      actHtml: `<a class="button ghost" href="/${escapeAttr(board)}">${escapeHTML(text.t("shell.publicBoard"))}</a>`,
    },
    `<p class="ph-tags">${acceptsMarks(repo, text)}</p>${work}${rows}`,
  );
}

/** How many questions of its own a project may ask; the server holds the same. */
export const MAX_QUESTIONS = 10;

/**
 * A project's own questions on its report form: one row each, in the order the
 * form asks them, with what kind of answer it takes, which reports it is put to
 * and whether it must be answered, and the buttons to move, edit and remove it.
 * The dialog that adds and edits one is drawn once beside it.
 */
export function questionsCard(fields: Question[], text: Text): string {
  const tag = (words: string) => `<span class="mono-tag">${escapeHTML(words)}</span>`;
  const turn = (q: Question, direction: "up" | "down", disabled: boolean) => {
    const label = text.t(direction === "up" ? "landing.moveUp" : "landing.moveDown");
    return `<button type="button" class="icon-button" data-turn="${direction}" data-move-question="${escapeAttr(q.key)}"
      data-direction="${direction}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}"${disabled ? " disabled" : ""}>${icons.chevron()}</button>`;
  };
  const rows = fields.length
    ? `<ul class="settings-list questions">${fields
        .map((q, i) =>
          settingsItem({
            lead: "",
            name: q.label,
            tags:
              tag(text.t(`question.type.${q.type}`)) +
              tag(text.t(`question.for.${q.for}`)) +
              (q.required ? tag(text.t("question.required")) : ""),
            attrs: `data-question="${escapeAttr(q.key)}"`,
            actions:
              turn(q, "up", i === 0) +
              turn(q, "down", i === fields.length - 1) +
              iconButton("edit", text.t("action.edit"), `data-edit-question="${escapeAttr(q.key)}"`) +
              iconButton("remove", text.t("action.remove"), `class="icon-button danger" data-remove-question="${escapeAttr(q.key)}" data-label="${escapeAttr(q.label)}"`),
          }),
        )
        .join("")}</ul>`
    : `<p class="card-sub">${escapeHTML(text.t("repo.noQuestions"))}</p>`;
  const full = fields.length >= MAX_QUESTIONS;
  return (
    settingsCard(
      text.t("repo.questions"),
      rows + (full ? `<p class="card-sub">${escapeHTML(text.t("error.question_limit"))}</p>` : ""),
      {
        lead: text.t("repo.questionsLead"),
        action: full ? undefined : actionButton("add", text.t("repo.addQuestion"), "data-add-question", "primary"),
      },
    ) + questionModal(text)
  );
}

/** The dialog that adds a question and edits one; main.ts fills it in for an edit. */
function questionModal(text: Text): string {
  const types: [string, string][] = (["short", "long", "choice", "date"] as const).map((t) => [t, text.t(`question.type.${t}`)]);
  const fors: [string, string][] = (["both", "bug", "idea"] as const).map((f) => [f, text.t(`question.for.${f}`)]);
  return modal(
    {
      id: "question-modal",
      title: text.t("repo.addQuestion"),
      formClass: "question-form",
      submit: text.t("action.save"),
      body: `<input type="hidden" name="key" value="" />
        ${field({ id: "q-label", name: "label", label: text.t("question.label"), hint: text.t("question.labelHelp"), required: true }, undefined)}
        ${choiceField({ id: "q-type", name: "type", label: text.t("question.type"), options: types, selected: "short" })}
        <p class="hint" data-type-fixed hidden>${escapeHTML(text.t("question.typeFixed"))}</p>
        <div data-options hidden>
          ${areaField({ id: "q-options", name: "options", label: text.t("question.options"), hint: text.t("question.optionsHelp"), rows: 4 })}
        </div>
        ${choiceField({ id: "q-for", name: "for", label: text.t("question.for"), options: fors, selected: "both" })}
        <div class="toggle-rows">${toggleRow("required", text.t("question.required"), text.t("question.requiredHelp"), false)}</div>`,
    },
    text,
  );
}

/**
 * Who works on one repository: the organisation's owners, who work on all of
 * it and are changed on the organisation's page, and its collaborators, who
 * are added and taken off here.
 */
function repositoryTeam(
  repo: RepositoryPanel,
  team: { members: TeamMember[]; accounts: { username: string }[] },
  text: Text,
): string {
  const owners = team.members.filter((m) => m.roles.some((r) => r.role === "owner" && r.repository === ""));
  const collaborators = team.members.filter(
    (m) =>
      m.roles.some((r) => r.role === "collaborator" && r.repository === repo.slug) &&
      !owners.includes(m),
  );
  const row = (m: TeamMember, role: string, removable: boolean) =>
    settingsItem({
      attrs: `data-member="${escapeAttr(m.username)}"`,
      lead: avatar(m.avatar),
      name: m.username,
      nameMarks: `<span class="mono-tag${role === "owner" ? " accent" : ""}" data-role="${role}">${escapeHTML(text.t(`role.${role}`))}</span>`,
      actions: removable
        ? iconButton("remove", text.t("people.revoke"), `class="icon-button danger" data-revoke="${escapeAttr(m.username)}" data-name="${escapeAttr(m.username)}"`)
        : "",
    });

  const taken = new Set([...owners, ...collaborators].map((m) => m.username));
  const candidates = team.accounts.filter((a) => !taken.has(a.username));
  const add =
    candidates.length === 0
      ? ""
      : modal(
          {
            id: "team-add-modal",
            title: text.t("repo.addCollaborator"),
            body: choiceField({
              id: "team-who",
              name: "username",
              label: text.t("auth.username"),
              options: candidates.map((a) => [a.username, a.username] as [string, string]),
            }),
            submit: text.t("people.grant"),
            formClass: "team-add",
          },
          text,
        );

  return settingsCard(
    text.t("repo.team"),
    `<ul class="settings-list team">
      ${owners.map((m) => row(m, "owner", false)).join("")}
      ${collaborators.map((m) => row(m, "collaborator", true)).join("")}
    </ul>
    ${collaborators.length === 0 ? `<p class="card-sub">${escapeHTML(text.t("repo.noCollaborators"))}</p>` : ""}
    ${add}`,
    {
      lead: text.t("repo.teamLead", { organization: repo.organization.name }),
      action: add ? actionButton("add", text.t("repo.addCollaborator"), 'data-open-modal="team-add-modal"', "primary") : "",
    },
  );
}

/**
 * One report, as the team works on it: on its own page and in the reports
 * screen's pane.
 *
 * One sheet. The bar at its head says where the report belongs and holds the
 * decision while there is one to take; under it, what was reported and the
 * conversation, which are what is read, and beside them what is set: its
 * status, who has it, its issue. What is seldom needed is folded there too.
 * There is one place to write.
 */
export function itemTeamView(
  item: ItemDetail,
  /** What the server says this reader may do; can_delete (the report) is the owners' and the administrator's. */
  statuses: { current: string; statuses: string[]; can_delete?: boolean },
  /** The other reports on the same board, the ones this one can be merged into. */
  others: { public_id: string; title: string }[],
  text: Text,
  /** How many pictures a reply may carry; 0 draws no tray. */
  pictures = 0,
): string {
  const board = item.repository;
  const org = board?.organization;
  const crumb =
    board && org
      ? `<p class="crumb"><a href="/panel/${escapeAttr(org.slug)}">${escapeHTML(org.name)}</a>
          <span aria-hidden="true">/</span>
          <a href="/panel/${escapeAttr(org.slug)}/repos/${escapeAttr(board.slug)}">${escapeHTML(board.name)}</a></p>`
      : `<p class="crumb"></p>`;

  const merged = item.merged_into
    ? `<p class="notice">${icons.info()}<a href="/i/${escapeAttr(item.merged_into)}">${escapeHTML(text.t("item.merged"))}</a></p>`
    : "";

  // Publishing ends the row, where the main action of every screen is.
  const decide =
    item.moderation && item.moderation !== "published"
      ? `<div class="decide-actions" role="group" aria-label="${escapeAttr(text.t("item.waiting"))}">
          <button class="button ghost with-icon spam" data-moderate="spam">${icons.warning(16)}<span>${escapeHTML(text.t("panel.spam"))}</span></button>
          <button class="button ghost with-icon" data-moderate="rejected">${icons.close(16)}<span>${escapeHTML(text.t("panel.reject"))}</span></button>
          <button class="button primary with-icon" data-moderate="published" title="${escapeAttr(text.t("item.waitingHelp"))}">${icons.check(16)}<span>${escapeHTML(text.t("panel.approve"))}</span></button>
        </div>`
      : "";

  // Editing and, for whoever runs the organisation, deleting: both at the end
  // of the report's meta line, where the thing they act on begins.
  const pencil = reportTools(
    iconButton("edit", text.t("panel.rewrite"), "data-rewrite"),
    statuses.can_delete
      ? iconButton("remove", text.t("item.delete"), `class="icon-button danger" data-delete-item="${escapeAttr(item.public_id)}"`)
      : "",
  );

  const status = `<div class="prop">
      <div class="prop-head"><span>${escapeHTML(text.t("panel.status"))}</span>${infoTip(text.t("item.statusHelp"))}</div>
      <select id="status-select" aria-label="${escapeAttr(text.t("panel.status"))}">
        ${statuses.statuses
          .map(
            (s) =>
              `<option value="${escapeAttr(s)}"${s === statuses.current ? " selected" : ""}>${escapeHTML(text.t(`status.${s}`))}</option>`,
          )
          .join("")}
      </select>
    </div>`;

  const notes = item.team?.notes ?? [];
  const thread =
    item.comments.length + notes.length === 0
      ? `<p class="card-sub">${escapeHTML(text.t("item.threadEmpty"))}</p>`
      : `<ul class="comments">${[
          ...item.comments.map((c) => {
            const who = c.name || text.t(`comment.${c.author}`);
            const drawn = `<li class="comment comment-${escapeAttr(c.author)}">
              <p class="who">
                ${avatar(c.author === "team" ? c.avatar : undefined, { guest: c.author !== "team" })}
                <span class="who-name">${escapeHTML(who)}</span>
                ${c.author === "team" ? `<span class="who-badge">${escapeHTML(text.t("comment.team"))}</span>` : ""}
                <span class="when">${escapeHTML(text.date(c.created_at))}</span>
                ${
                  // Everybody who works on this board looks after its
                  // conversation: the server checks the same permission as
                  // this view, and one for the pencil and the bin together.
                  c.id !== undefined ? commentTools(text, c.id, "data-edit-comment", "data-delete-comment") : ""
                }
              </p>
              <p class="what">${escapeHTML(c.body)}</p>
              ${c.id !== undefined ? pictureStrip(picturesOn(item, c.id), text, { remove: "team" }, true) : ""}
            </li>`;
            return { at: c.created_at, drawn };
          }),
          // The team's notes, among the messages in the order they were written.
          ...notes.map((n) => ({ at: n.created_at, drawn: noteRow(n, item.team?.pictures?.[String(n.author)], text) })),
        ]
          .sort((a, b) => a.at - b.at)
          .map((m) => m.drawn)
          .join("")}</ul>`;
  const conversation = `<section class="conversation">
      <h2>${escapeHTML(text.t("item.conversation"))}<span class="count-chip">${escapeHTML(text.number(item.comments.length))}</span></h2>
      ${thread}
      ${item.commentable === false ? `<p class="hint comment-closed">${escapeHTML(text.t("item.commentsClosed"))}</p>` : commentWindow(item, text)}
      ${teamWriting(item.commentable !== false, pictures, text)}
    </section>`;

  // The title is the heading even while its words are a form being changed.
  return `<div class="item-team">
    <h1 class="visually-hidden">${escapeHTML(item.title)}</h1>
    <div class="team-bar">${crumb}${decide}</div>
    ${merged}
    <div class="team-body"><div class="team-cols">
      <div class="team-main">
        ${reportArticle(item, text, pencil, { remove: "team" }, true)}
        ${conversation}
      </div>
      <aside class="team-side">
        <div class="prop-pair">${status}${assigneeProp(item, text)}</div>
        ${issueProp(item, text)}
        ${statusTimeline(item, text)}
        ${mergeFold(item, others, text)}
      </aside>
    </div></div>
  </div>`;
}

/**
 * The issue this report is followed in. A linked one is always shown, since it
 * is a fact about the report. The two ways to get one are drawn only where the
 * project has a forge to ask.
 */
function issueProp(item: ItemDetail, text: Text): string {
  const head = (help: string) => `<div class="prop-head"><span>${escapeHTML(text.t("item.issue"))}</span>${infoTip(help)}</div>`;
  if (item.issue) {
    return `<div class="prop prop-issue">${head(text.t("item.issueLinkedHelp"))}
      <a class="tracked" href="${escapeAttr(item.issue.url)}" target="_blank" rel="noopener" data-issue-link>${icons.open(14)}<span>${escapeHTML(text.t("item.trackedAs", { number: text.number(item.issue.number) }))}</span></a>
    </div>`;
  }
  if (!item.team?.can_link_issues) return "";
  return `<div class="prop prop-issue">${head(text.t("item.issueCreateHelp"))}
      <form class="attach">
        <input name="issue" required placeholder="${escapeAttr(text.t("panel.attachPlaceholder"))}"
               aria-label="${escapeAttr(text.t("panel.attachIssue"))}" />
        <button class="button ghost" type="submit">${escapeHTML(text.t("item.issueAttach"))}</button>
      </form>
      <button class="prop-link" type="button" data-create-issue>${escapeHTML(text.t("panel.createIssue"))}</button>
    </div>`;
}

/**
 * Folding a duplicate into another report. Picked by title from this board's
 * reports, filtered as you type: nobody knows another report's identifier.
 */
function mergeFold(item: ItemDetail, others: { public_id: string; title: string }[], text: Text): string {
  if (item.merged_into) return "";
  return `<details class="fold">
      <summary>${icons.chevron(14)}<span>${escapeHTML(text.t("panel.merge"))}</span></summary>
      ${
        others.length === 0
          ? `<p class="hint">${escapeHTML(text.t("item.mergeNone"))}</p>`
          : `<form class="merge">
              <p class="hint">${escapeHTML(text.t("panel.mergeHelp"))}</p>
              <input type="search" data-merge-search aria-label="${escapeAttr(text.t("item.mergePick"))}"
                     placeholder="${escapeAttr(text.t("item.mergeSearch"))}" autocomplete="off" />
              ${choiceField({
                id: "merge-into",
                name: "into",
                label: text.t("item.mergeInto"),
                options: others.map((o) => [o.public_id, o.title] as [string, string]),
              })}
              <button class="button ghost" type="submit">${escapeHTML(text.t("item.mergeAction"))}</button>
            </form>`
      }
    </details>`;
}

/**
 * Who is responsible for the report, chosen among those who work on its
 * project. Where one person works alone there is nobody to choose, and no row.
 */
function assigneeProp(item: ItemDetail, text: Text): string {
  const people = item.team?.people ?? [];
  if (people.length < 2) return "";
  const has = item.team?.assignee ?? 0;
  return `<div class="prop">
      <div class="prop-head"><span>${escapeHTML(text.t("item.assignee"))}</span>${infoTip(text.t("item.assigneeHelp"))}</div>
      <select id="assignee-select" aria-label="${escapeAttr(text.t("item.assignee"))}">
        <option value="0"${has === 0 ? " selected" : ""}>${escapeHTML(text.t("item.unassigned"))}</option>
        ${people
          .map(
            (p) =>
              `<option value="${p.id}"${p.id === has ? " selected" : ""}${p.me ? ` data-aside="${escapeAttr(text.t("item.you"))}"` : ""}>${escapeHTML(p.name)}</option>`,
          )
          .join("")}
      </select>
    </div>`;
}

/** A note among the messages: the same shape, and a padlock that says who reads it. */
function noteRow(n: TeamNote, picture: string | undefined, text: Text): string {
  return `<li class="comment comment-note">
    <p class="who">
      ${avatar(picture)}
      <span class="who-name">${escapeHTML(n.name)}</span>
      <span class="who-badge note-badge">${icons.lock(11)}${escapeHTML(text.t("item.teamOnly"))}</span>
      <span class="when">${escapeHTML(text.date(n.created_at))}</span>
      ${n.can_change ? commentTools(text, n.id, "data-edit-note", "data-delete-note") : ""}
    </p>
    <p class="what">${escapeHTML(n.body)}</p>
  </li>`;
}

/**
 * Where the team writes: a reply everybody reads, or a note only the team does.
 *
 * One box for both, and the choice at its head changes its colour, its label and
 * the word on its button, so that which of the two is about to be sent is seen
 * where the eyes are. A closed report takes no reply and still takes notes, and
 * then there is nothing to choose.
 */
function teamWriting(replies: boolean, pictures: number, text: Text): string {
  const both = (reply: string, note: string) => `<span class="for-reply">${escapeHTML(reply)}</span><span class="for-note">${escapeHTML(note)}</span>`;
  const mode = (note: boolean, icon: string, label: string) =>
    `<button type="button" class="${note ? "" : "on"}" data-write="${note ? "note" : "reply"}" aria-pressed="${!note}">${icon}<span>${escapeHTML(label)}</span></button>`;
  const reply = text.t("item.commentPlaceholder");
  const note = text.t("item.notePlaceholder");
  return `<form class="team-reply${replies ? "" : " noting"}">
      ${
        replies
          ? `<div class="write-modes" role="group" aria-label="${escapeAttr(text.t("item.writeMode"))}">${mode(false, icons.comment(14), text.t("item.modeReply"))}${mode(true, icons.lock(14), text.t("item.modeNote"))}${infoTip(text.t("item.replyHelp"))}</div>`
          : ""
      }
      <label class="visually-hidden" for="team-reply-body">${both(text.t("panel.reply"), text.t("item.noteLabel"))}</label>
      <textarea id="team-reply-body" name="body" rows="3" required maxlength="10000"
                data-reply="${escapeAttr(reply)}" data-note="${escapeAttr(note)}"
                placeholder="${escapeAttr(replies ? reply : note)}"></textarea>
      <div class="write-foot">
        ${replies && pictures > 0 ? pictureTray("team-reply-pictures", pictures, text, true) : ""}
        <button class="button primary" type="submit">${both(text.t("form.send"), text.t("item.noteSave"))}</button>
      </div>
    </form>`;
}

/**
 * The report's words as a form, where they stood. Cancel puts them back.
 *
 * With the project it belongs to, the form also holds the answers to the
 * questions that report is asked: the version and the steps of a problem, and
 * the project's own. None is required here, as the team may change a report
 * that was sent before a question became so.
 */
export function rewriteForm(
  current: { title: string; body: string },
  text: Text,
  ask?: { repo: RepositorySummary; kind: string },
): string {
  const answers = ask
    ? [
        ask.kind === "bug" ? versionAndSteps(ask.repo, text, "rewrite") : "",
        (ask.repo.fields ?? [])
          .filter((q) => questionAsks(q, ask.kind))
          .map((q, i) => ownQuestionControl({ ...q, required: false }, `rewrite-q${i}`, text))
          .join(""),
      ].join("")
    : "";
  return `<form class="rewrite">
    <p class="hint">${escapeHTML(text.t("panel.rewriteHelp"))}</p>
    <div class="field">
      <label for="rewrite-title">${escapeHTML(text.t("form.title"))}</label>
      <input id="rewrite-title" name="title" value="${escapeAttr(current.title)}" maxlength="200" required />
    </div>
    <div class="field">
      <label for="rewrite-body">${escapeHTML(text.t("form.body"))}</label>
      <textarea id="rewrite-body" name="body" rows="6">${escapeHTML(current.body)}</textarea>
    </div>
    ${answers}
    <div class="settings-actions">
      <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button>
      <button class="button ghost" type="button" data-rewrite-cancel>${escapeHTML(text.t("action.cancel"))}</button>
    </div>
  </form>`;
}

/** A message's words as a form, where they stood. Cancel puts them back. */
export function commentEditForm(body: string, text: Text, hint = ""): string {
  return `<form class="comment-edit">
    ${hint ? `<p class="hint">${escapeHTML(hint)}</p>` : ""}
    <textarea name="body" rows="4" required maxlength="10000"
              aria-label="${escapeAttr(text.t("action.edit"))}">${escapeHTML(body)}</textarea>
    <div class="settings-actions">
      <button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button>
      <button class="button ghost" type="button" data-comment-cancel>${escapeHTML(text.t("action.cancel"))}</button>
    </div>
  </form>`;
}

/** Who may act here, what each of them is, and where. */
export interface Person {
  id: number;
  username: string;
  avatar?: string;
  admin: boolean;
  disabled: boolean;
  /** Signs in with a code after the password. */
  two_step?: boolean;
  grants: { scope: string; role: string; where?: string; organization?: string; repository?: string }[];
}

/** What an account is, in one line: administrator, disabled, second step, and each role with its place. */
function personSummary(p: Person, text: Text): string {
  return [
    p.admin ? text.t("people.administrator") : "",
    p.disabled ? text.t("people.disabled") : "",
    p.two_step ? text.t("twoStep.tag") : "",
    p.grants.length === 0 && !p.admin ? text.t("people.noRoles") : "",
    ...p.grants.map((g) => `${text.t(`role.${g.role}`)}: ${g.where ?? ""}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function peopleScreen(people: Person[], text: Text): string {
  const admins = people.filter((p) => p.admin).length;
  return pageHtml(
    {
      title: text.t("people.count", { count: text.number(people.length) }),
      note: text.t("people.byKind", { admins: text.number(admins), others: text.number(people.length - admins) }),
      iconHtml: icons.people(30),
      actHtml: actionButton("add", text.t("people.add"), 'data-open-modal="person-modal"', "primary"),
    },
    boxHtml(
      text.t("shell.people"),
      people
        .map((p) =>
          rowHtml({
            title: p.username,
            note: personSummary(p, text),
            iconHtml: avatar(p.avatar),
            href: `/panel/people/${p.id}`,
          }),
        )
        .join(""),
    ),
  );
}

/** One account: its name and password, its roles, and at the bottom what takes something away. */
export function personScreen(
  p: Person,
  places: { organization: string; repository?: string; label: string }[],
  text: Text,
): string {
  return pageHtml(
    {
      title: p.username,
      note: personSummary(p, text),
      figureHtml: avatar(p.avatar, { big: true }),
      back: { href: "/panel/people", label: text.t("nav.back") },
    },
    `${settingsCard(
      text.t("people.edit"),
      `<form class="person-edit-form">
        ${field({ id: "edit-username", name: "username", label: text.t("auth.username"), value: p.username }, text)}
        ${field({ id: "edit-password", name: "password", label: text.t("people.newPassword"), type: "password", autocomplete: "new-password", hint: text.t("people.newPasswordHelp") }, text)}
        <p class="form-error" role="alert" hidden></p>
        <div class="settings-actions"><button class="button primary" type="submit">${escapeHTML(text.t("action.save"))}</button></div>
      </form>`,
    )}
    ${settingsCard(
      text.t("people.roles"),
      `<form class="person-roles-form">
        ${rolesModalBody(p.grants, places, text)}
        <p class="form-error" role="alert" hidden></p>
        <div class="settings-actions"><button class="button" type="submit">${escapeHTML(text.t("people.grant"))}</button></div>
      </form>`,
      { lead: text.t("people.rolesHelp") },
    )}
    ${
      // Only for somebody who has a second step: the way back when the phone and the codes are both lost.
      p.two_step
        ? settingsCard(
            text.t("twoStep.title"),
            `<div class="settings-actions"><button class="button danger" type="button" data-remove-two-step>${escapeHTML(text.t("twoStep.adminRemove"))}</button></div>`,
            { lead: text.t("twoStep.adminRemoveHint") },
          )
        : ""
    }
    <div class="settings-actions"><button class="button danger" type="button" data-delete-person="${p.id}" data-name="${escapeAttr(p.username)}">${escapeHTML(text.t("people.delete"))}</button></div>`,
  );
}

/**
 * Backups: one file out, one file in.
 *
 * Restoring is deliberately the noisier half. Taking a copy is safe and can be
 * done at any time; putting one back replaces everything anybody has written
 * since, which is why it says so and asks again.
 */
export function backupScreen(text: Text): string {
  return pageHtml(
    {
      title: text.t("shell.backups"),
      note: text.t("backups.lead"),
      iconHtml: icons.backup(30),
      actHtml: `<button type="button" class="button primary with-icon" data-backup>${icons.download()}<span>${escapeHTML(text.t("backups.download"))}</span></button>`,
    },
    `${boxHtml(
      text.t("shell.backups"),
      `<button type="button" class="set-row" data-backup>
        <span class="set-row__lead" aria-hidden="true">${icons.download(20)}</span>
        <span class="set-row__text"><b>${escapeHTML(text.t("backups.take"))}</b><span>${escapeHTML(text.t("backups.help"))}</span></span>
      </button>` +
        controlRowHtml({
          title: text.t("backups.restore"),
          note: text.t("backups.restoreWarning"),
          noteTone: "warn",
          iconHtml: icons.upload(20),
          ctlHtml: `<input type="file" accept=".db,application/octet-stream" id="restore-file" hidden />${actionButton("upload", text.t("backups.chooseFile"), "data-pick-restore", "ghost")}`,
        }),
    )}
    <p class="restore-note" hidden></p>`,
  );
}

/** What is running, where it came from, and the machine under it. */
export interface ServerFacts {
  version?: string;
  go?: string;
  os?: string;
  uptime_seconds?: number;
  started_at?: number;
  database_bytes?: number;
  disk_free_bytes?: number;
  disk_total_bytes?: number;
  memory_bytes?: number;
  schema?: number;
  /** The machine, where the system says. */
  host?: { cpu_percent: number; cores: number; mem_total_bytes: number; mem_used_bytes: number; temperature?: number };
  /** How the server is set up, as far as it changes what people get. */
  config?: { trust_proxy: boolean; proxy_hops: number; public_url: string; mail: boolean; auth_proxy?: boolean; offline: boolean; https: boolean };
}

/** One thing the administrator should know and can fix, as the server lists it. */
export interface AttentionItem {
  key: string;
  tone: "bad" | "warn" | "info";
  params?: Record<string, string | number>;
}

const TONE_ORDER = { bad: 0, warn: 1, info: 2 } as const;

/** Worst first; the order the server gave within one tone. */
export function attentionInOrder(items: AttentionItem[]): AttentionItem[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => TONE_ORDER[a.item.tone] - TONE_ORDER[b.item.tone] || a.i - b.i)
    .map((x) => x.item);
}

interface AttentionWords {
  icon: string;
  title: string;
  why?: string;
  code?: string;
  act?: string;
  /** Lines to type after the sentence: each one is code of its own, with a button that copies it. */
  after?: string[];
  link?: { label: string; attrs: string };
}

/** The configuration file of a native installation, the line that opens it and the one that restarts the service: never translated. */
export const CONFIG_FILE = "/etc/lasthelp/lasthelp.env";
export const EDIT_COMMAND = `sudo nano ${CONFIG_FILE}`;
export const RESTART_COMMAND = "sudo systemctl restart lasthelp";

/**
 * What to do about a setting that is read at start: where it lives depends on how LastHelp is installed.
 * The file and the commands are not part of the sentence, so they are not interpolated into it: the translation
 * wraps every interpolated value in marks that say which way to read it, invisible, and a command copied with
 * one at its end is not a command any more.
 */
export function restartWords(install: unknown, text: Text): Pick<AttentionWords, "act" | "after"> {
  return install === "container"
    ? { act: text.t("attention.restartContainer") }
    : { act: text.t("attention.restartNative"), after: [EDIT_COMMAND, RESTART_COMMAND] };
}

/**
 * A command or a setting to type, with a button that puts it on the clipboard: selecting it by hand is where a
 * character is lost. What is copied is the attribute, never read back out of the page.
 */
function codeCopy(value: string, text: Text): string {
  const label = escapeAttr(text.t("action.copy"));
  return `<span class="about-code"><code>${escapeHTML(value)}</code><button type="button" class="about-code-copy" data-copy-code="${escapeAttr(value)}" data-done="${escapeAttr(text.t("action.copied"))}" aria-label="${label}" title="${label}"><span class="about-code-ic">${icons.copy(13)}</span><span class="about-code-ok">${icons.check(13)}</span></button></span>`;
}

/** What each kind of item says, in the reader's language: what is wrong, why it matters, the one thing to do. */
function attentionWords(item: AttentionItem, text: Text): AttentionWords | null {
  const p = item.params ?? {};
  switch (item.key) {
    case "disk":
      return {
        icon: icons.disk(14),
        title: text.t("attention.disk"),
        why: text.t("attention.diskWhy", { free: text.bytes(Number(p.free_bytes)), total: text.bytes(Number(p.total_bytes)) }),
        act: text.t("attention.diskAct"),
      };
    case "jobs":
      return {
        icon: icons.bell(14),
        title: text.t("overview.needsFailed", { count: text.number(Number(p.count)) }),
        why: p.last_error ? text.t("attention.jobsWhy", { error: String(p.last_error) }) : text.t("overview.needsFailedWhy"),
        link: { label: text.t("overview.actCheck"), attrs: 'href="/panel/notifications"' },
      };
    case "proxy":
      return {
        icon: icons.warning(14),
        title: text.t("attention.proxy"),
        why: text.t("attention.proxyWhy"),
        code: "LASTHELP_TRUST_PROXY=true",
        ...restartWords(p.install, text),
      };
    case "public_url":
      return {
        icon: icons.link(14),
        title: text.t("attention.publicUrl"),
        why: text.t("attention.publicUrlWhy"),
        code: "LASTHELP_PUBLIC_URL=https://…",
        ...restartWords(p.install, text),
      };
    case "https":
      return { icon: icons.shield(14), title: text.t("attention.https"), why: text.t("attention.httpsWhy"), act: text.t("attention.httpsAct") };
    default:
      // A kind this page does not know yet: left out rather than shown as a key.
      return null;
  }
}

/**
 * The card on About that holds whatever needs the administrator: how many, the worst three by name, and
 * the way to all of them. With nothing to say it says so, in green, and is not a button.
 */
export function attentionCard(items: AttentionItem[] | null, text: Text): string {
  const title = escapeHTML(text.t("overview.needsYou"));
  const inner = (icon: string, note: string, tone: string) =>
    `<span class="set-row__lead" aria-hidden="true">${icon}</span>
      <span class="set-row__text"><b>${title}</b><span${tone ? ` class="is-${tone}"` : ""}>${note}</span></span>`;
  if (items === null) {
    return `<div class="set-row" data-attention>${inner(icons.warning(), escapeHTML(text.t("error.internal")), "warn")}</div>`;
  }
  const known = attentionInOrder(items).filter((i) => attentionWords(i, text) !== null);
  if (known.length === 0) {
    return `<div class="set-row" data-attention>${inner(icons.circleCheck(), escapeHTML(text.t("attention.allGood")), "ok")}</div>`;
  }
  const names = known.slice(0, 3).map((i) => escapeHTML(attentionWords(i, text)!.title));
  if (known.length > names.length) {
    names.push(escapeHTML(text.t("attention.more", { count: text.number(known.length - names.length) })));
  }
  const tone = known[0]?.tone === "info" ? "" : "warn";
  return `<button type="button" class="set-row" data-attention data-open-modal="attention-modal" aria-haspopup="dialog">
      ${inner(tone ? icons.warning() : icons.info(), names.join(" · "), tone)}
      ${icons.chevron(16)}
    </button>`;
}

/** Every item, worst first, each with what is wrong, why it matters and the one thing to do. */
export function attentionList(items: AttentionItem[], text: Text): string {
  return `<div class="ov-needs">${attentionInOrder(items)
    .map((item) => {
      const w = attentionWords(item, text);
      if (!w) return "";
      const fix = `${w.code ? codeCopy(w.code, text) : ""}${w.act ? `<span>${escapeHTML(w.act)}</span>` : ""}${(w.after ?? []).map((c) => codeCopy(c, text)).join("")}${
        w.link ? `<a class="ov-more" ${w.link.attrs}>${escapeHTML(w.link.label)}${icons.chevron(12)}</a>` : ""
      }`;
      return `<div class="ov-need ${item.tone}" data-attention-item="${escapeAttr(item.key)}">
        <span class="ov-need-mark">${w.icon}</span>
        <span class="ov-need-text"><b>${escapeHTML(w.title)}</b>${w.why ? `<span>${escapeHTML(w.why)}</span>` : ""}${
          fix ? `<span class="about-fix">${fix}</span>` : ""
        }</span>
      </div>`;
    })
    .join("")}</div>`;
}

/** What "Copy for support" puts on the clipboard: the facts a bug report needs, in one language for anyone. */
export function supportText(facts: ServerFacts): string {
  return [
    `LastHelp ${facts.version ?? "?"}`,
    `${facts.os ?? "?"} · ${facts.go ?? "?"}`,
    `schema ${facts.schema ?? "?"}`,
    facts.config ? `proxy ${facts.config.trust_proxy ? `on (${facts.config.proxy_hops})` : "off"} · https ${facts.config.https ? "yes" : "no"}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The dialog behind About's discreet button: the machine, the installation and how it is set up. */
export function serverDialog(facts: ServerFacts, text: Text): string {
  const row = (label: string, value: string, extra = "") =>
    `<div class="about-kv"><span class="about-k">${escapeHTML(label)}</span><span class="about-v">${value}</span>${extra}</div>`;
  const meter = (used: number, total: number, label: string) =>
    total > 0
      ? `<meter class="about-meter" min="0" max="${String(Math.round(total))}" value="${String(Math.round(used))}"
          low="${String(Math.round(total * 0.75))}" high="${String(Math.round(total * 0.9))}" optimum="0" aria-label="${escapeAttr(label)}"></meter>`
      : "";
  const state = (on: boolean, words: string) => `<span class="about-dot ${on ? "ok" : "off"}" aria-hidden="true"></span>${escapeHTML(words)}`;

  const machine: string[] = [];
  if (facts.host) {
    const h = facts.host;
    machine.push(
      row(
        text.t("about.cpu"),
        `${escapeHTML(text.number(Math.round(h.cpu_percent)))} % <small>${escapeHTML(text.t("about.cores", { count: text.number(h.cores) }))}</small>`,
        meter(h.cpu_percent, 100, text.t("about.cpu")),
      ),
      row(
        text.t("about.hostMemory"),
        escapeHTML(text.t("about.usedOf", { used: text.bytes(h.mem_used_bytes), total: text.bytes(h.mem_total_bytes) })),
        meter(h.mem_used_bytes, h.mem_total_bytes, text.t("about.hostMemory")),
      ),
    );
    // Only where the machine has a sensor to read: a virtual machine has none and a container usually sees none, and a
    // row that says there is none is noise on every one of them.
    if (h.temperature !== undefined) {
      machine.push(row(text.t("about.hostTemperature"), `${escapeHTML(text.number(Math.round(h.temperature)))} °C`));
    }
  }
  if (facts.disk_free_bytes !== undefined && facts.disk_total_bytes !== undefined) {
    machine.push(
      row(
        text.t("about.diskLabel"),
        escapeHTML(text.t("about.freeOf", { free: text.bytes(facts.disk_free_bytes), total: text.bytes(facts.disk_total_bytes) })),
        meter(facts.disk_total_bytes - facts.disk_free_bytes, facts.disk_total_bytes, text.t("about.diskLabel")),
      ),
    );
  }
  if (facts.uptime_seconds !== undefined) {
    machine.push(
      row(
        text.t("about.uptime"),
        `${escapeHTML(text.since(facts.uptime_seconds))}${
          facts.started_at !== undefined ? ` <small>${escapeHTML(text.t("about.since", { date: text.date(facts.started_at) }))}</small>` : ""
        }`,
      ),
    );
  }

  const install = [
    row(text.t("field.version"), escapeHTML(facts.version || "—")),
    facts.database_bytes !== undefined
      ? row(
          text.t("about.database"),
          `${escapeHTML(text.bytes(facts.database_bytes))}${facts.schema !== undefined ? ` <small>${escapeHTML(text.t("about.schemaValue", { schema: text.number(facts.schema) }))}</small>` : ""}`,
        )
      : "",
    facts.memory_bytes !== undefined ? row(text.t("about.appMemory"), escapeHTML(text.bytes(facts.memory_bytes))) : "",
    row(text.t("about.platform"), escapeHTML([facts.os, facts.go].filter(Boolean).join(" · ") || "—")),
  ];

  const c = facts.config;
  const config = c
    ? [
        row(text.t("about.proxyRow"), state(c.trust_proxy, c.trust_proxy ? text.t("about.proxyYes", { hops: text.number(c.proxy_hops) }) : text.t("about.no"))),
        row(text.t("about.publicUrl"), c.public_url ? `${state(true, "")}<span dir="ltr">${escapeHTML(c.public_url)}</span>` : state(false, text.t("about.notSet"))),
        row(text.t("about.mail"), state(c.mail, text.t(c.mail ? "about.set" : "about.notSet"))),
        row(text.t("about.authProxy"), state(!!c.auth_proxy, text.t(c.auth_proxy ? "about.set" : "about.notSet"))),
        row(text.t("about.outbound"), state(!c.offline, text.t(c.offline ? "about.off" : "about.on"))),
        row(text.t("about.https"), state(c.https, text.t(c.https ? "about.yes" : "about.no"))),
      ]
    : [];

  const group = (title: string, rows: string[]) =>
    rows.filter(Boolean).length === 0 ? "" : `<p class="ov-sub">${escapeHTML(title)}</p><div class="about-kvs">${rows.join("")}</div>`;

  return `<dialog class="modal ov-modal about-modal" id="server-modal" aria-labelledby="server-modal-title">
    <header class="ov-modal-head">
      <h2 id="server-modal-title">${escapeHTML(text.t("about.serverData"))}</h2>
      <button type="button" class="icon-button" data-close aria-label="${escapeAttr(text.t("action.close"))}">${icons.close()}</button>
    </header>
    <div class="ov-modal-body">
      ${group(text.t("about.machine"), machine)}
      ${group(text.t("about.install"), install)}
      ${group(text.t("about.config"), config)}
      <textarea class="about-support" data-support-text readonly hidden rows="4" aria-label="${escapeAttr(text.t("about.copySupport"))}">${escapeHTML(
        supportText(facts),
      )}</textarea>
      <div class="ov-modal-foot"><button type="button" class="button ghost with-icon" data-copy-support>${icons.copy(15)}<span>${escapeHTML(
        text.t("about.copySupport"),
      )}</span></button></div>
    </div>
  </dialog>`;
}

/** The machine in a line, for the row that opens the rest. Empty where the machine could not be read. */
function serverGlance(facts: ServerFacts, text: Text): string {
  const part = (label: string, used: number, total: number) =>
    total > 0 ? `${text.t(label)}: ${text.number(Math.round((used / total) * 100))} %` : "";
  const h = facts.host;
  const total = facts.disk_total_bytes ?? 0;
  return [
    h ? part("about.cpu", h.cpu_percent, 100) : "",
    h ? part("about.hostMemory", h.mem_used_bytes, h.mem_total_bytes) : "",
    part("about.diskLabel", total - (facts.disk_free_bytes ?? total), total),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The dialog with every item that needs the administrator. */
export function attentionDialog(items: AttentionItem[], text: Text): string {
  return `<dialog class="modal ov-modal about-modal" id="attention-modal" aria-labelledby="attention-modal-title">
    <header class="ov-modal-head">
      <h2 id="attention-modal-title">${escapeHTML(text.t("overview.needsYou"))}</h2>
      <span class="ov-chip" data-attention-count>${escapeHTML(text.number(items.length))}</span>
      <button type="button" class="icon-button" data-close aria-label="${escapeAttr(text.t("action.close"))}">${icons.close()}</button>
    </header>
    <div class="ov-modal-body" data-attention-body>${attentionList(items, text)}</div>
  </dialog>`;
}

/**
 * About, for the person who keeps this running, kept quiet: the product with its version and its
 * update, what needs them, and the beta switch. The facts about the machine are one discreet button
 * away, in a dialog, rather than a wall of numbers on the page.
 */
export function aboutScreen(facts: ServerFacts, attention: AttentionItem[] | null, text: Text): string {
  const link = (href: string, icon: string, label: string) =>
    `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${icon}<span>${escapeHTML(label)}</span></a>`;

  return `<h1 class="visually-hidden">${escapeHTML(text.t("shell.about"))}</h1>
    <div class="settings about">
      <section class="bento-card about-hero">
        ${tilesHtml(HERO_WIDE, HERO_WIDE)}
        <div class="about-logo">${markHtml()}</div>
        <h2 class="about-name">${aboutTitle(facts.version, null, text)}</h2>
        <div class="about-update" data-update-zone>${updateZone("checking", text)}</div>
      </section>

      ${boxHtml(
        text.t("shell.groupSystem"),
        `<div data-attention-host>${attentionCard(attention, text)}</div>` +
          `<button type="button" class="set-row about-server-button" data-open-modal="server-modal">
            <span class="set-row__lead" aria-hidden="true">${icons.chip(20)}</span>
            <span class="set-row__text"><b>${escapeHTML(text.t("about.serverData"))}</b><span>${escapeHTML(serverGlance(facts, text))}</span></span>
            ${icons.chevron(16)}
          </button>` +
          controlRowHtml({
            title: text.t("update.beta"),
            note: text.t("update.channelHelp"),
            iconHtml: icons.flask(20),
            ctlHtml: `<label class="toggle"><input type="checkbox" role="switch" data-beta disabled
              aria-label="${escapeAttr(text.t("update.beta"))}" /><span class="toggle-track" aria-hidden="true"></span></label>`,
          }),
      )}

      <nav class="about-links" aria-label="${escapeAttr(text.t("shell.about"))}">
        ${link("https://git.codigosh.com/CodigoSH/LastHelp", icons.code(15), text.t("about.sourceCode"))}
        ${link("https://support.codigosh.com/codigosh/lasthelp", icons.comment(15), text.t("about.support"))}
        ${link("https://opencollective.com/codigosh", icons.heart(15), text.t("about.donate"))}
      </nav>
    </div>
    ${attentionDialog(attention ?? [], text)}
    ${serverDialog(facts, text)}`;
}

/** What /api/update says. */
export interface UpdateStatus {
  current: string;
  latest?: string;
  available?: boolean;
  /** Running in a container: updated by pulling an image, never from here. */
  container?: boolean;
  /** False when this process cannot replace its own binary — an installation
   *  made from a container image, wherever it runs: updated from outside too. */
  replaceable?: boolean;
  reason?: string;
  beta?: boolean;
  /** What the newer version says of itself. */
  notes?: string;
  /** Whether an update is being installed right now. */
  updating?: boolean;
}

/** Where the tiles gather behind the mark. Measured from the card's top centre. */
const HERO_WIDE: Focus = { x: 0, y: 66, reach: 230, hole: 52, below: 30 };

/**
 * What the card at the top says about updates, and its one button. It is the only
 * place that announces a newer version.
 *
 * It says why it cannot check as plainly as it says there is something to
 * install. An empty answer where a reason belongs reads as "you are up to
 * date", which is the one thing it must never say by accident — so up to date
 * is green only when the release server was reached and said so.
 */
/** The card's heading: the release waiting to be installed, or else the one running. */
export function aboutTitle(current: string | undefined, status: UpdateStatus | null, text: Text): string {
  if (status?.available) return escapeHTML(text.t("about.ready", { version: status.latest ?? "" }));
  return `${escapeHTML(text.t("app.name"))} <bdi class="about-version">${escapeHTML(current || "—")}</bdi>`;
}

export function updateZone(status: UpdateStatus | "checking" | null, text: Text): string {
  if (status === "checking") {
    return `<p class="about-state checking" role="status"><span class="about-spin" aria-hidden="true"></span>
      <span>${escapeHTML(text.t("update.checking"))}</span></p>`;
  }
  const again = `<button type="button" class="button with-icon" data-check>${icons.update(15)}<span>${escapeHTML(text.t("update.check"))}</span></button>`;
  if (status === null) {
    return `<p class="about-state warn" role="status">${icons.warning(16)}<span>${escapeHTML(text.t("error.update_unreachable"))}</span></p>${again}`;
  }
  if (status.updating) {
    return `<p class="about-state checking" role="status"><span class="about-spin" aria-hidden="true"></span>
      <span>${escapeHTML(text.t("update.modalTitle"))}</span></p>`;
  }
  if (status.available) {
    // The window it opens has the notes, and the way to do it from outside where
    // this process cannot.
    const headline = parseReleaseNotes(status.notes).title;
    return `<p class="about-state new" role="status">${escapeHTML(text.t("about.youHave", { version: status.current ?? "" }))}</p>
      ${headline ? `<p class="about-what" lang="en" dir="auto">${escapeHTML(headline)}</p>` : ""}
      <button type="button" class="button primary" data-update>${escapeHTML(text.t("update.install"))}</button>`;
  }
  if (status.latest || status.reason === "error.update_none") {
    return `<p class="about-state ok" role="status">${icons.done(18)}<span>${escapeHTML(text.t("update.upToDate"))}</span></p>${again}`;
  }
  // Asking again changes nothing when the reason is a fact of this installation,
  // so the button is only there where a second look can say something new.
  const fixed = status.reason === "error.update_offline" || status.reason === "error.update_unverifiable";
  return `<p class="about-state${status.reason === "error.update_unreachable" ? " warn" : ""}" role="status">${icons.info(16)}<span>${escapeHTML(
    text.t(status.reason ?? "error.update_unreachable"),
  )}</span></p>${fixed ? "" : again}`;
}

/** "New update!" beside Info in the menu. */
export function sideUpdateBadge(text: Text): string {
  return `<span class="side-update">${escapeHTML(text.t("update.badge"))}</span>`;
}

/**
 * Where somebody may act, and as what.
 *
 * Roles are granted per place rather than globally: an organisation has owners,
 * a repository has collaborators, and somebody who helps with one repository
 * has no business in the one next door. The list is the current grants with a
 * way to take each one back, and one row to add another.
 */
export function rolesModalBody(
  grants: { role: string; where?: string; organization?: string; repository?: string }[],
  places: { organization: string; repository?: string; label: string }[],
  text: Text,
): string {
  const current =
    grants.length === 0
      ? `<p class="hint">${escapeHTML(text.t("people.noRoles"))}</p>`
      : `<ul class="grants">${grants
          .map(
            (g) => `<li>
              <span class="chip">${escapeHTML(text.t(`role.${g.role}`))}</span>
              <span>${escapeHTML(g.where ?? "")}</span>
              ${iconButton("remove", text.t("people.revoke"), `class="icon-button danger" data-revoke data-organization="${escapeAttr(g.organization ?? "")}" data-repository="${escapeAttr(g.repository ?? "")}"`)}
            </li>`,
          )
          .join("")}</ul>`;

  return `${current}
    <h3 class="grants-title">${escapeHTML(text.t("people.grantRole"))}</h3>
    ${choiceField({
      id: "grant-where",
      name: "where",
      label: text.t("people.where"),
      options: places.map((p) => [
        `${p.organization}${p.repository ? "/" + p.repository : ""}`,
        p.label,
      ]),
    })}
    ${choiceField({
      id: "grant-role",
      name: "role",
      label: text.t("people.role"),
      // Owner runs an organisation; collaborator triages one repository. The
      // pairing is not enforced here — authz decides what a role means — but
      // the order puts the likely one first for each kind of place.
      options: [
        ["collaborator", text.t("role.collaborator")],
        ["owner", text.t("role.owner")],
      ],
      hint: text.t("people.roleHelp"),
    })}`;
}
