/**
 * One list of the front page, whole: the page "More" opens.
 *
 * The module on the front page shows a handful; this is the rest of it, searched, narrowed to a project and read a
 * page at a time. Pure markup like the rest of the views; main.ts asks the server and listens to the bar.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { choiceMenu, filterChips, segmented, type FilterGroup } from "./filterBar";
import { icons } from "./icons";
import { kindName, reportRow, type LandingModule, type LandingReport } from "./landing";
import { emptyState, type Text } from "./templates";

/** A project the list can be narrowed to, as the server describes it. */
export interface ListProject {
  org: string;
  slug: string;
  name: string;
}

/** What the server answered for a list, and what the visitor has asked of it. */
export interface ListView {
  show: string;
  /** The name the operator gave the module; empty for the default one. */
  name?: string;
  projects: ListProject[];
  items: LandingReport[];
  total: number;
  /** The words searched for, as typed. */
  query: string;
  /** "org/slug" of the project chosen, or empty for all of them. */
  board: string;
  /** "bug" or "idea", or empty for both. A list of ideas has no such choice. */
  kind: string;
}

/** The lists whose rows are one kind and so have nothing to choose between. */
const ideasOnly = (show: string) => !show || show === "most_voted";

export function landingList(view: ListView, text: Text): string {
  const module: LandingModule = { id: "", kind: "reports", show: view.show as LandingModule["show"], name: view.name };
  const title = view.name?.trim() || kindName(module, text);

  const project: FilterGroup = {
    name: "board",
    label: text.t("overview.colRepository"),
    value: view.board,
    options: [
      { value: "", label: text.t("review.anyBoard") },
      ...view.projects.map((p) => ({ value: `${p.org}/${p.slug}`, label: p.name })),
    ],
  };
  const kind: FilterGroup = {
    name: "kind",
    label: text.t("overview.colType"),
    value: view.kind,
    options: ideasOnly(view.show)
      ? []
      : [
          { value: "", label: text.t("board.all") },
          { value: "bug", label: text.t("overview.bugs") },
          { value: "idea", label: text.t("overview.ideas") },
        ],
  };
  const bar = `<div class="fb">
    <label class="search-box">
      ${icons.search(14)}
      <input type="search" data-ll-search value="${escapeAttr(view.query)}" placeholder="${escapeAttr(text.t("board.search"))}" aria-label="${escapeAttr(text.t("board.search"))}" autocomplete="off" />
    </label>
    ${segmented(kind)}${choiceMenu(project, text, icons.repository(14))}
  </div>`;

  const chosen = view.projects.find((p) => `${p.org}/${p.slug}` === view.board);
  const chips = filterChips(
    [
      ...(chosen ? [{ name: "board", label: chosen.name }] : []),
      ...(view.query.trim().length >= 2 ? [{ name: "q", label: `«${view.query.trim()}»` }] : []),
    ],
    text.t("board.clear"),
  );

  const body =
    view.items.length === 0
      ? emptyState(text.t("review.nothingMatches"), icons.queue(28))
      : `<ul class="lp-rows ll-rows">${view.items.map((r) => reportRow(module, r, text)).join("")}</ul>
         <p class="bd-shown">${escapeHTML(text.t("board.showing", { shown: text.number(view.items.length), total: text.number(view.total) }))}</p>
         ${view.items.length < view.total ? `<button type="button" class="bd-more" data-ll-more>${escapeHTML(text.t("review.more"))}</button>` : ""}`;

  return `<div class="page ll">
    <header class="page-head">
      <div class="head-text">
        <p class="crumb"><a href="/">${escapeHTML(text.t("nav.home"))}</a></p>
        <h1>${escapeHTML(title)}</h1>
      </div>
    </header>
    ${bar}${chips}
    <section class="ll-card">${body}</section>
  </div>`;
}
