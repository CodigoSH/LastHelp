/**
 * The application shell: routing, fetching, and putting the templates on screen.
 *
 * Rendering is deliberately per-view rather than one big redraw. Reassigning the
 * whole container on every interaction destroys and recreates every child — the
 * entrance animations replay, a focused field loses focus, and a list that was
 * scrolled jumps back to the top. This house has measured that three times.
 */
import { api, ApiError, setAccountSource, setPasswordAsker, askingOnce } from "./api";
import { askConfirm, askPassword, askSpamWord } from "./confirm";
import type {
  ItemDetail,
  ItemSummary,
  Me,
  OrganizationSummary,
  Question,
  RepositorySummary,
  Status,
  Submitted,
} from "./api";
import { i18n } from "./services/i18n";
import { isEnter } from "./services/imeKeys";
import { availableLocales } from "./locales/metadata";
import { applyTheme, currentTheme, restoreTheme, type Theme } from "./services/theme";
import { escapeAttr, escapeHTML } from "./escape";
import { toast, toastError } from "./services/toast";
import { dialogParams, laneCap, lanePlan, laneStatuses, tileNumbers, type Counts, type LaneKey, type LaneSpec } from "./services/boardState";
import { pageTitle } from "./services/pageTitle";
import { historyRows, rankedRows, titleHas, type RoadmapFilter } from "./services/roadmapState";
import { installFilterMenus, syncFilterBar, type FilterApply, type FilterPick } from "./services/filterMenus";
import { filterMenu } from "./views/filterBar";
import { disablePush, enablePush, loadPush, removePushDevice, leavePush, resyncPush, testPush, type PushView } from "./services/pushClient";
import { type Fit, ICON, shrink, TooLarge } from "./services/image";
import { PICTURES_ON_A_MESSAGE, PICTURES_ON_A_REPORT, removePicture, FOLLOW_TOKEN_HEADER, sendPictures, wireTray } from "./services/reportPictures";
import { attachPictureViewer } from "./services/pictureViewer";
import { attachTrendHover } from "./services/chartHover";
import { setRule } from "./services/dynamicStyles";
import { watchSelects } from "./services/select";
import { attachPasswordToggles } from "./services/password";
import * as views from "./views/templates";
import * as landingViews from "./views/landing";
import * as listViews from "./views/landingList";
import { calendar as calendarOf, monthPanel, monthSpan, type MonthOff } from "./views/landingDesigns";
import { sheetAsk } from "./views/landingParts";
import { LandingSheet, sheetURL, type SheetAnswer } from "./landingSheet";
import * as detail from "./views/overviewDetail";
import { LandingEditor } from "./landingEditor";
import { accountProblem, lockTime } from "./services/entrance";
import { openUpdateDialog, type UpdateInfo } from "./updateModal";
import { paintTiles } from "./views/brandTiles";
import { icons } from "./views/icons";
import { installSearchShortcut } from "./services/searchShortcut";
import { playDesign, wireSwipe } from "./services/playDesign";
import { keepDraft, takeDraft } from "./services/reportDraft";
import { SECRET_MASK, secretChange } from "./services/secretField";
import { channelPayload, credentialsPayload } from "./services/secretPayload";
import { looksLikeAppCode, normalizeCode, recoveryCodesText } from "./services/twoStep";
import { qrMatrix, qrSvg } from "./services/qrCode";
import { installInfoTips } from "./services/infoTips";
import {
  applyPreset,
  defaultOptions,
  fromProject,
  isBlocked,
  normalize,
  presetOf,
  toRequest,
  type OptionKey,
  type PresetId,
  type ProjectOptions,
} from "./services/projectOptions";
import {
  assertionToFinishBody,
  attestationToFinishBody,
  creationOptionsFromServer,
  defaultPasskeyName,
  passkeysSupported,
  requestOptionsFromServer,
} from "./services/passkeys";

const text: views.Text = {
  t: (key, params) => i18n.t(key, params),
  markup: (key, markup) => i18n.markup(key, markup),
  date: (value) => i18n.date(value),
  dateTime: (value) => i18n.dateTime(value),
  month: (value) => i18n.month(value),
  shortDate: (value) => i18n.shortDate(value),
  monthName: (value) => i18n.monthName(value),
  weekday: (value) => i18n.weekday(value),
  weekStart: () => i18n.weekStart(),
  number: (value) => i18n.number(value),
  bytes: (value) => i18n.bytes(value),
  since: (seconds) => i18n.since(seconds),
  age: (seconds) => i18n.age(seconds),
};

const root = document.getElementById("app");
const foot = document.getElementById("foot");
const nav = document.getElementById("nav");

let me: Me | null = null;
// Sent with every write, so a page drawn for one account never saves into another.
setAccountSource(() => me?.id);
setPasswordAsker((wrong) => askPassword(text, wrong));

/** The address last drawn, so the review screen knows where it was opened from. */
let lastRendered = "";

/** Where somebody was before opening the review screen: leaving goes back there. */
let reviewCameFrom = "/panel";

/**
 * What this installation calls itself.
 *
 * Read once when a panel page is drawn and kept: it is on every screen, and
 * asking the server for it on each navigation would be a request for a string
 * that changes about once in the life of an install.
 */
let instanceName = "";
/** Whether this load already put the browser back on the push list, if it had dropped off. */
let pushResynced: Promise<void> | null = null;

/** The logo beside it, if the operator chose one. */
let instanceLogo = "";

/** The accent this installation chose, applied to the document root. */
let instanceAccent = "";

// --- routing ---------------------------------------------------------------

/** Navigate without a reload, so the language and the scroll survive. */
function go(path: string): void {
  history.pushState({}, "", path);
  void render();
}

/** Brings a tab of the front page forward. */
function showTab(tab: HTMLElement): void {
  const band = tab.closest("[data-band]");
  band?.querySelectorAll<HTMLElement>("[data-lp-tab]").forEach((t) => {
    t.setAttribute("aria-selected", String(t === tab));
    const shown = band.querySelector<HTMLElement>(`[data-module="${CSS.escape(t.dataset.lpTab ?? "")}"]`);
    if (shown) shown.hidden = t !== tab;
  });
}

// The front page's own movements: a tab, and a link to a section of it. The editor answers for both by itself.
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || landingEditing) return;
  const target = event.target as HTMLElement | null;
  const tab = target?.closest?.<HTMLElement>("[data-lp-tab]");
  if (tab) return showTab(tab);
  if (playDesign(target)) return;
  const opens = target?.closest?.<HTMLElement>("[data-sheet]");
  // With a key held it is a link like any other: the list has a page of its own to open beside this one.
  if (opens && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault();
    return sheet.open(sheetAsk(opens));
  }
  const state = target?.closest?.<HTMLElement>("[data-front-state]");
  if (state) return void showState(state.dataset.frontOf ?? "", state.dataset.frontState ?? "").catch(report);
  const pulse = target?.closest?.<HTMLElement>("[data-pulse]");
  if (pulse) return void showPulseMonth(pulse).catch(report);
  const kept = target?.closest?.<HTMLElement>("[data-month-show]");
  if (kept) return showInMonth(kept.dataset.monthShowOf ?? "", kept.dataset.monthShow === "done" ? "done" : "new");
  const vote = target?.closest?.<HTMLButtonElement>("[data-lp-vote]");
  if (vote) return void voteFromFront(vote).catch(report);
  const month = target?.closest?.<HTMLButtonElement>("[data-month]");
  if (month) return void showMonth(month.dataset.monthOf ?? "", month.dataset.month ?? "").catch(report);
  // The kind somebody pressed is what the form opens on, now or after choosing the project it is for.
  const starts = target?.closest?.<HTMLElement>("[data-report]");
  if (starts) keepDraft({ kind: starts.dataset.report ?? "" });
  const link = target?.closest?.<HTMLElement>("a[data-goto]");
  if (!link) return;
  event.preventDefault();
  const id = CSS.escape(link.dataset.goto ?? "");
  const behind = root?.querySelector<HTMLElement>(`[data-lp-tab="${id}"]`);
  if (behind) showTab(behind);
  root?.querySelector(`[data-module="${id}"], [data-band="${id}"]`)?.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "center",
  });
});

// A month of the year is a place on a drawing and not a button, so the keys a button answers to are answered here.
document.addEventListener("keydown", (event) => {
  const month = (event.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-pulse]");
  if (!month || landingEditing || !(isEnter(event) || event.key === " ")) return;
  event.preventDefault();
  void showPulseMonth(month).catch(report);
});

document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (!form.matches?.("[data-composer]")) return;
  event.preventDefault();
  if (landingEditing) return;
  const said = new FormData(form);
  const board = String(said.get("board") ?? "");
  if (!board) return;
  const kind = [...said.entries()].find(([name]) => name.startsWith("kind-"))?.[1];
  keepDraft({ kind: String(kind ?? ""), title: String(said.get("title") ?? "").trim() });
  go(`/${board}/new`);
});

/** Votes for an idea where the front page shows it, and takes the vote back the second time. */
async function voteFromFront(button: HTMLButtonElement): Promise<void> {
  const id = button.dataset.lpVote ?? "";
  const result = await api[button.classList.contains("voted") ? "del" : "post"]<{ votes: number; voted: boolean }>(`/api/items/${encodeURIComponent(id)}/votes`);
  // The page is drawn again from what was read when a state is chosen, so what was read has to know of it.
  for (const data of Object.values(landingContent)) {
    if (!Array.isArray(data)) continue;
    for (const r of data) if ("public_id" in r && r.public_id === id) Object.assign(r, { votes: result.votes, voted: result.voted });
  }
  for (const r of Object.values(landingWhole).flat()) if (r.public_id === id) Object.assign(r, { votes: result.votes, voted: result.voted });
  // In the whole document: the same report may be on the page and in the panel over it.
  document.querySelectorAll(`[data-lp-vote="${CSS.escape(id)}"]`).forEach((b) => {
    b.classList.toggle("voted", result.voted);
    b.setAttribute("aria-pressed", String(result.voted));
    const label = b.querySelector(".label");
    if (label) label.textContent = i18n.t(result.voted ? "item.voted" : "item.vote");
  });
  document.querySelectorAll(`[data-lp-count="${CSS.escape(id)}"]`).forEach((n) => (n.textContent = i18n.number(result.votes)));
}

const moduleOf = (id: string) => landing.bands.flatMap((b) => b.cells.flat()).find((x) => x.id === id);

/** The state each design has been asked for and not yet drawn: the last press is the one that counts. */
const stateAsked: Record<string, string> = {};

/** Leaves a design with one state of its list, or with all of it again. */
async function showState(id: string, state: string): Promise<void> {
  const m = moduleOf(id);
  if (!m || (stateAsked[id] ?? landingStates[id] ?? "") === state) return;
  stateAsked[id] = state;
  const before = landingContent[id];
  landingWhole[id] ??= (before ?? []) as landingViews.LandingReport[];
  let rows = landingWhole[id];
  if (state) {
    let answer: SheetAnswer | null = null;
    try {
      answer = await api.get<SheetAnswer>(
        sheetURL({ id, board: landingProject || undefined }, { state, limit: Math.max(landingWhole[id].length, m.rows ?? 0, 1) }),
      );
    } finally {
      // Failed, or the page was read again meanwhile: the same button asks again.
      if (stateAsked[id] === state && (!answer || landingContent[id] !== before)) delete stateAsked[id];
    }
    // Another state was chosen, or the page left, while this one was on its way.
    if (stateAsked[id] !== state || landingContent[id] !== before) return;
    rows = answer.items;
  }
  delete stateAsked[id];
  landingContent[id] = rows;
  landingStates[id] = state;
  const at = root?.querySelector<HTMLElement>(`[data-module="${CSS.escape(id)}"]`);
  if (!at) return;
  const drawn = document.createElement("template");
  drawn.innerHTML = landingViews.module(m, landingContext(), text);
  at.innerHTML = drawn.content.firstElementChild?.innerHTML ?? "";
  at.querySelector<HTMLElement>(`[data-front-state="${CSS.escape(state)}"]`)?.focus({ preventScroll: true });
}

/** Another month of the year, in the panel under it. */
async function showPulseMonth(pressed: HTMLElement): Promise<void> {
  const id = pressed.dataset.pulse ?? "";
  const months = (landingContent[id] as landingViews.LandingCounts | undefined)?.months;
  const month = months?.[Number(pressed.dataset.pulseAt)];
  if (!month) return;
  const all = root?.querySelectorAll(`[data-pulse="${CSS.escape(id)}"]`);
  all?.forEach((n) => n.setAttribute("aria-pressed", String(n === pressed)));
  const read = async (what: "received" | "resolved") =>
    month[what] === 0
      ? []
      : (await api.get<SheetAnswer>(sheetURL({ id, what, board: landingProject || undefined, ...monthSpan(month.at) }, { limit: 3 }))).items;
  const [received, resolved] = await Promise.all([read("received"), read("resolved")]);
  if (pressed.getAttribute("aria-pressed") !== "true") return;
  const at = root?.querySelector<HTMLElement>(`[data-pulse-month="${CSS.escape(id)}"]`);
  if (at) at.outerHTML = monthPanel(id, month, { received, resolved }, (r) => landingViews.monthRow(r, text), text);
}

/** Takes what came in, or what was done, out of a month, or puts it back. */
function showInMonth(id: string, what: "new" | "done"): void {
  const m = moduleOf(id);
  const at = root?.querySelector<HTMLElement>(`[data-calendar="${CSS.escape(id)}"]`);
  if (!m || !at) return;
  const off = (landingOff[id] ??= {});
  off[what] = !off[what];
  at.outerHTML = calendarOf(m, landingContent[id] as landingViews.LandingMonth, text, undefined, off);
  root?.querySelector<HTMLElement>(`[data-month-show="${what}"][data-month-show-of="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

/** Another month of a calendar, in its place. */
async function showMonth(id: string, month: string): Promise<void> {
  const m = moduleOf(id);
  if (!m) return;
  const data = await api.get<landingViews.LandingMonth>(`/api/landing/calendars/${encodeURIComponent(id)}/${encodeURIComponent(month)}`);
  const at = root?.querySelector<HTMLElement>(`[data-calendar="${CSS.escape(id)}"]`);
  if (!at) return;
  const back = document.activeElement?.classList.contains("back");
  landingContent[id] = data;
  at.outerHTML = calendarOf(m, data, text, undefined, landingOff[id]);
  // The button that was pressed was replaced: its twin keeps the focus, or the other one when there is no further to go.
  const turns = root?.querySelectorAll<HTMLButtonElement>(`[data-calendar="${CSS.escape(id)}"] [data-month]`);
  const next = turns?.[back ? 0 : 1];
  (next?.disabled ? turns?.[back ? 1 : 0] : next)?.focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  // A link something else already answered — the front page editor keeps the
  // links on the page it is editing from going anywhere.
  if (event.defaultPrevented) return;
  const link = (event.target as HTMLElement | null)?.closest?.("a");
  if (!link) return;
  const href = link.getAttribute("href");
  // The feed is served by the server, not by this router: intercepting it
  // would show a blank page where a reader expects XML.
  // The feed and the export are served by the server, not by this router:
  // intercepting either shows a blank page where a file was expected.
  if (
    !href?.startsWith("/") ||
    href.startsWith("/feed/") ||
    href.startsWith("/api/") ||
    link.hasAttribute("target")
  ) {
    return;
  }
  event.preventDefault();
  go(href);
});

window.addEventListener("popstate", () => void render());

// A picture on a report opens large over the page; see pictureViewer.ts.
attachPictureViewer({
  markup: () => views.pictureViewer(text),
  count: (n, of) => text.t("pictures.alt", { n: text.number(n), count: text.number(of) }),
});

// --- the shell -------------------------------------------------------------

/**
 * What the last update check found, for an administrator.
 *
 * Checked once, a moment after the panel's owner arrives,
 * and when something newer exists the bar's panel icon carries a red dot and
 * Info in the menu says so — the update is noticed without going to look.
 */
let updateFound: UpdateInfo | null = null;
let updateChecked = false;

function watchForUpdate(): void {
  if (updateChecked || me?.admin !== true) return;
  updateChecked = true;
  setTimeout(async () => {
    const status = await api.get<views.UpdateStatus>("/api/update").catch(() => null);
    if (status) noteUpdate(status);
  }, 2000);
}

/** Records a check's answer and shows it wherever the house shows it. */
function noteUpdate(status: views.UpdateStatus): void {
  updateFound = {
    current: status.current ?? "",
    latest: status.latest,
    available: status.available === true,
    container: status.container === true,
    replaceable: status.replaceable !== false,
    notes: status.notes,
    updating: status.updating === true,
  };
  renderNav();
  // One already under way, started before this page was loaded: it is waited for.
  if (updateFound.updating) openUpdateDialog(updateFound);
  const info = root?.querySelector<HTMLAnchorElement>('.side-item[href="/panel/about"]');
  const badge = info?.querySelector(".side-update");
  if (updateFound.available && info && !badge) info.insertAdjacentHTML("beforeend", views.sideUpdateBadge(text));
  if (!updateFound.available) badge?.remove();
}

function renderNav(): void {
  if (!nav) return;
  watchForUpdate();

  // No language picker here. A visitor who has not chosen one is already
  // reading their browser's language, and somebody who wants a different one
  // sets it once — in the wizard on the first run, or under Appearance — rather
  // than being offered a list of twenty on every page of the product.
  /**
   * Arranging the front page, from the bar above it.
   *
   * One control that turns into the other: a pencil while the page is just a
   * page, a tick in the accent
   * colour while it is being arranged. It used to be a button inside the page
   * itself, which put a control for the operator in the middle of the thing
   * every visitor sees.
   *
   * Only on the front page, and only for somebody who can change it.
   */
  const composing = me?.admin === true && location.pathname === "/" && landingEditing;
  // Arranging the front page, the panel and the review screen are exclusive:
  // while one is on, every other control in the bar is shown and greyed out, and only
  // the one that leads back out answers. Shown, not removed — a bar whose
  // icons come and go moves under the pointer, and has to be read again.
  const inPanel = document.body.classList.contains("admin-view");
  const inReview = location.pathname === "/review";
  // The pencil arranges the front page, so it answers there and nowhere else;
  // on any other page it stays in its place, greyed.
  const pencilOff = inPanel || inReview || location.pathname !== "/";
  const compose =
    me?.admin === true
      ? composing
        ? // While arranging: a plus that opens a short menu, and the tick that
          // finishes. Adding is two decisions,
          // a module or a group, and only the first needs a picker.
          `<div class="add-wrap">
             <button class="icon-button" data-add-menu
                     title="${escapeAttr(i18n.t("landing.add"))}"
                     aria-label="${escapeAttr(i18n.t("landing.add"))}"
                     aria-haspopup="menu" aria-expanded="false">${icons.add(16)}</button>
             <div class="add-menu" role="menu" hidden>
               <button type="button" class="add-menu-item" role="menuitem" data-editor-add="module">
                 ${icons.module(14)}<span>${escapeHTML(i18n.t("landing.addModule"))}</span></button>
               <button type="button" class="add-menu-item" role="menuitem" data-editor-add="section">
                 ${icons.section(14)}<span>${escapeHTML(i18n.t("landing.addSection"))}</span></button>
             </div>
           </div>
           <button class="icon-button composing" data-edit-done
                   title="${escapeAttr(i18n.t("action.done"))}"
                   aria-label="${escapeAttr(i18n.t("action.done"))}">${icons.check(16)}</button>`
        : `<button class="icon-button${pencilOff ? " cannot" : ""}" data-edit-page
                   ${pencilOff ? "disabled" : ""}
                   title="${escapeAttr(i18n.t("landing.compose"))}"
                   aria-label="${escapeAttr(i18n.t("landing.compose"))}">${icons.edit(16)}</button>`
      : "";

  // The panel is somewhere to go, so it is a button. Leaving is NOT here: the
  // panel's own sidebar carries it, and a red control in the bar of every
  // public page is the one thing on that bar nobody came for.
  // The panel's own control, which opens it and closes it.
  //
  // A box whose side column fills while the thing is open, so the icon says which state you are in rather than what
  // clicking will do. Disabled while the front page is being arranged — one
  // mode at a time, and a control that does something else mid-gesture is a
  // control somebody hits by accident.
  const panelOff = composing || inReview;
  const panel = me
    ? `<button class="icon-button panel-toggle${panelOff ? " cannot" : ""}" data-panel-toggle
               ${panelOff ? "disabled" : ""}
               aria-pressed="${inPanel}"
               title="${escapeAttr(i18n.t("nav.panel"))}"
               aria-label="${escapeAttr(i18n.t("nav.panel"))}">
         <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
              aria-hidden="true">
           <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5" />
           <rect class="panel-indicator${inPanel ? " on" : ""}" x="15" y="3" width="6" height="18" />
           <path d="M15 3V21" stroke-width="1.5" />
         </svg>
         ${me.admin && updateFound?.available ? '<span class="notification-dot" aria-hidden="true"></span>' : ""}
       </button>`
    : "";

  /**
   * What is waiting, and the way into it.
   *
   * Shown to whoever may triage something — a collaborator on a repository,
   * the owner of an organisation, and the administrator, who may triage every
   * board. It once hung off memberships alone, so that the person who
   * moderates daily was not left out for not being the administrator — and
   * that left out the administrator instead, who holds no membership: the
   * screen that is now where every report is worked on had no door for them.
   *
   * Never hidden when the queue is empty. Hiding it when a feature is off
   * would be a decision of installation; a control that comes and goes with
   * the work is one nobody learns is there,
   * and it takes away the only way to see that you are finished.
   *
   * The count is the server's, already narrowed to the boards this account may
   * open — the page has no way to know which those are, and a number it worked
   * out itself would be a second opinion on a permission.
   */
  const canTriage = me?.admin === true || (me?.memberships?.length ?? 0) > 0;
  const waiting = (me?.pending?.reports ?? 0) + (me?.pending?.messages ?? 0);
  const review =
    me && canTriage
      ? // While the screen is open this is its way out, the way the status
        // icon closes a full-screen page: it goes back where you were.
        // Greyed while the front page is arranged, with no address to follow:
        // a link that only looks disabled still opens from the keyboard.
        //
        // Live inside the panel, the one departure from one mode at a time,
        // decided with the user: the reports are the team's daily
        // work and the panel is where the team spends the day, so the door
        // to them answers from there, leaving the panel as it opens.
        `<a class="review-pill${inReview ? " on" : ""}${waiting > 0 ? " has" : ""}${composing ? " cannot" : ""}"
             ${composing ? 'aria-disabled="true" tabindex="-1"' : `href="${escapeAttr(inReview ? reviewCameFrom : "/review")}"`} data-review
             title="${escapeAttr(i18n.t("review.title"))}"
             aria-label="${escapeAttr(i18n.t("review.title"))}">
           ${icons.queue(16)}${waiting > 0 ? `<b>${escapeHTML(text.number(waiting))}</b>` : ""}
         </a>`
      : "";

  // The queue first, then the page's own controls beside the panel's: editing
  // the front page and opening the panel are both about this installation, so
  // they sit together, and what is waiting stands a step apart from them.
  const account = me
    ? `${review}${compose}${panel}`
    : // Not on the sign-in page itself: a link to where you already are is the
      // third thing on that screen saying the same word.
      location.pathname === "/sign-in"
      ? ""
      : `<a class="button small" href="/sign-in">${escapeHTML(i18n.t("nav.signIn"))}</a>`;

  // The name the operator chose, on the public side too. Personalising an
  // installation and then seeing "LastHelp" on the page everybody else opens is
  // a setting that did not take.
  // The bar's contents share the measure of the page under it. Pinned to the
  // window's own edges, the brand floated a long way from the first word of the
  // page it names, which is most of what made these screens read as unaligned.
  nav.innerHTML = `<div class="nav-inner">
      <a class="brand" href="/">
        ${views.brandMark(instanceLogo)}
        <span>${escapeHTML(instanceName || i18n.t("app.name"))}</span>
      </a>
      <div class="nav-right">${account}</div>
    </div>`;

  nav.querySelector<HTMLButtonElement>("[data-edit-page]")?.addEventListener("click", () => void startEditing());
  nav.querySelector<HTMLButtonElement>("[data-edit-done]")?.addEventListener("click", () => void stopEditing());
  const adder = nav.querySelector<HTMLButtonElement>("[data-add-menu]");
  const menu = nav.querySelector<HTMLElement>(".add-menu");
  adder?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!menu) return;
    menu.hidden = !menu.hidden;
    adder.setAttribute("aria-expanded", String(!menu.hidden));
    if (!menu.hidden) {
      document.addEventListener(
        "click",
        () => {
          menu.hidden = true;
          adder.setAttribute("aria-expanded", "false");
        },
        { once: true },
      );
    }
  });
  nav.querySelectorAll<HTMLButtonElement>("[data-editor-add]").forEach((item) =>
    item.addEventListener("click", () => {
      if (menu) menu.hidden = true;
      editor?.addFromBar(item.dataset.editorAdd === "section" ? "section" : "module");
    }),
  );

  nav.querySelector<HTMLButtonElement>("[data-signout]")?.addEventListener("click", async () => {
    if (await signOut()) return;
    me = null;
    go("/");
  });
}

/**
 * The front page, and whether it is being arranged.
 *
 * Kept in module scope because editing is a mode the page is in, not a thing
 * one render knows about: what the editor changes has to survive a redraw.
 */
let landing: landingViews.LandingPage = { bands: [], settings: {} };
let landingContent: landingViews.LandingContent = {};
/** The project the visitor narrowed the front page to, or "". */
let landingProject = "";
let landingTallies: landingViews.LandingContext["tallies"] = {};
/** What the visitor did to a design since the page was read: the state it was left with, and the rows it had before. */
let landingStates: Record<string, string> = {};
let landingWhole: Record<string, landingViews.LandingReport[]> = {};
let landingOff: Record<string, MonthOff> = {};
const sheet = new LandingSheet({ get: (url) => api.get(url), text, project: () => landingProject });
let landingEditing = false;
let editor: LandingEditor | null = null;

/** Opens the editor on the front page. */
async function startEditing(): Promise<void> {
  if (editor || !root) return;
  landingEditing = true;
  document.body.classList.remove("admin-view");
  editor = new LandingEditor({
    root,
    text,
    instance: () => ({ name: instanceName, logo: instanceLogo }),
    report,
    toast: (message) => toast(message),
    toastError,
    renderNav,
  });
  try {
    await editor.start();
  } catch (err) {
    editor = null;
    landingEditing = false;
    report(err);
    await fetchLanding();
    drawLanding();
  }
}

/**
 * Leaves the editor. What was typed last is saved first, so the page drawn
 * afterwards is the one just edited — the same page visitors get.
 */
async function stopEditing(redraw = true): Promise<void> {
  const leaving = editor;
  editor = null;
  landingEditing = false;
  await leaving?.stop();
  // Read again even when going elsewhere: the next page ends with the foot that
  // may just have been edited.
  await fetchLanding();
  if (redraw) drawLanding();
}

/**
 * What this installation's front page is, and what goes in it.
 *
 * The published page for everybody; the draft, when there is one, for whoever
 * is arranging it. Failing softly: an unreachable page leaves the default
 * rather than an error, because this is the one screen a stranger sees first.
 */
async function fetchLanding(): Promise<void> {
  type Composed = landingViews.LandingPage & {
    content?: landingViews.LandingContent;
    tallies?: landingViews.LandingContext["tallies"];
    boards?: landingViews.LandingBoard[];
    project?: string;
  };
  // One project chosen on the page: the address says which, so it can be shared and Back undoes it.
  const only = location.pathname === "/" ? new URLSearchParams(location.search).get("project") : null;
  const composed = await api
    .get<Composed>(`/api/landing${only ? `?project=${encodeURIComponent(only)}` : ""}`)
    .catch((): Composed => ({ bands: [], settings: {} }));
  landing = { bands: composed.bands ?? [], settings: composed.settings ?? {} };
  landingContent = composed.content ?? {};
  landingProject = composed.project ?? "";
  landingTallies = composed.tallies ?? {};
  landingStates = {};
  landingWhole = {};
}

const landingContext = (): landingViews.LandingContext => ({
  instance: { name: instanceName, logo: instanceLogo },
  content: landingContent,
  tallies: landingTallies,
  states: landingStates,
  page: landing,
  editing: landingEditing,
  project: landingProject,
});

function drawLanding(): void {
  landingOff = {};
  show(landingViews.landingPage(landing, landingContext(), text));
  // The bar carries the control that turns arranging on and off, so it is
  // redrawn when that changes.
  renderNav();
  wireLandingSearch();
}

/**
 * The search on the front page: reports that already exist, as somebody types,
 * and always a last line to write a new one — so finding nothing is a step
 * forward rather than a dead end.
 *
 * Waits a moment after the last key rather than asking on every one, and drops
 * an answer that arrives after a newer question: typing fast must not end with
 * the results of three letters ago.
 */
function wireLandingSearch(): void {
  root?.querySelectorAll<HTMLFormElement>("[data-landing-search]").forEach((form) => {
    const input = form.querySelector<HTMLInputElement>("input[name=q]");
    const results = form.querySelector<HTMLElement>(".lp-results");
    if (!input || !results) return;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let asked = 0;

    const close = () => {
      results.hidden = true;
      results.innerHTML = "";
    };
    form.addEventListener("submit", (e) => e.preventDefault());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    input.addEventListener("input", () => {
      clearTimeout(waiting);
      const q = input.value.trim();
      if (q.length < 2) return close();
      waiting = setTimeout(async () => {
        const mine = ++asked;
        const found = await api
          .get<{ items: landingViews.LandingSearchHit[]; boards: landingViews.LandingBoard[] }>(
            `/api/search?q=${encodeURIComponent(q)}`,
          )
          .catch(() => null);
        if (mine !== asked) return;
        // A search that could not be made is not one that found nothing.
        if (!found) return close();
        results.innerHTML = landingViews.searchResults(found.items ?? [], found.boards ?? [], q, text);
        results.hidden = false;
      }, 250);
    });
    document.addEventListener("click", (e) => {
      if (!form.contains(e.target as Node)) close();
    });
  });
}

function drawFoot(html: string): void {
  if (foot) foot.innerHTML = html;
}

function show(html: string): void {
  document.body.classList.remove("admin-view");
  // And leaving it: the toggle has to stop saying the panel is open.
  renderNav();
  if (root) root.innerHTML = html;
  // The front page draws its own, inside its column.
  drawFoot(location.pathname === "/" ? "" : landingViews.pageFooter(landing.settings, { name: instanceName, logo: instanceLogo }, text));
  // Every password field on whatever was just drawn, rather than a toggle
  // written into the one form somebody asked about and missing from the rest.
  attachPasswordToggles(root);
}

/**
 * Draw a panel page inside the administration shell.
 *
 * The sidebar needs the organisations and, when you are inside one, its boards,
 * so this fetches them once for every panel page rather than each screen
 * building its own navigation and drifting from the others.
 */
async function showInShell(content: string, path: string): Promise<void> {
  const { organizations } = await api
    .get<{ organizations: OrganizationSummary[] }>("/api/orgs")
    .catch(() => ({ organizations: [] as OrganizationSummary[] }));

  const orgs: views.SideOrganization[] = organizations ?? [];
  const inside = orgs.find((o) => path.startsWith(`/panel/${o.slug}`) || path.startsWith(`/${o.slug}/`));
  if (inside) {
    const body = await api
      .get<{ repositories: RepositorySummary[] }>(`/api/orgs/${encodeURIComponent(inside.slug)}/repos`)
      .catch(() => ({ repositories: [] as RepositorySummary[] }));
    inside.repos = (body.repositories ?? []).map((r) => ({ slug: r.slug, name: r.name }));
  }

  // Where the phone's menu band was scrolled to, so drawing the next screen does not throw it back to
  // its start under the finger that just chose a place on it.
  const bandAt = root?.querySelector<HTMLElement>(".side-band")?.scrollLeft;
  drawFoot("");
  if (root) {
    root.innerHTML = views.adminShell(
      {
        path,
        organizations: orgs,
        who: me?.username ?? "",
        role: views.accountRole(me, text),
        isAdmin: me?.admin === true,
        onTeam: hasRole(),
        mayAddOrganization: me?.admin === true,
        avatar: me?.avatar,
        waiting: me?.pending,
        updateAvailable: updateFound?.available === true,
        content,
      },
      text,
    );
  }
  // Arriving at the panel, it comes in from the side the reading direction ends
  // on. Only on arrival: moving
  // between panel screens is not an arrival, and replaying it on every click
  // would be a shudder rather than an entrance.
  const arriving = !document.body.classList.contains("admin-view");
  document.body.classList.add("admin-view");
  renderNav();
  if (arriving) {
    const shell = root?.querySelector<HTMLElement>(".admin");
    shell?.classList.add("arriving");
    shell?.addEventListener("animationend", () => shell.classList.remove("arriving"), {
      once: true,
    });
  }
  attachPasswordToggles(root);
  if (root) paintTiles(root);
  wireShell();
  watchSideBand(bandAt);
}

/**
 * Says which way the menu band still has places, on a phone, so its edge can fade there and stop
 * pretending the list ends at the screen.
 *
 * Asked of the boxes rather than of scrollLeft, whose value at the far edge of a mirrored page differs
 * between engines; and of the far ends of the row rather than of the first and last link, which swap
 * sides when the page is mirrored. On a wide screen the band has no box and no style uses the classes.
 */
function watchSideBand(at?: number): void {
  const band = root?.querySelector<HTMLElement>(".side-band");
  if (!band) return;
  const update = () => {
    const links = band.querySelectorAll<HTMLElement>(".side-item");
    if (links.length === 0) return;
    const view = band.getBoundingClientRect();
    let left = Infinity;
    let right = -Infinity;
    links.forEach((link) => {
      const box = link.getBoundingClientRect();
      left = Math.min(left, box.left);
      right = Math.max(right, box.right);
    });
    // A pixel of slack: rounding alone should not draw a fade over nothing.
    band.classList.toggle("side-band--fade-left", left < view.left - 1);
    band.classList.toggle("side-band--fade-right", right > view.right + 1);
  };
  band.addEventListener("scroll", update, { passive: true });
  // Only on a phone, where the band scrolls; on a wide screen the column already shows every place.
  if (getComputedStyle(band).display !== "contents") {
    // The band stays where it was: the value is put back as it was read from the same kind of box, so
    // its sign on a mirrored page is whatever this engine uses and needs no reading.
    if (at !== undefined) band.scrollLeft = at;
    // And the screen you are on is somewhere in view. A link just tapped always is, even half under
    // the edge, so the band does not move then; it moves only when the place is wholly out of sight —
    // on arriving, or reached some other way than by its link.
    const here = band.querySelector<HTMLElement>('[aria-current="page"]');
    if (here) {
      const box = here.getBoundingClientRect();
      const view = band.getBoundingClientRect();
      if (box.right <= view.left || box.left >= view.right) here.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  // Fonts and the picture land after the first paint and move the ends.
  requestAnimationFrame(update);
  setTimeout(update, 300);
}

/**
 * The name, the mark and the colour this installation wears.
 *
 * Read once and kept: it is on every screen, public and private, and asking on
 * every navigation would be a request for three strings that change about once
 * in the life of an install.
 */
let instanceLoaded = false;

async function loadInstance(): Promise<void> {
  if (instanceLoaded) return;
  instanceLoaded = true;
  const instance = await api
    .get<{ name: string; logo: string; accent: string; foot?: landingViews.LandingPage["settings"] }>("/api/instance")
    .catch(() => null);
  if (!instance) return;
  // The foot every page outside the front one ends with comes along.
  landing = { ...landing, settings: instance.foot ?? {} };
  instanceName = instance.name;
  instanceLogo = instance.logo;
  instanceAccent = instance.accent;
  applyAccent(instanceAccent);
}

/**
 * Ends the session. Behind a proxy that signs people in, the server answers with the proxy's own
 * sign-out, which the page goes on to — signing out here alone would be undone by the next request —
 * and says so, so the caller does not draw a screen that is about to be left.
 */
async function signOut(): Promise<boolean> {
  // What this browser holds of the account goes with the session.
  await leavePush().catch(() => undefined);
  pushResynced = null;
  takeDraft();
  const answer = await api.del<{ logout_url?: string } | undefined>("/api/session").catch(() => undefined);
  const next = answer?.logout_url;
  if (next && /^https?:\/\//i.test(next)) {
    window.location.href = next;
    return true;
  }
  return false;
}

/** The controls that live in the shell rather than in any one screen. */
function wireShell(): void {
  root?.querySelector<HTMLButtonElement>(".side [data-signout]")?.addEventListener("click", async () => {
    if (await signOut()) return;
    me = null;
    instanceName = "";
    go("/");
  });
}

/**
 * A chosen image, scaled and encoded into something that fits in a row.
 *
 * It used to measure the file and refuse it, which failed twice over: no
 * photograph a phone takes is under the limit, and the number it compared was
 * the file's while the server bounds the data URL — about a third longer — so a
 * file that passed here could still be refused there.
 */
async function readAsDataURL(file: File | undefined, fit?: Fit): Promise<string | null> {
  if (!file) return null;
  try {
    // Scaled and re-encoded rather than measured and refused. Every photograph
    // a phone takes is over the limit, and telling the person setting up a
    // server to go and find a smaller picture is not a feature.
    return await shrink(file, fit);
  } catch (err) {
    // A file this browser cannot decode — an HEIC from an iPhone, say — is not
    // a file that is too large, and saying so sends somebody off to shrink an
    // image that was never the problem.
    showFormError(new ApiError(400, err instanceof TooLarge ? "error.image_too_big" : "error.image_unreadable"));
    return null;
  }
}

/**
 * A repository's icon, chosen in whichever form is on the page — the one that
 * creates a repository or the one that edits it. The picture goes into the
 * form's hidden `icon` field and the preview changes in place; the form then
 * sends it with the rest. Until an icon is chosen the preview is the initials
 * of the name being typed, which is what the repository will show.
 */
function wireIconPicker(changed?: (icon: string) => void): void {
  for (const button of root?.querySelectorAll<HTMLButtonElement>("[data-pick-icon]") ?? []) {
    const box = button.closest(".icon-field");
    const form = button.closest("form");
    const file = box?.querySelector<HTMLInputElement>("[data-icon-file]");
    const value = box?.querySelector<HTMLInputElement>('input[name="icon"]');
    const clear = box?.querySelector<HTMLButtonElement>("[data-clear-icon]");
    const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
    const paint = (icon: string) => {
      if (value) value.value = icon;
      if (clear) clear.hidden = icon === "";
      const preview = button.querySelector(".icon-preview");
      if (preview) preview.outerHTML = views.markOf(name?.value.trim() || "?", icon, "card-mark icon-preview");
      changed?.(icon);
    };
    button.addEventListener("click", () => file?.click());
    file?.addEventListener("change", async () => {
      const picked = await readAsDataURL(file.files?.[0], ICON);
      file.value = "";
      if (picked !== null) paint(picked);
    });
    clear?.addEventListener("click", () => paint(""));
    name?.addEventListener("input", () => {
      if (!value?.value) paint("");
    });
  }
}

/** The choices a project form holds: a checkbox counts while it is ticked and not switched off by another. */
function optionsIn(form: HTMLElement): ProjectOptions {
  const out = { ...defaultOptions() };
  for (const box of form.querySelectorAll<HTMLInputElement>("input[data-option]")) {
    out[box.dataset.option as OptionKey] = box.checked && !box.disabled;
  }
  return normalize(out);
}

/** What creating a project sends: who it is, its choices, and whether it starts on the server's channel. */
function newProjectBody(data: FormData): Record<string, unknown> {
  const form = root?.querySelector<HTMLFormElement>("form.repo-form, form.setup-repository");
  return {
    name: String(data.get("name") ?? ""),
    slug: String(data.get("slug") ?? ""),
    forge_repo: String(data.get("forge_repo") ?? ""),
    icon: String(data.get("icon") ?? ""),
    channel: data.get("channel") === "none" ? "none" : "server",
    ...toRequest(form ? optionsIn(form) : defaultOptions()),
  };
}

/**
 * A project's choices, kept in step as they change: a use sets the reports
 * group, a box switches off the ones that depend on it, and the cards and the
 * summary say what it now comes to. Only the cards, the boxes' states and the
 * summary are repainted — never the fields, so nothing typed is lost.
 */
function wireProjectOptions(serverChannel?: { configured: boolean }): void {
  for (const box of root?.querySelectorAll<HTMLElement>("[data-project-options]") ?? []) {
    const custom = box.querySelector<HTMLDetailsElement>("[data-custom]");
    let chosen: ReturnType<typeof presetOf> = presetOf(optionsIn(box));

    const paint = (o: ProjectOptions) => {
      for (const input of box.querySelectorAll<HTMLInputElement>("input[data-option]")) {
        const key = input.dataset.option as OptionKey;
        const row = input.closest(".po-opt");
        const blocked = isBlocked(o, key);
        input.disabled = blocked;
        input.checked = o[key];
        row?.classList.toggle("is-blocked", blocked);
      }
      const presets = box.querySelector("[data-presets]");
      if (presets) presets.innerHTML = views.projectPresets(text, chosen);
      const channelSelect = box.querySelector<HTMLSelectElement>("[data-channel]");
      const channel = box.dataset.mode === "create" && serverChannel?.configured
        ? { server: channelSelect?.value !== "none" }
        : undefined;
      const summary = box.querySelector("[data-summary]");
      if (summary) summary.innerHTML = views.projectSummary(text, o, channel);
    };

    box.addEventListener("click", (event) => {
      const card = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-preset]");
      if (!card) return;
      const id = card.dataset.preset ?? "";
      if (id === "custom") {
        chosen = "custom";
        if (custom) custom.open = true;
        paint(optionsIn(box));
        box.querySelector<HTMLInputElement>("input[data-option]:not(:disabled)")?.focus();
        return;
      }
      const o = applyPreset(optionsIn(box), id as PresetId);
      chosen = presetOf(o);
      paint(o);
      box.querySelector<HTMLButtonElement>(`[data-preset="${id}"]`)?.focus();
    });
    box.addEventListener("change", (event) => {
      const target = event.target as HTMLElement;
      if (target instanceof HTMLInputElement && target.dataset.option) {
        const o = optionsIn(box);
        chosen = presetOf(o);
        paint(o);
      } else if (target.matches("[data-channel]")) {
        paint(optionsIn(box));
      }
    });
  }
}

/**
 * The modal plumbing, in one place.
 *
 * <dialog> already does the hard parts — focus, Escape, inert background — so
 * this is only opening, closing and the submit. Every screen wiring its own
 * would be four copies of the same three listeners, and the fourth would be the
 * one that forgot to close on cancel.
 */
/**
 * The accent an operator chose, as a variable on the root.
 *
 * A style attribute rather than a stylesheet, because the value comes from the
 * database and a stylesheet with a hole in it needs a nonce, a request and a
 * cache story. The server only ever stores six hex digits, which is why this
 * can be written into a property at all.
 */
function applyAccent(accent: string): void {
  // Written as a rule rather than onto the element: the page is served under a
  // policy with no 'unsafe-inline' in style-src, and setting a property on
  // documentElement.style is an inline style as far as the browser is
  // concerned. A rule in the sheet this document adopted is not.
  if (!accent) {
    setRule("accent");
    return;
  }
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(accent.slice(at, at + 2), 16));
  setRule(
    "accent",
    `:root { --accent: ${accent}; --accent-rgb: ${r}, ${g}, ${b}; --accent-alt: ${accent}; }`,
  );
}

function openModal(id: string): void {
  const dialog = root?.querySelector<HTMLDialogElement>("#" + id);
  // Not the reason it was refused last time.
  dialog?.querySelectorAll<HTMLElement>(".form-error").forEach((line) => (line.hidden = true));
  dialog?.showModal();
}

/**
 * Opening and closing a dialog, wired once for the whole product.
 *
 * It used to be a function each screen called after drawing itself, and the
 * comment on it said screens had forgotten before. One did again: the front
 * page never called it, so a module's settings had a cross and a cancel that
 * did nothing and the only way out was the keyboard.
 *
 * Delegated from the document instead, so there is nothing left to forget. It
 * is attached once, not per draw, or every redraw would stack another copy and
 * a single click would close the dialog as many times as the page had been
 * drawn.
 */
/**
 * The one control that opens the panel and closes it.
 *
 * Delegated, because the bar is redrawn whenever what it shows changes and a
 * listener bound to the button it drew would be listening to a button that is
 * no longer there.
 *
 * Closing plays the arrival backwards before leaving, so the panel goes out the
 * side it came in from rather than blinking away.
 */
function wirePanelToggle(): void {
  document.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement | null)?.closest("[data-panel-toggle]");
    if (!button) return;

    if (!document.body.classList.contains("admin-view")) {
      go("/panel");
      return;
    }

    const shell = root?.querySelector<HTMLElement>(".admin");
    if (!shell) {
      go("/");
      return;
    }
    shell.classList.add("leaving");
    shell.addEventListener("animationend", () => go("/"), { once: true });
    // And if the animation is off — somebody asked for less motion — the click
    // still has to go somewhere.
    setTimeout(() => {
      if (document.body.classList.contains("admin-view")) go("/");
    }, 400);
  });
}

function wireDialogs(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;

    const opener = target?.closest<HTMLElement>("[data-open-modal]");
    if (opener) {
      openModal(opener.dataset.openModal ?? "");
      return;
    }

    // closest, not the target itself: these buttons carry an icon, and a click
    // lands on the svg inside them.
    const closer = target?.closest<HTMLElement>("[data-close]");
    if (closer) closer.closest("dialog")?.close();
  });
}

/**
 * Submit handling for a form, whether it is in a modal or on the page.
 *
 * A form in a dialog is not left to the browser, which closes it on submit: it
 * closes once the work is done, and stays open with the reason and what was
 * typed when the server refuses.
 */
function onSubmit(selector: string, handler: (data: FormData) => Promise<void>): void {
  root?.querySelector<HTMLFormElement>(selector)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    // One at a time: the dialog is still there to be pressed again.
    if (form.dataset.busy) return;
    form.dataset.busy = "true";
    const data = new FormData(form);
    const dialog = form.closest("dialog");
    const line = form.querySelector<HTMLParagraphElement>(".form-error");
    if (line) line.hidden = true;
    try {
      await handler(data);
      if (dialog?.open) dialog.close();
    } catch (err) {
      // Leaving the question for the password is not something that went wrong.
      if (!(err instanceof ApiError && err.key === "error.password_required")) showFormError(err, form);
    } finally {
      delete form.dataset.busy;
    }
  });
}

/**
 * What this account may do here, asked of its memberships rather than of a flag.
 *
 * The screens used to check `admin`, which is stricter than the rules: an owner
 * may create repositories in their organisation, rename it and store its token,
 * and the panel offered none of it. A screen that hides what the server would
 * allow is as wrong as one that offers what it would refuse — the difference is
 * only which of the two you find out about.
 */
function ownsOrganization(slug: string): boolean {
  if (me?.admin === true) return true;
  return (me?.memberships ?? []).some(
    (m) => m.role === "owner" && m.scope === "org" && m.organization === slug,
  );
}

/** Ending an organisation is the server's, not its owner's. */
function isAdministrator(): boolean {
  return me?.admin === true;
}

/**
 * A screen only the administrator is offered: signed in, and an administrator,
 * or sent back to the overview.
 *
 * The server refuses the data on these screens to anybody else, so nothing
 * leaks without this. What it stops is the screen drawing itself anyway from
 * a refusal: a collaborator who typed /panel/about saw a version of "—" and
 * "Could not reach the release server", which was false — it was reached, and
 * said no. The menu does not offer these screens; the address should not
 * either.
 */
async function requireAdministrator(): Promise<boolean> {
  if (!(await requirePanel())) return false;
  if (isAdministrator()) return true;
  go("/panel");
  return false;
}

/** The same, for what belongs to whoever owns one organisation. */
async function requireOwner(orgSlug: string): Promise<boolean> {
  if (!(await requirePanel())) return false;
  if (ownsOrganization(orgSlug)) return true;
  go(`/panel/${encodeURIComponent(orgSlug)}`);
  return false;
}

/** Signed in, or sent to the door. Every panel screen starts here. */
async function requirePanel(): Promise<boolean> {
  me = await api.get<Me>("/api/me").catch(() => null);
  if (!me) {
    go("/sign-in");
    return false;
  }
  void resyncOnce();
  return true;
}

/**
 * Once per load, and not worth telling anybody if it fails: it runs again the next time the panel opens.
 * What asks for it gets the same answer back, so a screen that needs the list of devices to be right can wait.
 */
function resyncOnce(): Promise<void> {
  pushResynced ??= resyncPush().catch(() => undefined);
  return pushResynced;
}

/** Whether this account is on a team anywhere: the administrator, or somebody who was given a role. */
function hasRole(): boolean {
  return me?.admin === true || (me?.memberships ?? []).length > 0;
}

async function showProfile(): Promise<void> {
  if (!(await requirePanel())) return;
  // Where this account is signed in: left out of the page, not an error on it, when it cannot be read.
  const sessions = await api
    .get<{ sessions: views.SessionRow[] }>("/api/sessions")
    .then((r) => r.sessions)
    .catch(() => null);
  // The second step, left out the same way when it cannot be read.
  const twoStep = await api
    .get<{ enabled: boolean; recovery_left: number }>("/api/me/two-step")
    .then((r): views.TwoStepView => ({ ...views.twoStepIdle, enabled: !!r.enabled, recoveryLeft: r.recovery_left || 0 }))
    .catch(() => null);
  const passkeys = await loadPasskeys();
  await showInShell(
    views.profileScreen(
      { username: me?.username ?? "", avatar: me?.avatar, role: views.accountRole(me, text) },
      text,
      sessions,
      twoStep,
      passkeys,
    ),
    "/panel/account",
  );
  const redrawSessions = wireSessions();
  if (twoStep) wireTwoStep(twoStep, redrawSessions);
  if (passkeys) wirePasskeys();

  // The picture, which is read in the browser and sent as a data URL. A file
  // upload would need a store, a route to serve it from and a second thing to
  // back up; one small image belongs in the row beside the name.
  const avatarFile = root?.querySelector<HTMLInputElement>("#avatar-file");
  root?.querySelector<HTMLButtonElement>("[data-pick-avatar]")?.addEventListener("click", () => avatarFile?.click());
  avatarFile?.addEventListener("change", async () => {
    const picture = await readAsDataURL(avatarFile.files?.[0]);
    if (picture === null) return;
    try {
      await api.post("/api/me/avatar", { avatar: picture });
      me = null;
      await render();
    } catch (err) {
      showFormError(err);
    }
  });
  root?.querySelector<HTMLButtonElement>("[data-clear-avatar]")?.addEventListener("click", async () => {
    await api.post("/api/me/avatar", { avatar: "" }).catch(() => undefined);
    me = null;
    await render();
  });

  root?.querySelector<HTMLFormElement>("form.profile-name")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget as HTMLFormElement);
    try {
      await api.post("/api/me/profile", { username: String(data.get("username") ?? "") });
      await render();
    } catch (err) {
      showFormError(err);
    }
  });

  root?.querySelector<HTMLFormElement>("form.profile-password")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const next = String(data.get("new") ?? "");
    if (next !== String(data.get("again") ?? "")) {
      showFormError(new ApiError(400, "error.password_mismatch"));
      return;
    }
    try {
      await api.post("/api/me/password", { current: String(data.get("current") ?? ""), new: next });
      await render();
    } catch (err) {
      showFormError(err);
    }
  });
}

/** The account's passkeys, and whether this page may make one: the server says for the address, the browser for itself. */
async function loadPasskeys(): Promise<views.PasskeysView | null> {
  return api
    .get<{ available: boolean; passkeys: views.PasskeyRow[] }>("/api/me/passkeys")
    .then((r) => ({ canAdd: !!r.available && passkeysSupported(window), items: r.passkeys ?? [] }))
    .catch(() => null);
}

/** Adding a passkey on this device and removing one, drawn again in place from the server's list. */
/** Draws a settings page again inside the element it already has, so the listeners on it stay. */
function redrawPage(host: HTMLElement, html: string): void {
  const next = document.createElement("template");
  next.innerHTML = html.trim();
  host.replaceChildren(...(next.content.firstElementChild?.childNodes ?? []));
  paintTiles(host);
}

function wirePasskeys(): void {
  const host = root?.querySelector<HTMLElement>("[data-passkeys-host]");
  if (!host) return;
  const redraw = async () => {
    const view = await loadPasskeys();
    if (view) redrawPage(host, views.passkeyRows(view, text));
  };
  host.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-add-passkey]")) {
      try {
        const options = creationOptionsFromServer(await api.post<Record<string, unknown>>("/api/me/passkeys/register/begin", {}));
        let credential: PublicKeyCredential | null;
        try {
          credential = (await navigator.credentials.create({
            publicKey: options as unknown as PublicKeyCredentialCreationOptions,
          })) as PublicKeyCredential | null;
        } catch (err) {
          const name = (err as { name?: string } | null)?.name;
          if (name === "NotAllowedError" || name === "AbortError") return;
          if (name === "InvalidStateError") return toastError(i18n.t("passkey.deviceHasOne"));
          throw err;
        }
        if (!credential) return;
        const res = credential.response as AuthenticatorAttestationResponse;
        await api.post(
          "/api/me/passkeys/register/finish",
          attestationToFinishBody(defaultPasskeyName(navigator.userAgent), {
            clientDataJSON: res.clientDataJSON,
            attestationObject: res.attestationObject,
          }),
        );
        toast(i18n.t("passkey.created"));
      } catch (err) {
        toastError(i18n.t(err instanceof ApiError ? err.key : "error.passkey_refused"));
      }
      await redraw();
      return;
    }
    const remove = target.closest<HTMLElement>("[data-remove-passkey]");
    if (remove) {
      const name = remove.dataset.name ?? "";
      if (!(await askConfirm(i18n.t("passkey.remove"), i18n.t("passkey.removeConfirm", { name })))) return;
      try {
        await api.del(`/api/me/passkeys/${remove.dataset.removePasskey}`);
        toast(i18n.t("passkey.removed"));
      } catch (err) {
        toastError(i18n.t(err instanceof ApiError ? err.key : "error.internal"));
      }
      await redraw();
    }
  });
}

/**
 * The second step's card: turning it on (QR, key, the code that confirms it), the recovery codes shown
 * once, new ones and turning it off with the password. The card is drawn again in place for each step;
 * a failure says why on the card or in the password dialog and leaves the step where it was.
 */
function wireTwoStep(initial: views.TwoStepView, redrawSessions: () => Promise<void>): void {
  const host = root?.querySelector<HTMLElement>("[data-two-step-host]");
  const dialog = root?.querySelector<HTMLDialogElement>("#two-step-password");
  const passwordForm = dialog?.querySelector<HTMLFormElement>("form.two-step-password");
  if (!host || !dialog || !passwordForm) return;
  let view = initial;
  let pending: "off" | "new-codes" = "off";

  const draw = () => {
    redrawPage(host, views.twoStepRows(view, text));
  };
  const fail = (err: unknown) => {
    const line = host.querySelector<HTMLParagraphElement>(".form-error");
    const message = i18n.t(err instanceof ApiError ? err.key : "error.internal");
    if (line) {
      line.textContent = message;
      line.hidden = false;
    } else toastError(message);
  };
  // No clipboard on a plain-HTTP address: what was to be copied is selected instead, for the person to copy.
  const copy = async (value: string, shown: Element | null) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(i18n.t("twoStep.copied"));
    } catch {
      if (!shown) return;
      const range = document.createRange();
      range.selectNodeContents(shown);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };
  const askPassword = (what: "off" | "new-codes") => {
    pending = what;
    const words = what === "off"
      ? { title: "twoStep.turnOff", lead: "twoStep.turnOffMessage" }
      : { title: "twoStep.newCodes", lead: "twoStep.newCodesMessage" };
    const set = (selector: string, key: string) => {
      const el = dialog.querySelector<HTMLElement>(selector);
      if (el) el.textContent = i18n.t(key);
    };
    set(".modal-head h2", words.title);
    set(".lead", words.lead);
    set("button[type=submit]", words.title);
    dialog.querySelector<HTMLButtonElement>("button[type=submit]")?.classList.toggle("danger", what === "off");
    dialog.querySelector<HTMLButtonElement>("button[type=submit]")?.classList.toggle("primary", what !== "off");
    passwordForm.reset();
    const line = passwordForm.querySelector<HTMLParagraphElement>(".form-error");
    if (line) line.hidden = true;
    dialog.showModal();
    passwordForm.querySelector<HTMLInputElement>("#two-step-current")?.focus();
  };

  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const current = String(new FormData(passwordForm).get("current") ?? "");
    try {
      if (pending === "off") {
        await api.post("/api/me/two-step/disable", { current });
        view = { ...views.twoStepIdle };
        toast(i18n.t("twoStep.turnedOff"));
      } else {
        const r = await api.post<{ recovery_codes: string[] }>("/api/me/two-step/recovery-codes", { current });
        view = { ...view, recoveryLeft: r.recovery_codes.length, step: "codes", codes: r.recovery_codes };
      }
      dialog.close();
      draw();
    } catch (err) {
      const line = passwordForm.querySelector<HTMLParagraphElement>(".form-error");
      if (line) {
        line.textContent = i18n.t(err instanceof ApiError ? err.key : "error.internal");
        line.hidden = false;
      }
    }
  });

  host.addEventListener("click", async (event) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>("[data-two-step]")?.dataset.twoStep;
    switch (action) {
      case "start":
        try {
          const r = await api.post<{ secret: string; uri: string }>("/api/me/two-step/setup", {});
          view = { ...view, step: "setup", secret: r.secret, qr: qrSvg(qrMatrix(r.uri), { size: 200 }) };
          draw();
          host.querySelector<HTMLInputElement>("#two-step-code")?.focus();
        } catch (err) {
          fail(err);
        }
        break;
      case "copy-key":
        await copy(view.secret, host.querySelector(".two-step-secret"));
        break;
      case "confirm": {
        const input = host.querySelector<HTMLInputElement>("#two-step-code");
        const code = normalizeCode(input?.value ?? "");
        if (!code) return input?.focus();
        try {
          const r = await api.post<{ recovery_codes: string[]; closed: number }>("/api/me/two-step/enable", { code });
          view = { enabled: true, recoveryLeft: r.recovery_codes.length, step: "codes", codes: r.recovery_codes, secret: "", qr: "" };
          draw();
          if (r.closed > 0) {
            await redrawSessions().catch(() => undefined);
            toast(i18n.t("sessions.closedOthers"));
          }
        } catch (err) {
          fail(err);
          input?.focus();
        }
        break;
      }
      case "cancel":
        view = { ...view, step: "state", secret: "", qr: "" };
        draw();
        break;
      case "copy-codes":
        await copy(recoveryCodesText(view.codes), host.querySelector(".two-step-codes"));
        break;
      case "download-codes": {
        const url = URL.createObjectURL(new Blob([recoveryCodesText(view.codes)], { type: "text/plain" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "lasthelp-recovery-codes.txt";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        break;
      }
      case "done":
        view = { ...view, step: "state", codes: [] };
        draw();
        break;
      case "new-codes":
      case "off":
        askPassword(action);
        break;
    }
  });
  // Enter in the code field confirms, as the button does.
  host.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).id !== "two-step-code" || !isEnter(event)) return;
    event.preventDefault();
    host.querySelector<HTMLButtonElement>("[data-two-step=confirm]")?.click();
  });
}

/**
 * Signing out one of this account's other browsers, or all of them, from the sessions dialog. The
 * dialog stays open and is drawn again from the server's answer, with the count on the card and on
 * the dialog's head, so what is left is what the list shows.
 */
function wireSessions(): () => Promise<void> {
  const body = root?.querySelector<HTMLElement>("[data-sessions-host]");
  if (!body) return async () => undefined;
  const fail = (err: unknown) => {
    const line = body.querySelector<HTMLParagraphElement>("[data-sessions-error]");
    if (!line) return;
    line.textContent = i18n.t(err instanceof ApiError ? err.key : "error.internal");
    line.hidden = false;
  };
  const redraw = async () => {
    const { sessions } = await api.get<{ sessions: views.SessionRow[] }>("/api/sessions");
    redrawPage(body, views.sessionRows(sessions, text));
    // The head counts them too.
    const line = root?.querySelector<HTMLElement>(".set-head__text p span");
    const count = i18n.t("sessions.count", { count: i18n.number(sessions.length) });
    if (line) line.textContent = [views.accountRole(me, text), count].filter(Boolean).join(" · ");
  };
  // One listener on the dialog's body, so a list drawn again needs no wiring of its own.
  body.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement | null;
    const one = target?.closest<HTMLButtonElement>("[data-session-close]");
    const all = target?.closest<HTMLButtonElement>("[data-sessions-close-others]");
    if (!one && !all) return;
    try {
      if (one) {
        const device = one.dataset.device ?? "";
        if (!(await askConfirm(i18n.t("sessions.close"), i18n.t("sessions.closeOneConfirm", { device })))) return;
        await api.del(`/api/sessions/${encodeURIComponent(one.dataset.sessionClose ?? "")}`);
        await redraw();
        toast(i18n.t("sessions.closed"));
      } else {
        if (!(await askConfirm(i18n.t("sessions.closeOthers"), i18n.t("sessions.closeOthersConfirm")))) return;
        await api.post("/api/sessions/close-others", {});
        await redraw();
        toast(i18n.t("sessions.closedOthers"));
      }
    } catch (err) {
      fail(err);
    }
  });
  return redraw;
}

async function showAppearance(): Promise<void> {
  if (!(await requirePanel())) return;
  await showInShell(
    views.appearanceScreen(
      availableLocales.map((l) => ({ code: l.code, name: `${l.flag} ${l.name}` })),
      i18n.current,
      currentTheme(),
      text,
    ),
    "/panel/appearance",
  );

  root?.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach((button) =>
    button.addEventListener("click", () => {
      applyTheme((button.dataset.themeChoice ?? "system") as Theme);
      void render();
    }),
  );
  root?.querySelector<HTMLSelectElement>("#appearance-language")?.addEventListener("change", (e) => {
    const code = (e.target as HTMLSelectElement).value;
    void i18n.setLanguage(code).then(async () => {
      // On the account as well as in this browser, so it is there on the next
      // machine. Failing quietly: the language has already changed on screen,
      // and a toast about a preference nobody asked to save would be noise.
      if (me) await api.post("/api/me/language", { language: code }).catch(() => undefined);
      await render();
    });
  });
}

async function showPeople(personId?: number): Promise<void> {
  if (!(await requireAdministrator())) return;
  // What cannot be read fails the page: an empty list here would read as a fact.
  const body = await api.get<{ people: views.Person[] }>("/api/people");

  // Every place a role can be granted in, named the way the rest of the API
  // names them. Fetched once for the screen rather than per person.
  const { organizations } = await api.get<{ organizations: OrganizationSummary[] }>("/api/orgs");
  const places: { organization: string; repository?: string; label: string }[] = [];
  for (const org of organizations ?? []) {
    places.push({ organization: org.slug, label: org.name });
    const repos = await api.get<{ repositories: RepositorySummary[] }>(`/api/orgs/${encodeURIComponent(org.slug)}/repos`);
    for (const repo of repos.repositories ?? []) {
      places.push({ organization: org.slug, repository: repo.slug, label: `${org.name} / ${repo.name}` });
    }
  }

  const people = body.people ?? [];
  if (personId !== undefined) return showPerson(people.find((p) => p.id === personId), places);
  await showInShell(
    views.peopleScreen(
      people,
      availableLocales.map((l) => [l.code, `${l.flag} ${l.name}`]),
      text,
      me?.username ?? "",
    ),
    "/panel/people",
  );
  onSubmit("form.person-form", async (data) => {
    await api.post("/api/people", {
      username: String(data.get("username") ?? ""),
      password: String(data.get("password") ?? ""),
      language: String(data.get("language") ?? ""),
    });
    toast(i18n.t("toast.personAdded"));
    await render();
  });
}

/** One account's own page. An address for an account that is gone leads back to the list. */
async function showPerson(
  person: views.Person | undefined,
  places: { organization: string; repository?: string; label: string }[],
): Promise<void> {
  if (!person) return go("/panel/people");
  await showInShell(views.personScreen(person, places, text), "/panel/people");

  root?.querySelector<HTMLButtonElement>("[data-remove-two-step]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("twoStep.adminRemove"), i18n.t("twoStep.adminRemoveConfirm", { name: person.username })))) return;
    try {
      await api.del(`/api/people/${person.id}/two-step`);
      toast(i18n.t("twoStep.adminRemoved"));
      await render();
    } catch (err) {
      toastError(i18n.t(err instanceof ApiError ? err.key : "error.internal"));
    }
  });
  onSubmit("form.person-edit-form", async (data) => {
    const payload: Record<string, string> = {};
    const name = String(data.get("username") ?? "");
    const pass = String(data.get("password") ?? "");
    if (name && name !== person.username) payload.username = name;
    if (pass) payload.password = pass;
    if (Object.keys(payload).length === 0) return;
    await api.patch(`/api/people/${person.id}`, payload);
    toast(i18n.t("toast.saved"));
    await render();
  });

  root?.querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((button) =>
    button.addEventListener("click", async () => {
      try {
        await api.post(`/api/people/${person.id}/grants`, {
          organization: button.dataset.organization ?? "",
          repository: button.dataset.repository ?? "",
          role: "",
        });
        await render();
      } catch (err) {
        showFormError(err);
      }
    }),
  );
  onSubmit("form.person-roles-form", async (data) => {
    const [organization, repository] = String(data.get("where") ?? "").split("/");
    await api.post(`/api/people/${person.id}/grants`, {
      organization: organization ?? "",
      repository: repository ?? "",
      role: String(data.get("role") ?? ""),
    });
    await render();
  });

  root?.querySelector<HTMLButtonElement>("[data-delete-person]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("people.delete"), i18n.t("people.confirmDelete", { name: person.username })))) return;
    try {
      await api.del(`/api/people/${person.id}`);
      go("/panel/people");
    } catch (err) {
      showFormError(err);
    }
  });
}

/** What a protected copy starts with. */
const SEALED = "LASTHELP-SEALED";

async function showBackups(): Promise<void> {
  if (!(await requireAdministrator())) return;
  const facts = await api.get<views.ServerFacts>("/api/server").catch(() => ({}) as views.ServerFacts);
  await showInShell(views.backupScreen(text, facts), "/panel/backups");

  const create = root?.querySelector<HTMLFormElement>("form.backup-create");
  create?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(create);
    const password = String(data.get("password") ?? "");
    if (password !== String(data.get("again") ?? "")) {
      showFormError(new ApiError(400, "error.password_mismatch"), create);
      return;
    }
    try {
      const { blob, name } = await api.download("/api/backup", { password }, String(data.get("own") ?? ""));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      create.reset();
      const line = create.querySelector<HTMLParagraphElement>(".form-error");
      if (line) line.hidden = true;
    } catch (err) {
      showFormError(err, create);
    }
  });

  const file = root?.querySelector<HTMLInputElement>("#restore-file");
  const form = root?.querySelector<HTMLFormElement>("form.backup-restore");
  const note = root?.querySelector<HTMLParagraphElement>(".restore-note");
  root?.querySelectorAll<HTMLButtonElement>("[data-pick-restore]").forEach((b) => b.addEventListener("click", () => file?.click()));

  file?.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    if (!chosen || !form) return;
    const sealed = (await chosen.slice(0, SEALED.length).text()) === SEALED;
    form.reset();
    form.querySelector<HTMLElement>(".set-row__text b")!.textContent = chosen.name;
    const size = i18n.bytes(chosen.size);
    form.querySelector<HTMLElement>(".set-row__text span")!.textContent = sealed
      ? i18n.t("backups.protected", { size })
      : size;
    form.querySelector<HTMLElement>(".restore-copy")!.hidden = !sealed;
    form.querySelector<HTMLParagraphElement>(".form-error")!.hidden = true;
    form.hidden = false;
    root?.querySelector<HTMLElement>(".restore-empty")?.setAttribute("hidden", "");
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const chosen = file?.files?.[0];
    if (!chosen) return;
    // Asked in words as well: this replaces every report anybody has written
    // since the copy was made, and there is no undo that is not another restore.
    if (!(await askConfirm(i18n.t("backups.restore"), i18n.t("backups.confirmRestore", { file: chosen.name })))) return;

    const data = new FormData(form);
    form.querySelector<HTMLParagraphElement>(".form-error")!.hidden = true;
    const upload = new FormData();
    upload.set("backup", chosen);
    upload.set("password", String(data.get("password") ?? ""));
    if (note) {
      note.textContent = i18n.t("backups.restoring");
      note.hidden = false;
    }
    try {
      const done = await api.upload<{ kept: string }>("/api/restore", upload, String(data.get("own") ?? ""));
      // This one keeps its line as well as toasting: it ends with "restart the
      // server", which is an instruction, and an instruction that flies away
      // after three seconds is one somebody will ask for again.
      if (note) note.textContent = i18n.t("backups.restored", { kept: done.kept });
      form.reset();
      form.hidden = true;
      if (file) file.value = "";
      root?.querySelector<HTMLElement>(".restore-empty")?.removeAttribute("hidden");
      toast(i18n.t("toast.restored"));
    } catch (err) {
      if (note) note.hidden = true;
      showFormError(err, form);
    }
  });
}

async function showAbout(): Promise<void> {
  if (!(await requireAdministrator())) return;
  // Asked of the server rather than assembled from what the page happens to
  // know: uptime, disk and memory are facts about the machine, and the browser
  // has none of them.
  const [facts, attention] = await Promise.all([
    api.get<views.ServerFacts>("/api/server").catch(() => ({}) as views.ServerFacts),
    api
      .get<{ items: views.AttentionItem[] }>("/api/attention")
      .then((r) => r.items ?? [])
      // Not read is not the same as nothing to do.
      .catch(() => null),
  ]);
  await showInShell(views.aboutScreen(facts, attention, text), "/panel/about");
  if (root) paintTiles(root);
  wireCopySupport(facts);
  wireCopyCode();

  const zone = root?.querySelector<HTMLElement>("[data-update-zone]");
  const beta = root?.querySelector<HTMLInputElement>("[data-beta]");

  // The update is asked after the page is drawn: the release server can take
  // seconds to answer, and nothing else here waits on it.
  const ask = async () => {
    if (!zone) return;
    zone.innerHTML = views.updateZone("checking", text);
    const status = await api.get<views.UpdateStatus>("/api/update").catch(() => null);
    // The page may have been left while the release server was thinking.
    if (!zone.isConnected) return;
    zone.innerHTML = views.updateZone(status, text);
    const title = root?.querySelector<HTMLElement>(".about-name");
    if (title) title.innerHTML = views.aboutTitle(facts.version, status, text);
    // The bar and the menu follow what was just found.
    if (status) noteUpdate(status);
    if (beta && status) {
      beta.checked = status.beta === true;
      beta.disabled = false;
    }
  };

  beta?.addEventListener("change", async () => {
    try {
      await api.post("/api/update/channel", { beta: beta.checked });
    } catch (err) {
      beta.checked = !beta.checked;
      report(err);
      return;
    }
    // Which release is "latest" depends on the channel, so it is asked again.
    await ask();
  });

  // Delegated, because the zone is rewritten every time it is asked. The
  // button opens the update dialog, which does the rest.
  zone?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-check]")) return void ask();
    if (target.closest("[data-update]") && updateFound) openUpdateDialog(updateFound);
  });

  await ask();
}

function wireCopyCode(): void {
  // Each command or setting to type has a button that copies exactly it, and says so on the button itself,
  // next to where the eye already is. Where the clipboard cannot be written (plain HTTP, which is
  // how many servers at home are reached) the text is selected instead, ready for Ctrl+C.
  root?.querySelector(".settings.about")?.addEventListener("click", async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>("[data-copy-code]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copyCode ?? "");
    } catch {
      const code = button.parentElement?.querySelector("code");
      const selection = window.getSelection();
      if (code && selection) {
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      return;
    }
    const was = button.getAttribute("aria-label") ?? "";
    const done = button.dataset.done ?? was;
    button.classList.add("done");
    button.setAttribute("aria-label", done);
    button.title = done;
    window.setTimeout(() => {
      button.classList.remove("done");
      button.setAttribute("aria-label", was);
      button.title = was;
    }, 1600);
  });
}

function wireCopySupport(facts: views.ServerFacts): void {
  root?.querySelector<HTMLButtonElement>("[data-copy-support]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(views.supportText(facts));
      const label = button.querySelector("span");
      if (label) label.textContent = i18n.t("action.copied");
    } catch {
      // No clipboard on a plain-HTTP address, which is how many servers at home are reached: the text
      // is shown instead, selected, for the person to copy themselves.
      const area = root?.querySelector<HTMLTextAreaElement>("[data-support-text]");
      if (!area) return;
      area.hidden = false;
      area.focus();
      area.select();
    }
  });
}

/** A page that could not be loaded. The screen has nothing else to show. */
function fail(err: unknown): void {
  const key = err instanceof ApiError ? err.key : "error.internal";
  // A refusal or a missing page will answer the same; anything else may not.
  const again = !(err instanceof ApiError) || err.status >= 500 || err.status === 429;
  show(views.failureScreen(i18n.t(key), text, again));
  root?.querySelector("[data-retry]")?.addEventListener("click", () => void render());
}

/**
 * An action that did not work, said without taking the page away.
 *
 * This used to be `fail`, which replaces the whole screen: a status change that
 * hit a network error left somebody looking at one grey sentence where their
 * report had been, with everything they were reading gone.
 */
function report(err: unknown): void {
  toastError(i18n.t(err instanceof ApiError ? err.key : "error.internal"));
}

// --- the views -------------------------------------------------------------

/** The title the server wrote, which is the front page's: read once, before any screen changes it. */
const homeTitle = document.title;

/** Draws the screen the address names, and then says which it is in the tab. */
async function render(): Promise<void> {
  await draw();
  const heading = location.pathname === "/" ? null : root?.querySelector("[data-page-title], h1");
  document.title = pageTitle(heading?.getAttribute("data-page-title") || heading?.textContent || "", instanceName, homeTitle);
}

async function draw(): Promise<void> {
  sheet.close();
  restoreTheme();
  await i18n.ready;
  await loadInstance();

  const path = location.pathname.replace(/\/+$/, "") || "/";
  // The editor is a mode of the front page: staying there keeps it, going
  // anywhere else saves and leaves it.
  if (editor) {
    if (path === "/") return;
    await stopEditing(false);
  }
  // Where the review screen was opened from, which is where leaving it goes:
  // the bar's icon, the close button and Escape all take you back rather than
  // to a fixed page.
  if (path === "/review" && lastRendered !== "" && !lastRendered.startsWith("/review") &&
      !lastRendered.startsWith("/panel/reports")) {
    reviewCameFrom = lastRendered;
  }
  lastRendered = location.pathname + location.search;
  renderNav();

  const parts = path.split("/").filter(Boolean);

  try {
    if (path === "/") return await showOrganizations();
    if (path === "/sign-in") return await showSignIn();
    if (path === "/setup") {
      // English, whatever the browser asks for. The first screen of the
      // installation is where a language is chosen rather than inferred, and
      // it is the language of this account and no one else's — everybody who
      // arrives later reads English until they choose otherwise.
      await startInEnglish();
      return showSetupStep(1);
    }
    if (path === "/setup/account") return showSetupStep(2);
    if (path === "/setup/instance") return showSetupStep(3);
    if (path === "/setup/review") return showSetupReview();
    if (path === "/setup/done") return showSetupDone();
    if (path === "/panel") return await showPanel();
    if (path === "/review") return await showReview();
    // Where the queue used to live. Kept as a door rather than a 404: it is in
    // people's history and in links they sent each other, and the archive it
    // used to hold is a mode of the screen that replaced it.
    // An address saved before the reports screen existed. A filter in it
    // means the archive — the queue is never filtered — so it opens there.
    if (path === "/panel/reports") {
      const old = new URLSearchParams(location.search);
      if (old.toString() !== "" && !old.has("mode")) old.set("mode", "all");
      return go(`/review${old.toString() ? `?${old.toString()}` : ""}`);
    }
    // Where updates used to live. They are part of About now; the address is kept as a door because it is in people's
    // bookmarks and in the documentation of older releases.
    if (path === "/panel/updates") return go("/panel/about");
    if (path === "/panel/account") return await showProfile();
    if (parts[0] === "panel" && parts[1] === "account" && parts.length === 3) return go("/panel/account");
    if (path === "/panel/people/new") return go("/panel/people");
    if (parts[0] === "panel" && parts[1] === "people" && parts.length === 3) return await showPeople(Number(parts[2]));
    if (parts[0] === "panel" && parts[1] === "antiabuse" && parts.length === 3) return go("/panel/antiabuse");
    // The list of channels is on Notifications itself; its old address leads there.
    if (path === "/panel/notifications/channel") return go("/panel/notifications");
    if (parts[0] === "panel" && parts[1] === "notifications" && parts[2] === "channel" && parts.length === 4) {
      return await showNotifications(parts[3]);
    }
    if (path === "/panel/appearance") return await showAppearance();
    if (path === "/panel/people") return await showPeople();
    if (path === "/panel/organizations") return await showOrganizationsPanel();
    if (path === "/panel/personalization") return await showPersonalization();
    if (parts[0] === "panel" && parts[1] === "personalization" && parts.length === 3) return go("/panel/personalization");
    if (path === "/panel/notifications") return await showNotifications();
    if (path === "/panel/antiabuse") return await showAntiabuse();
    if (path === "/panel/backups") return await showBackups();
    if (parts[0] === "panel" && parts[1] === "backups" && parts.length === 3) return go("/panel/backups");
    if (path === "/panel/about") return await showAbout();
    if (path === "/panel/about/server") return go("/panel/about");
    if (path === "/panel/about/needs") return go("/panel/about");
    // Before the generic /panel/{org}: "new" is a screen, not an organisation
    // anybody would be able to open.
    if (path === "/panel/new") return await showOrganizationWizard(1);
    if (path === "/panel/new/connection") return await showOrganizationWizard(2);
    if (parts[0] === "panel" && (parts[2] === "new" || parts[2] === "accepts") && parts[1]) {
      return await showRepositoryWizard(parts[1]);
    }
    if (parts[0] === "panel" && parts[1] && parts.length === 2) {
      return await showPanelOrganization(parts[1]);
    }
    if (parts[0] === "panel" && parts[1] && parts.length === 3 && ["team", "connection", "settings"].includes(parts[2] ?? "")) {
      return await showPanelOrganization(parts[1], parts[2]);
    }
    // Under "repos" rather than straight after the organisation: /panel/{org}/new
    // is the wizard, and a repository called "new" would otherwise never open.
    if (parts[0] === "panel" && parts[2] === "repos" && parts[1] && parts[3] && parts.length === 4) {
      return await showPanelRepository(parts[1], parts[3]);
    }
    if (parts[0] === "panel" && parts[2] === "repos" && parts[1] && parts[3] && parts.length === 5) {
      return await showPanelRepository(parts[1], parts[3], parts[4]);
    }
    if (parts[0] === "panel" && parts[2] === "repos" && parts[1] && parts[3] && parts[4] === "channel" && parts.length === 6) {
      return await showPanelRepository(parts[1], parts[3], `channel/${parts[5]}`);
    }
    if (parts[0] === "i" && parts[1]) return await showItem(parts[1]);
    if (parts[0] === "list" && parts[1] && parts.length === 2) return await showList(parts[1]);
    if (parts.length === 1 && parts[0]) return await showRepositories(parts[0]);
    if (parts.length === 2 && parts[0] && parts[1]) return await showBoard(parts[0], parts[1]);
    if (parts.length === 3 && parts[2] === "new" && parts[0] && parts[1]) {
      return await showReportForm(parts[0], parts[1]);
    }
    // Where one board's queue used to live. Review filtered to that board is
    // the queue now; the address stays a door, because it is in people's
    // history and in links they sent each other.
    if (parts.length === 3 && parts[2] === "queue" && parts[0] && parts[1]) {
      return go(
        "/review?" +
          new URLSearchParams({ mode: "all", moderation: "pending", board: `${parts[0]}/${parts[1]}` }).toString(),
      );
    }
    if (parts.length === 3 && parts[2] === "roadmap" && parts[0] && parts[1]) {
      return await showRoadmap(parts[0], parts[1]);
    }
    show(views.failureScreen(i18n.t("error.not_found"), text));
  } catch (err) {
    fail(err);
  }
}

async function showOrganizations(): Promise<void> {
  // A brand new installation opens on the wizard, not on a landing that hides
  // it behind "sign in". Whoever reaches an unclaimed instance first is the
  // person who is going to set it up, and asking them to find the door is how
  // the first minute goes wrong.
  const status = await api.get<Status>("/api/status").catch(() => null);
  if (status?.needs_setup) return go("/setup");

  // Who is looking decides whether the page can be arranged.
  if (!me) me = await api.get<Me>("/api/me").catch(() => null);

  await fetchLanding();
  drawLanding();
}

const searchBox = () => root?.querySelector<HTMLInputElement>("[data-ll-search]");

/** Says whether the reader has gone somewhere else since a list was opened: what arrives after that is not drawn. */
function leftList(): () => boolean {
  const path = location.pathname;
  return () => location.pathname !== path;
}

/**
 * Carries the search box over a redraw: what has been typed by now, which can be
 * more than what was asked, and where the cursor is.
 */
function keepSearch(): () => void {
  const before = searchBox();
  const typing = !!before && document.activeElement === before;
  const [value, from, to] = [before?.value, before?.selectionStart ?? null, before?.selectionEnd ?? null];
  return () => {
    const box = searchBox();
    if (!box || value === undefined || !typing) return;
    box.value = value;
    box.focus();
    box.setSelectionRange(from, to);
  };
}

/** Rows each column of a list of the front page opens with, and how many more a press on its button reads. */
/** The page "More" opens on a list of projects: every one, grouped by organisation, found by name. */
async function showProjectsList(id: string, first: Omit<listViews.ProjectsView, "query">): Promise<void> {
  const q = new URLSearchParams(location.search);
  let query = q.get("q") ?? "";
  let answer = first;
  let seq = 0;
  const gone = leftList();
  const draw = () => {
    const kept = keepSearch();
    show(listViews.projectsPage({ ...answer, query }, text));
    kept();
    const box = root?.querySelector<HTMLInputElement>("[data-ll-search]");
    box?.addEventListener(
      "input",
      debounce(() => {
        if (gone()) return;
        query = searchBox()?.value ?? box.value;
        history.replaceState({}, "", location.pathname + (query.trim() ? `?q=${encodeURIComponent(query)}` : ""));
        void load();
      }, 250),
    );
  };
  const load = async () => {
    const mine = ++seq;
    try {
      const body = await api.get<typeof answer>(`/api/landing/lists/${encodeURIComponent(id)}?q=${encodeURIComponent(query.trim())}`);
      if (mine !== seq || gone()) return;
      answer = body;
      draw();
    } catch {
      if (mine === seq && !gone()) toastError(i18n.t("error.internal"));
    }
  };
  if (query.trim()) await load();
  else draw();
}

const LIST_FIRST = 5;
const LIST_MORE = 10;

/**
 * One list of the front page, whole: what "More" on a module opens. A column for each project, as a project's own
 * page lays its reports out. What narrows it lives in the address, as on a board, so a search survives a reload and
 * can be sent to somebody; the list itself is the module's, named by its id, so the server decides what it may show.
 */
async function showList(id: string): Promise<void> {
  // A list of projects is a different page from a list of reports: all of them, found by name.
  const first = await api.get<{ kind?: string } & listViews.ProjectsView>(`/api/landing/lists/${encodeURIComponent(id)}?limit=1`);
  if (first.kind === "boards") return showProjectsList(id, first);
  type Answer = { show: string; type?: string; name?: string; sort: string; projects: listViews.ListProject[]; total: number };
  const q = new URLSearchParams(location.search);
  let query = q.get("q") ?? "";
  let board = q.get("board") ?? "";
  let kind = q.get("kind") === "bug" || q.get("kind") === "idea" ? (q.get("kind") ?? "") : "";
  let status = q.get("status") ?? "";
  // Empty is the list's own order; the server says which that is.
  let sort = q.get("sort") === "votes" || q.get("sort") === "new" ? (q.get("sort") ?? "") : "";
  let seq = 0;
  let groups: listViews.ListGroup[] = [];
  let answer: Answer | null = null;
  const gone = leftList();
  const reading = new Set<string>();

  const write = () => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query);
    if (board) next.set("board", board);
    if (kind) next.set("kind", kind);
    if (status) next.set("status", status);
    if (sort) next.set("sort", sort);
    history.replaceState({}, "", location.pathname + (next.toString() ? `?${next.toString()}` : ""));
  };
  const params = (extra: Record<string, string>) => {
    const ask = new URLSearchParams({ limit: String(extra.board ? LIST_MORE : LIST_FIRST), ...extra });
    // Under two characters is not a search: it would match half of everything.
    // In characters, as the server counts them: an emoji is two units to the browser and one to a person.
    if ([...query.trim()].length >= 2) ask.set("q", query.trim());
    if (board && !extra.board) ask.set("board", board);
    if (kind) ask.set("kind", kind);
    if (status) ask.set("status", status);
    if (sort) ask.set("sort", sort);
    return `/api/landing/lists/${encodeURIComponent(id)}?${ask}`;
  };
  const draw = () => {
    if (!answer) return;
    const kept = keepSearch();
    const top = window.scrollY;
    show(listViews.landingList({ ...answer, groups, query, board, kind, status }, text));
    window.scrollTo({ top, behavior: "instant" });
    kept();
    wire();
  };
  // A new question starts again from the first rows of every column; an answer that arrives after a newer question
  // was asked is dropped.
  const load = async () => {
    const mine = ++seq;
    try {
      const body = await api.get<Answer & { groups?: listViews.ListGroup[] }>(params({ groups: "1" }));
      if (mine !== seq || gone()) return;
      answer = body;
      groups = body.groups ?? [];
      draw();
    } catch (err) {
      if (mine !== seq || gone()) return;
      if (answer) toastError(i18n.t("error.internal"));
      else throw err;
    }
  };
  // One column asks for its next rows alone, so the others keep their place.
  const more = async (key: string) => {
    const group = groups.find((g) => `${g.org}/${g.slug}` === key);
    // Pressed again before the rows arrived: they are already on their way.
    if (!group || reading.has(key)) return;
    reading.add(key);
    const mine = seq;
    try {
      const body = await api.get<{ items?: landingViews.LandingReport[] }>(
        params({ board: key, offset: String(group.items.length) }),
      );
      if (mine !== seq || gone()) return;
      group.items = [...group.items, ...(body.items ?? [])];
      draw();
    } catch {
      if (!gone()) toastError(i18n.t("error.internal"));
    } finally {
      reading.delete(key);
    }
  };
  const change = (next: { query?: string; board?: string; kind?: string; status?: string; sort?: string }) => {
    query = next.query ?? query;
    board = next.board ?? board;
    kind = next.kind ?? kind;
    status = next.status ?? status;
    sort = next.sort ?? sort;
    write();
    return load();
  };
  const wire = () => {
    const page = root?.querySelector<HTMLElement>(".ll");
    page?.addEventListener("fb-pick", (event) => {
      const { group, value } = (event as CustomEvent<FilterPick>).detail;
      if (group === "board") void change({ board: value });
      else if (group === "kind") void change({ kind: value === "bug" || value === "idea" ? value : "" });
      else if (group === "status") void change({ status: value });
      else if (group === "sort") void change({ sort: value === "votes" ? "votes" : "new" });
    });
    page?.querySelectorAll<HTMLButtonElement>("[data-fb-undo]").forEach((b) =>
      b.addEventListener("click", () => {
        const what = b.dataset.fbUndo;
        void change(what === "board" ? { board: "" } : what === "status" ? { status: "" } : { query: "" });
      }),
    );
    page?.querySelector<HTMLButtonElement>("[data-fb-clear]")?.addEventListener("click", () => void change({ board: "", status: "", query: "" }));
    page?.querySelectorAll<HTMLButtonElement>("[data-ll-more]").forEach((b) =>
      b.addEventListener("click", () => void more(b.dataset.llMore ?? "")),
    );
    const search = page?.querySelector<HTMLInputElement>("[data-ll-search]");
    search?.addEventListener(
      "input",
      debounce(() => {
        if (!gone()) void change({ query: searchBox()?.value ?? search.value });
      }, 250),
    );
  };

  await load();
}

async function showRepositories(orgSlug: string): Promise<void> {
  const body = await api.get<{
    organization: OrganizationSummary;
    repositories: RepositorySummary[];
  }>(`/api/orgs/${encodeURIComponent(orgSlug)}/repos`);
  show(views.repositoryList(body.organization, body.repositories ?? [], text));
}

/** Reports a lane's dialog reads at a time. */
const BOARD_DIALOG_PAGE = 12;

async function showBoard(orgSlug: string, repoSlug: string): Promise<void> {
  const base = `/api/orgs/${encodeURIComponent(orgSlug)}/repos/${encodeURIComponent(repoSlug)}`;
  const repo = await api.get<RepositorySummary>(base);
  const org = repo.organization ?? { slug: orgSlug, name: orgSlug };
  const accepts = { ideas: repo.accepts_ideas, bugs: repo.accepts_bugs };

  // Everything the lists are narrowed by lives in the address: it survives a
  // reload and the back button, it can be sent to somebody, and it belongs to
  // this board — a filter kept in a variable followed the visitor to the next
  // board they opened. Open is the default, and is left out of the address.
  const read = (): views.BoardFilters => {
    const q = new URLSearchParams(location.search);
    return {
      state: q.get("state") === "closed" ? "closed" : "open",
      outcome:
        q.get("state") === "closed" && (q.get("outcome") === "done" || q.get("outcome") === "undone")
          ? (q.get("outcome") as "done" | "undone")
          : "",
      kind: q.get("kind") === "bug" || q.get("kind") === "idea" ? (q.get("kind") ?? "") : "",
      sort: q.get("sort") === "votes" ? "votes" : "new",
      query: q.get("q") ?? "",
    };
  };
  const write = (f: views.BoardFilters) => {
    const q = new URLSearchParams();
    if (f.state === "closed") q.set("state", "closed");
    if (f.state === "closed" && f.outcome) q.set("outcome", f.outcome);
    if (f.kind) q.set("kind", f.kind);
    if (f.sort === "votes") q.set("sort", "votes");
    if (f.query.trim()) q.set("q", f.query);
    history.replaceState({}, "", location.pathname + (q.toString() ? `?${q.toString()}` : ""));
  };

  let filters = read();
  let pick: LaneKey = "idea";

  type Answer = { items: ItemSummary[]; total: number; counts?: Counts };
  const readLane = async (params: Record<string, string>, limit: number, offset: number, sort: string, words: string): Promise<Answer> => {
    const query = new URLSearchParams({ ...params, limit: String(limit), offset: String(offset) });
    if (sort === "votes") query.set("sort", "votes");
    // Under two characters is not a search: it would match half of everything.
    if (words.trim().length >= 2) query.set("q", words.trim());
    const body = await api.get<{ items?: ItemSummary[]; total?: number; counts?: Counts }>(`${base}/items?${query}`);
    return { items: body.items ?? [], total: body.total ?? 0, counts: body.counts };
  };

  // The roadmap's tile says what is under way and what is coming. It is read once and
  // its failure is not the page's: the tile stays a link, with no numbers.
  const roadmapRead: Promise<views.BoardRoadmap | null> = api
    .get<{ lanes?: views.RoadmapLane[] }>(`${base}/roadmap`)
    .then((board) => {
      const total = (lane: string) => board.lanes?.find((l) => l.lane === lane)?.total ?? 0;
      return { inProgress: total("in_progress"), planned: total("planned"), done: total("done") };
    })
    .catch(() => null);

  const draw = async () => {
    const plan = lanePlan(filters, accepts);
    const cap = laneCap(plan.length);
    const [answers, roadmap] = await Promise.all([
      Promise.all(plan.map((lane) => readLane(lane.params, cap, 0, filters.sort, filters.query))),
      roadmapRead,
    ]);
    if (!plan.some((lane) => lane.key === pick)) pick = plan[0]?.key ?? "idea";
    const lanes: views.BoardLane[] = plan.map((lane, i) => ({
      key: lane.key,
      total: answers[i]?.total ?? 0,
      items: answers[i]?.items ?? [],
    }));
    // The page is drawn again whole, and a page that is emptied for an instant is
    // a page whose scroll the browser clamps: the position and the pressed tile
    // are put back so a press on a tile does not move what is being read.
    const top = window.scrollY;
    const pressed = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : null;
    show(views.board(org, repo, lanes, filters, tileNumbers(filters, answers), roadmap, pick, text));
    window.scrollTo({ top, behavior: "instant" });
    if (pressed?.bdState) root?.querySelector<HTMLElement>(`[data-bd-state="${pressed.bdState}"]`)?.focus({ preventScroll: true });
    wire(plan);
  };

  const change = (next: Partial<views.BoardFilters>) => {
    filters = { ...filters, ...next };
    write(filters);
    return draw();
  };

  // A lane, whole, in a dialog: searched, narrowed by a state of its own and
  // ordered, twelve at a time. Every question goes to the server, and an answer
  // that arrives after a newer question was asked is dropped.
  const wireDialog = (plan: LaneSpec[]) => {
    const dialog = root?.querySelector<HTMLDialogElement>("#bd-modal");
    const body = dialog?.querySelector<HTMLElement>("[data-bd-modal-body]");
    const heading = dialog?.querySelector<HTMLElement>("#bd-modal-title");
    const count = dialog?.querySelector<HTMLElement>("[data-bd-count]");
    const input = dialog?.querySelector<HTMLInputElement>("[data-bd-q]");
    const slot = dialog?.querySelector<HTMLElement>("[data-bd-filters]");
    const bar = dialog?.querySelector<HTMLElement>(".fb");
    const votesOn = root?.querySelector<HTMLElement>(".bd")?.dataset.votes !== "false";
    if (!dialog || !body || !heading || !count || !input || !slot || !bar) return () => undefined;

    const ask: { lane: LaneSpec | null; status: string; sort: string; q: string; items: ItemSummary[]; total: number; seq: number } = {
      lane: null, status: "", sort: "new", q: "", items: [], total: 0, seq: 0,
    };
    const draw_ = () => {
      count.textContent = text.number(ask.total);
      // What narrows this lane is its own states, so the menu is drawn for the lane that is open.
      const own = ask.lane ? laneStatuses(ask.lane.key) : [];
      slot.innerHTML = filterMenu(
        [
          {
            name: "status",
            label: text.t("overview.colStatus"),
            value: ask.status,
            options: own.length ? [{ value: "", label: text.t("board.all") }, ...own.map((st) => ({ value: st, label: text.t(`status.${st}`) }))] : [],
          },
        ],
        text.t("board.filters"),
        text,
      );
      syncFilterBar(bar, { sort: ask.sort, status: ask.status }, ask.q);
      body.innerHTML = views.boardDialogList(ask.items, ask.total, text, votesOn);
    };
    const load = async (append: boolean) => {
      if (!ask.lane) return;
      const seq = ++ask.seq;
      try {
        const answer = await readLane(dialogParams(ask.lane, ask.status), BOARD_DIALOG_PAGE, append ? ask.items.length : 0, ask.sort, ask.q);
        if (seq !== ask.seq) return;
        ask.items = append ? [...ask.items, ...answer.items] : answer.items;
        ask.total = answer.total;
        draw_();
      } catch {
        if (seq === ask.seq) toastError(i18n.t("error.internal"));
      }
    };

    dialog.addEventListener("click", (event) => {
      const target = event.target as Element;
      // The backdrop is the dialog element itself; its content is its children.
      if (target === dialog || target.closest("[data-bd-close]")) {
        dialog.close();
        return;
      }
      const undo = target.closest<HTMLElement>("[data-fb-undo]")?.dataset.fbUndo;
      const clear = target.closest("[data-fb-clear]") !== null;
      if (undo || clear) {
        if (clear || undo === "status") ask.status = "";
        if (clear || undo === "q") {
          ask.q = "";
          input.value = "";
        }
        void load(false);
      } else if (target.closest("[data-bd-load]")) {
        void load(true);
      }
    });
    // What the bar's menus choose: a state of the lane and the order, each a new question to the server.
    bar.addEventListener("fb-pick", (event) => {
      const { group, value } = (event as CustomEvent<FilterPick>).detail;
      if (group === "status") ask.status = value;
      else if (group === "sort") ask.sort = value === "votes" ? "votes" : "new";
      else return;
      void load(false);
    });
    let typing: ReturnType<typeof setTimeout> | undefined;
    input.addEventListener("input", () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        const next = input.value.trim().length >= 2 ? input.value.trim() : "";
        if (next === ask.q) return;
        ask.q = next;
        void load(false);
      }, 250);
    });

    return async (key: LaneKey) => {
      const lane = plan.find((l) => l.key === key) ?? null;
      if (!lane) return;
      // It opens on what the page was showing: the words typed there are the question.
      ask.lane = lane;
      ask.status = "";
      ask.sort = filters.sort;
      ask.q = filters.query.trim().length >= 2 ? filters.query.trim() : "";
      ask.items = [];
      ask.total = 0;
      heading.textContent = key === "idea" ? i18n.t("overview.ideas") : key === "bug" ? i18n.t("overview.bugs") : i18n.t(key === "done" ? "board.outcomeDone" : "board.outcomeUndone");
      input.value = filters.query;
      await load(false);
      if (!dialog.open) dialog.showModal();
      input.focus();
    };
  };

  const wire = (plan: LaneSpec[]) => {
    const openLane = wireDialog(plan);
    // Open or closed starts from both ways of being closed again: the outcome is a question of the closed side.
    root?.querySelectorAll<HTMLButtonElement>("[data-bd-state]").forEach((b) =>
      b.addEventListener("click", () => void change({ state: b.dataset.bdState === "closed" ? "closed" : "open", outcome: "" })),
    );
    // What the bar's menus choose, and what its chips take off.
    root?.querySelector<HTMLElement>(".bd")?.addEventListener("fb-pick", (event) => {
      const { group, value } = (event as CustomEvent<FilterPick>).detail;
      if (group === "kind") void change({ kind: value });
      else if (group === "outcome") void change({ outcome: value === "done" || value === "undone" ? value : "" });
      else if (group === "sort") void change({ sort: value === "votes" ? "votes" : "new" });
    });
    root?.querySelectorAll<HTMLButtonElement>("[data-fb-undo]").forEach((b) =>
      b.addEventListener("click", () => {
        const what = b.dataset.fbUndo;
        void change(what === "kind" ? { kind: "" } : what === "outcome" ? { outcome: "" } : { query: "" });
      }),
    );
    root?.querySelector<HTMLButtonElement>("[data-fb-clear]")?.addEventListener("click", () => void change({ kind: "", outcome: "", query: "" }));
    // On a phone one lane shows at a time; the others are a press away.
    root?.querySelectorAll<HTMLButtonElement>("[data-bd-pick]").forEach((b) =>
      b.addEventListener("click", () => {
        pick = (b.dataset.bdPick ?? "idea") as LaneKey;
        root?.querySelectorAll<HTMLElement>("[data-bd-lane]").forEach((box) => box.classList.toggle("on", box.dataset.bdLane === pick));
        root?.querySelectorAll<HTMLElement>("[data-bd-pick]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      }),
    );
    root?.querySelectorAll<HTMLButtonElement>("[data-bd-open]").forEach((b) =>
      b.addEventListener("click", () => void openLane(b.dataset.bdOpen as LaneKey)),
    );
    const search = root?.querySelector<HTMLInputElement>("[data-bd-search]");
    search?.addEventListener("input", debounce(() => {
      void change({ query: search.value }).then(() => {
        const box = root?.querySelector<HTMLInputElement>("[data-bd-search]");
        box?.focus();
        box?.setSelectionRange(box.value.length, box.value.length);
      });
    }, 250));
  };

  await draw();
}

async function showReportForm(orgSlug: string, repoSlug: string): Promise<void> {
  const base = `/api/orgs/${encodeURIComponent(orgSlug)}/repos/${encodeURIComponent(repoSlug)}`;
  const repo = await api.get<RepositorySummary>(base);

  // What somebody already said on the front page, when that is where this started.
  const draft = takeDraft();
  const wanted = draft.kind === "idea" ? repo.accepts_ideas : draft.kind === "bug" && repo.accepts_bugs;
  let kind = wanted ? draft.kind! : repo.accepts_bugs ? "bug" : "idea";

  // Fetching the form is what separates somebody who opened the page from a
  // script that found the endpoint. The token it returns is bound to this
  // board, this moment and this part of the internet, and is spent once.
  const ticket = await api
    .get<{ token: string; accepting: boolean }>(`${base}/form`)
    .catch(() => ({ token: "", accepting: true }));

  if (!ticket.accepting) {
    show(`<p class="notice">${escapeHTML(i18n.t("error.board_closed"))}</p>`);
    return;
  }

  show(
    views.reportForm(
      repo.organization ?? { slug: orgSlug, name: orgSlug },
      repo,
      kind,
      text,
      repo.accepts_images ? PICTURES_ON_A_REPORT : 0,
    ),
  );

  const form = root?.querySelector<HTMLFormElement>("form.report");
  const similar = root?.querySelector<HTMLDivElement>(".similar");
  const errorLine = root?.querySelector<HTMLParagraphElement>(".form-error");
  const tray = wireTray(form ?? null, { remove: i18n.t("pictures.remove") }, (key) => {
    if (!errorLine) return;
    errorLine.textContent = i18n.t(key);
    errorLine.hidden = false;
  });

  root?.querySelectorAll<HTMLButtonElement>(".choice-card").forEach((button) =>
    button.addEventListener("click", () => {
      kind = button.dataset.choice ?? kind;
      root?.querySelectorAll(".choice-card").forEach((b) => {
        b.classList.toggle("on", b === button);
        b.setAttribute("aria-pressed", b === button ? "true" : "false");
      });
      // The questions that belong to this kind, shown and hidden rather than
      // drawn and thrown away: rebuilding the block would lose whatever had
      // already been typed into it.
      root?.querySelectorAll<HTMLElement>(".kind-fields").forEach((block) => {
        block.hidden = block.dataset.for !== kind;
      });
      // The project's own questions: shown and enabled for the kinds they are
      // put to, hidden and disabled otherwise, so the browser neither checks
      // nor sends one the chosen kind is not asked.
      let anyAsked = false;
      root?.querySelectorAll<HTMLFieldSetElement>(".own-question").forEach((set) => {
        const on = views.questionAsks({ for: (set.dataset.for ?? "both") as "bug" | "idea" | "both" }, kind);
        set.hidden = !on;
        set.disabled = !on;
        anyAsked ||= on;
      });
      const own = root?.querySelector<HTMLElement>(".own-questions");
      if (own) own.hidden = !anyAsked;
    }),
  );

  const title = form?.querySelector<HTMLInputElement>('[name="title"]');
  if (title && draft.title) {
    title.value = draft.title;
    queueMicrotask(() => title.dispatchEvent(new Event("input", { bubbles: true })));
  }
  title?.addEventListener(
    "input",
    debounce(async () => {
      const value = title.value.trim();
      if (value.length < 4 || !similar) {
        if (similar) similar.hidden = true;
        return;
      }
      const found = await api
        .get<{ similar: Array<{ public_id: string; title: string; status?: string; closed?: boolean }> }>(
          `${base}/similar?title=${encodeURIComponent(value)}`,
        )
        .catch(() => ({ similar: [] }));
      similar.innerHTML = views.similarItems(found.similar ?? [], text);
      similar.hidden = (found.similar ?? []).length === 0;
    }, 300),
  );

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (errorLine) errorLine.hidden = true;

    const data = new FormData(form);
    try {
      const sent = await api.post<Submitted>(`${base}/items`, {
        kind,
        title: String(data.get("title") ?? ""),
        body: String(data.get("body") ?? ""),
        email: String(data.get("email") ?? ""),
        website: String(data.get("website") ?? ""),
        // The answers to the questions this kind was asked. Sent whatever the
        // kind is: the server keeps the ones that belong to it and drops the
        // rest, so somebody who typed steps and then changed their mind and
        // called it an idea does not send them.
        fields: {
          version: String(data.get("version") ?? ""),
          steps: String(data.get("steps") ?? ""),
          // The project's own questions, by key. One the chosen kind is not
          // asked sits in a disabled fieldset, is absent from the form data and
          // goes as empty.
          ...Object.fromEntries((repo.fields ?? []).map((q) => [q.key, String(data.get(q.key) ?? "")])),
        },
        token: ticket.token,
      });
      // The pictures go after the report, hung on it by its follow link. A
      // refused one costs only itself, and the page says which reason.
      const chosen = tray?.pictures() ?? [];
      const refused =
        sent.public_id && chosen.length > 0
          ? await sendPictures(sent.public_id, chosen, { token: sent.follow_token })
          : "";
      // The address to keep, and the path to walk. The first is absolute
      // because it is going into somebody's notes; the second is what this
      // page's own button follows, and the router only takes a path.
      const path = `/i/${sent.public_id}?k=${sent.follow_token}`;
      const link = `${location.origin}${path}`;
      show(
        views.submitted(
          {
            link,
            path,
            org: orgSlug,
            repo: repoSlug,
            board: repo.name,
            problem: refused ? i18n.t("pictures.someFailed", { reason: i18n.t(refused) }) : "",
          },
          text,
        ),
      );
      root?.querySelector<HTMLButtonElement>("[data-copy]")?.addEventListener("click", async (e) => {
        await navigator.clipboard?.writeText(link).catch(() => undefined);
        (e.currentTarget as HTMLButtonElement).textContent = i18n.t("sent.copied");
      });
    } catch (err) {
      if (errorLine) {
        errorLine.textContent = i18n.t(err instanceof ApiError ? err.key : "error.internal");
        errorLine.hidden = false;
      }
    }
  });
}

async function showRoadmap(orgSlug: string, repoSlug: string): Promise<void> {
  const base = `/api/orgs/${encodeURIComponent(orgSlug)}/repos/${encodeURIComponent(repoSlug)}`;
  const repo = await api.get<RepositorySummary>(base);
  const board = await api.get<{ lanes?: views.RoadmapLane[] }>(`${base}/roadmap`);
  show(
    views.roadmap(
      repo.organization ?? { slug: orgSlug, name: orgSlug },
      repo,
      board.lanes ?? [],
      Math.floor(Date.now() / 1000),
      text,
    ),
  );
  wireRoadmap(orgSlug, repoSlug);
}

/**
 * A roadmap lane, whole, in a dialog: searched, narrowed by kind and ordered as
 * the reader chooses, a page at a time.
 *
 * Every question goes to the server — the search is the server's, over every
 * item of the lane and not only the hundred the page loaded — and an answer
 * that arrives after a newer question was asked is dropped, so typing quickly
 * never leaves the list showing the words before the last.
 *
 * The listeners are put on once, when the page is drawn; opening a lane only
 * resets what the dialog is asking.
 */
function wireRoadmapDialog(page: HTMLElement, orgSlug: string, repoSlug: string): (lane: string, kind: RoadmapFilter, words: string) => Promise<void> {
  const dialog = page.querySelector<HTMLDialogElement>("#rm-modal");
  const body = dialog?.querySelector<HTMLElement>("[data-rm-modal-body]");
  const heading = dialog?.querySelector<HTMLElement>("#rm-modal-title");
  const count = dialog?.querySelector<HTMLElement>("[data-rm-count]");
  const input = dialog?.querySelector<HTMLInputElement>("[data-rm-q]");
  if (!dialog || !body || !heading || !count || !input) return async () => undefined;

  const ask: { lane: string; kind: RoadmapFilter; sort: "votes" | "recent"; q: string; items: ItemSummary[]; total: number; seq: number } = {
    lane: "", kind: "", sort: "votes", q: "", items: [], total: 0, seq: 0,
  };
  const url = `/api/orgs/${encodeURIComponent(orgSlug)}/repos/${encodeURIComponent(repoSlug)}/roadmap`;

  const bar = dialog.querySelector<HTMLElement>(".fb");
  const draw = () => {
    if (bar) syncFilterBar(bar, { kind: ask.kind, sort: ask.sort }, ask.q);
    count.textContent = text.number(ask.total);
    body.innerHTML = views.roadmapDialogList(ask.lane, ask.sort, ask.items, ask.total, Math.floor(Date.now() / 1000), text, page.dataset.votes !== "false");
  };

  const read = async (append: boolean) => {
    const seq = ++ask.seq;
    const params = new URLSearchParams({ sort: ask.sort, offset: String(append ? ask.items.length : 0) });
    if (ask.kind) params.set("kind", ask.kind);
    if (ask.q.trim().length >= 2) params.set("q", ask.q.trim());
    try {
      const answer = await api.get<{ total: number; items: ItemSummary[] }>(`${url}/${encodeURIComponent(ask.lane)}?${params}`);
      if (seq !== ask.seq) return;
      ask.items = append ? [...ask.items, ...answer.items] : answer.items;
      ask.total = answer.total;
      draw();
    } catch {
      if (seq === ask.seq) toastError(i18n.t("error.internal"));
    }
  };

  dialog.addEventListener("click", (event) => {
    const target = event.target as Element;
    // The backdrop is the dialog element itself; its content is its children.
    if (target === dialog || target.closest("[data-rm-close]")) {
      dialog.close();
      return;
    }
    const undo = target.closest<HTMLElement>("[data-fb-undo]")?.dataset.fbUndo;
    const clear = target.closest("[data-fb-clear]") !== null;
    if (undo || clear) {
      if (clear || undo === "kind") ask.kind = "";
      if (clear || undo === "q") {
        ask.q = "";
        input.value = "";
      }
      void read(false);
    } else if (target.closest("[data-rm-load]")) {
      void read(true);
    }
  });
  // What the bar's menus choose: the kind and the order, each a new question to the server.
  bar?.addEventListener("fb-pick", (event) => {
    const { group, value } = (event as CustomEvent<FilterPick>).detail;
    if (group === "kind") ask.kind = (value === "idea" || value === "bug" ? value : "") as RoadmapFilter;
    else if (group === "sort") ask.sort = value === "recent" ? "recent" : "votes";
    else return;
    void read(false);
  });
  let typing: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      // Under two characters is not a question: it would match half of everything.
      const next = input.value.trim().length >= 2 ? input.value.trim() : "";
      if (next === ask.q) return;
      ask.q = next;
      void read(false);
    }, 250);
  });

  return async (lane, kind, words) => {
    ask.lane = lane;
    ask.kind = kind;
    ask.sort = lane === "done" || lane === "declined" || page.dataset.votes === "false" ? "recent" : "votes";
    // It opens on what the page was showing: the words typed there are the question.
    ask.q = words.trim().length >= 2 ? words.trim() : "";
    ask.items = [];
    ask.total = 0;
    heading.textContent = i18n.t(`roadmap.${lane}`);
    input.value = words;
    await read(false);
    if (!dialog.open) dialog.showModal();
    input.focus();
  };
}

/**
 * The roadmap's filter, its "show more" buttons and its tabs.
 *
 * The page carries every row; what happens here is only which of them are
 * hidden, by rules that live in `roadmapState` where they have tests.
 */
function wireRoadmap(orgSlug: string, repoSlug: string): void {
  const page = root?.querySelector<HTMLElement>("[data-rm]");
  if (!page) return;
  const plannedRows = Number(page.dataset.plannedRows) || 6;
  const monthsShut = Number(page.dataset.months) || 2;
  const historyShut = Number(page.dataset.historyRows) || 6;
  const nowCards = Number(page.dataset.nowCards) || 6;
  const state: { filter: RoadmapFilter; query: string } = { filter: "", query: "" };
  const openLane = wireRoadmapDialog(page, orgSlug, repoSlug);

  const kindsOf = (rows: Element[]) => rows.map((r) => (r as HTMLElement).dataset.kind ?? "");
  const setHidden = (el: Element, hidden: boolean) => ((el as HTMLElement).hidden = hidden);
  // What the lane holds that the page does not show: rows past the first few,
  // and whatever is past the hundred it loaded. Both are in the dialog.
  const leftOver = (box: HTMLElement, hiddenRows: number) => {
    const total = (Number(box.dataset.ideas) || 0) + (Number(box.dataset.bugs) || 0);
    return hiddenRows + Math.max(0, total - (Number(box.dataset.loaded) || 0));
  };
  const numberOf = (box: HTMLElement) => {
    const ideas = Number(box.dataset.ideas) || 0;
    const bugs = Number(box.dataset.bugs) || 0;
    return state.filter === "idea" ? ideas : state.filter === "bug" ? bugs : ideas + bugs;
  };

  const titleOf = (row: Element) => row.querySelector(".rm-title")?.textContent ?? "";
  const hitsOf = (rows: Element[]) => rows.map((row) => titleHas(titleOf(row), state.query));
  const searching = () => state.query.trim().length >= 2;

  const apply = () => {
    page.querySelectorAll<HTMLElement>("[data-rm-box]").forEach((box) => {
      const lane = box.dataset.rmBox ?? "";
      const more = box.querySelector<HTMLButtonElement>("[data-rm-more]");
      const empty = box.querySelector<HTMLElement>("[data-rm-empty]");
      let n = numberOf(box);
      let left = 0;

      if (lane === "planned" || lane === "in_progress") {
        const rows = [...box.querySelectorAll("[data-rm-row]")];
        const r = rankedRows(kindsOf(rows), state.filter, lane === "planned" ? plannedRows : nowCards, hitsOf(rows));
        rows.forEach((row, i) => {
          setHidden(row, !r.show[i]);
          const rank = row.querySelector("[data-rm-rank]");
          if (rank && r.rank[i]) rank.textContent = text.number(r.rank[i]);
        });
        if (searching()) n = r.matching;
        left = leftOver(box, r.hidden);
        if (empty) empty.hidden = r.matching > 0;
      } else {
        const groups = [...box.querySelectorAll("[data-rm-group]")];
        const perGroup = groups.map((g) => [...g.querySelectorAll("[data-rm-row]")]);
        const h = historyRows(perGroup.map(kindsOf), state.filter, monthsShut, perGroup.map(hitsOf), historyShut);
        groups.forEach((g, i) => {
          const rowShown = h.row[i] ?? [];
          setHidden(g, !h.group[i]);
          (perGroup[i] ?? []).forEach((row, j) => setHidden(row, !rowShown[j]));
          const count = g.querySelector("[data-rm-n]");
          if (count) count.textContent = text.number(rowShown.filter(Boolean).length);
        });
        if (searching()) n = h.matching;
        left = leftOver(box, h.hidden);
        if (empty) empty.hidden = h.matching > 0;
      }

      box.querySelectorAll(":scope > .rm-pill [data-rm-n]").forEach((el) => (el.textContent = text.number(n)));
      page.querySelectorAll(`.rm-tile[data-rm-lane="${lane}"] [data-rm-n]`).forEach((el) => (el.textContent = text.number(n)));
      // The button says "show more" and nothing else: how much is left is the dialog's to say.
      if (more) more.hidden = left === 0;
    });
  };

  // The bar of the page, which is not the dialog's: the filter and the search narrow what the page holds.
  const bar = page.querySelector<HTMLElement>(":scope > .fb");
  const chips = page.querySelector<HTMLElement>(":scope > [data-fb-chips]");
  const search = page.querySelector<HTMLInputElement>("[data-rm-search]");
  const narrow = () => {
    apply();
    if (bar) syncFilterBar(bar, { kind: state.filter }, state.query);
  };
  bar?.addEventListener("fb-pick", (event) => {
    const { group, value } = (event as CustomEvent<FilterPick>).detail;
    if (group !== "kind") return;
    state.filter = (value === "idea" || value === "bug" ? value : "") as RoadmapFilter;
    narrow();
  });
  // The search narrows what the page holds; the dialog, which reads the lane whole,
  // starts from the same words.
  search?.addEventListener("input", () => {
    state.query = search.value;
    narrow();
  });
  chips?.addEventListener("click", (event) => {
    const target = event.target as Element;
    const undo = target.closest<HTMLElement>("[data-fb-undo]")?.dataset.fbUndo;
    const clear = target.closest("[data-fb-clear]") !== null;
    if (!undo && !clear) return;
    if (clear || undo === "kind") state.filter = "";
    if (clear || undo === "q") {
      state.query = "";
      if (search) search.value = "";
    }
    narrow();
  });

  // "Show more" opens the lane whole, in a dialog with its own search and filters.
  page.querySelectorAll<HTMLButtonElement>("[data-rm-more]").forEach((button) =>
    button.addEventListener("click", () => {
      const lane = button.closest<HTMLElement>("[data-rm-box]")?.dataset.rmBox ?? "";
      void openLane(lane, state.filter, state.query);
    }),
  );

  // What was declined is shut until asked for.
  const opener = page.querySelector<HTMLButtonElement>("[data-rm-open]");
  const body = page.querySelector<HTMLElement>("[data-rm-declined]");
  const toggleDeclined = (open: boolean) => {
    if (!opener || !body) return;
    body.hidden = !open;
    opener.setAttribute("aria-expanded", String(open));
    const label = opener.querySelector("[data-rm-open-label]");
    if (label) label.textContent = i18n.t(open ? "roadmap.declinedHide" : "roadmap.declinedShow");
  };
  opener?.addEventListener("click", () => toggleDeclined(opener.getAttribute("aria-expanded") !== "true"));

  apply();
}

async function showItem(publicID: string): Promise<void> {
  const token = new URLSearchParams(location.search).get("k");
  const path = `/api/items/${encodeURIComponent(publicID)}${token ? `?k=${encodeURIComponent(token)}` : ""}`;
  const item = await api.get<ItemDetail>(path);

  // Whether this person works on this report is the server's to say, and it
  // says it in the report itself: a page that decides for itself who may act
  // is a second implementation of the rules.
  const allowed = item.team ?? null;

  // The address is the public one — this is the page that travels — but for
  // the team it is where the work is done, so they get the panel around it and
  // the report as they work on it. Marked under the organisations, which is
  // where the board it belongs to is found in the panel.
  const org = item.repository?.organization?.slug ?? "";
  if (allowed) {
    const board = item.repository ? `${org}/${item.repository.slug}` : "";
    const others = (await mergeCandidates(board)).filter((r) => r.public_id !== publicID);
    await showInShell(
      views.itemTeamView(item, allowed, others, text, repliesTakePictures(item) ? PICTURES_ON_A_MESSAGE : 0),
      org ? `/panel/${org}` : "/panel",
    );
    wireVote(publicID);
    wireTeamItem(publicID, item);
    return;
  }

  // The reporter sees their own pictures before they are public, and may take
  // one back; their follow-ups may carry pictures too.
  const view: views.PictureView = item.mine ? { remove: "reporter", token: token ?? undefined } : {};
  const followUps = item.mine && repliesTakePictures(item) ? PICTURES_ON_A_MESSAGE : 0;
  const staff = me !== null && (me.admin === true || (me.memberships ?? []).length > 0);
  if (staff) await showInShell(views.itemView(item, text, view, followUps), org ? `/panel/${org}` : "/panel");
  else show(views.itemView(item, text, view, followUps));
  wireVote(publicID);

  if (item.editable && token) {
    root?.querySelector<HTMLButtonElement>("[data-edit-own]")?.addEventListener("click", () => {
      void editOwnReport(publicID, item, token).catch(report);
    });
    root?.querySelector<HTMLButtonElement>("[data-delete-own]")?.addEventListener("click", () => {
      void deleteOwnReport(publicID, item, token);
    });
  }

  // Their own messages while the report is open. A change sends the message back
  // to the team, and the page is read again to show where it went.
  if (item.mine && token) {
    const proof = { [FOLLOW_TOKEN_HEADER]: token };
    const finish = async (said: string) => {
      toast(said);
      await showItem(publicID).catch(report);
    };
    root?.querySelectorAll<HTMLButtonElement>("[data-edit-own-comment]").forEach((button) =>
      editInPlace(button, i18n.t("item.commentEditReview"), async (body) => {
        try {
          await api.patch(`/api/comments/${button.dataset.editOwnComment}/mine`, { body }, proof);
          await finish(i18n.t("panel.saved"));
        } catch (err) {
          report(err);
          // Refused for what it says: the form stays, with their words in it to change.
          if (err instanceof ApiError && err.status === 400) return;
          await showItem(publicID).catch(report);
        }
      }),
    );
    root?.querySelectorAll<HTMLButtonElement>("[data-delete-own-comment]").forEach((button) =>
      button.addEventListener("click", async () => {
        if (!(await askConfirm(i18n.t("item.deleteComment"), i18n.t("item.confirmDeleteComment")))) return;
        try {
          await api.del(`/api/comments/${button.dataset.deleteOwnComment}/mine`, proof);
          await finish(i18n.t("item.commentDeleted"));
        } catch (err) {
          report(err);
          await showItem(publicID).catch(report);
        }
      }),
    );
  }

  root?.querySelectorAll<HTMLButtonElement>("[data-remove-picture]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!(await askConfirm(i18n.t("pictures.remove"), i18n.t("pictures.confirmRemove")))) return;
      try {
        await removePicture(publicID, button.dataset.removePicture ?? "", token ?? undefined);
        toast(i18n.t("pictures.removed"));
        await showItem(publicID);
      } catch (err) {
        report(err);
      }
    }),
  );

  // The reporter's way back to their own report. The address is this page's,
  // token and all, and it is filled in here rather than in the template
  // because the template is a pure function and does not know where it is.
  const follow = root?.querySelector<HTMLInputElement>("[data-follow-link]");
  if (follow) {
    follow.value = location.href;
    root?.querySelector<HTMLButtonElement>(".yours [data-copy]")?.addEventListener("click", async (event) => {
      await navigator.clipboard?.writeText(follow.value).catch(() => undefined);
      const span = (event.currentTarget as HTMLElement).querySelector("span");
      if (span) span.textContent = i18n.t("sent.copied");
    });
  }

  const commentForm = root?.querySelector<HTMLFormElement>("form.comment-form");
  const commentSent = commentForm?.querySelector<HTMLParagraphElement>(".comment-sent");
  const commentTray = wireTray(commentForm ?? null, { remove: i18n.t("pictures.remove") }, (key) => {
    if (!commentSent) return;
    commentSent.textContent = i18n.t(key);
    commentSent.hidden = false;
  });
  commentForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(commentForm);
    // Said as it was, not as "sent": a page opened before the team answered
    // would otherwise promise a review that is never going to happen.
    let said: string;
    try {
      const posted = await api.post<{ id: number }>(`/api/items/${encodeURIComponent(publicID)}/comments`, {
        body: String(data.get("body") ?? ""),
        token: token ?? "",
      });
      said = i18n.t("item.commentWaiting");
      const chosen = commentTray?.pictures() ?? [];
      if (chosen.length > 0) {
        const refused = await sendPictures(publicID, chosen, { comment: posted.id, token: token ?? undefined });
        if (refused) said += " " + i18n.t("pictures.someFailed", { reason: i18n.t(refused) });
      }
      commentForm.reset();
      commentTray?.clear();
      // Its reporter finds what they wrote among their waiting messages, with the
      // pencil and the bin, so the page is read again rather than left as it was.
      if (item.mine && token) {
        toast(said);
        await showItem(publicID).catch(report);
        return;
      }
    } catch (err) {
      said = i18n.t(err instanceof ApiError ? err.key : "error.internal");
    }
    if (commentSent) {
      commentSent.textContent = said;
      commentSent.hidden = false;
    }
  });
}

/**
 * A message rewritten where it stands: the pencil swaps its text for a form,
 * Cancel swaps it back untouched, and saving hands the new words on.
 */
function editInPlace(button: HTMLButtonElement, hint: string, save: (body: string) => unknown): void {
  button.addEventListener("click", () => {
    const comment = button.closest<HTMLElement>(".comment");
    const words = comment?.querySelector<HTMLElement>(".what");
    if (!comment || !words || comment.querySelector("form.comment-edit")) return;
    const holder = document.createElement("div");
    holder.innerHTML = views.commentEditForm(words.textContent ?? "", text, hint);
    const form = holder.firstElementChild as HTMLFormElement;
    words.hidden = true;
    button.hidden = true;
    words.after(form);
    const area = form.querySelector<HTMLTextAreaElement>("textarea");
    area?.focus();
    form.querySelector("[data-comment-cancel]")?.addEventListener("click", () => {
      form.remove();
      words.hidden = false;
      button.hidden = false;
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void save(area?.value ?? "");
    });
  });
}

/**
 * Its reporter changing it, on the same page and the same form it was sent
 * with. The follow token travels in a header: it is what says this is theirs.
 */
async function editOwnReport(publicID: string, item: ItemDetail, token: string): Promise<void> {
  const org = item.repository?.organization?.slug ?? "";
  const repo = await api.get<RepositorySummary>(
    `/api/orgs/${encodeURIComponent(org)}/repos/${encodeURIComponent(item.repository?.slug ?? "")}`,
  );
  const already = (item.images ?? []).filter((p) => p.comment_id === 0).length;
  const room = repo.accepts_images ? Math.max(PICTURES_ON_A_REPORT - already, 0) : 0;
  show(views.reportForm(repo.organization ?? { slug: org, name: org }, repo, item.kind, text, room, true));

  const form = root?.querySelector<HTMLFormElement>("form.report");
  if (!form) return;
  // Written into the drawn controls, before the dropdowns dress themselves, so
  // each one opens showing what was sent.
  const fill = (name: string, value: string) => {
    const control = form.elements.namedItem(name);
    if (control instanceof RadioNodeList || control instanceof HTMLElement) {
      (control as HTMLInputElement).value = value;
    }
  };
  fill("title", item.title);
  fill("body", item.body);
  for (const answer of item.fields ?? []) fill(answer.key, answer.value);

  const errorLine = form.querySelector<HTMLParagraphElement>(".form-error");
  const say = (key: string) => {
    if (!errorLine) return;
    errorLine.textContent = i18n.t(key);
    errorLine.hidden = false;
  };
  const tray = wireTray(form, { remove: i18n.t("pictures.remove") }, say);
  form.querySelector("[data-cancel-edit]")?.addEventListener("click", () => {
    void showItem(publicID).catch(report);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (errorLine) errorLine.hidden = true;
    const data = new FormData(form);
    try {
      await api.patch(
        `/api/items/${encodeURIComponent(publicID)}/report`,
        {
          title: String(data.get("title") ?? ""),
          body: String(data.get("body") ?? ""),
          fields: {
            version: String(data.get("version") ?? ""),
            steps: String(data.get("steps") ?? ""),
            ...Object.fromEntries((repo.fields ?? []).map((q) => [q.key, String(data.get(q.key) ?? "")])),
          },
        },
        { [FOLLOW_TOKEN_HEADER]: token },
      );
      const chosen = tray?.pictures() ?? [];
      const refused = chosen.length > 0 ? await sendPictures(publicID, chosen, { token }) : "";
      toast(refused ? i18n.t("pictures.someFailed", { reason: i18n.t(refused) }) : i18n.t("panel.saved"));
      await showItem(publicID);
    } catch (err) {
      say(err instanceof ApiError ? err.key : "error.internal");
    }
  });
}

async function deleteOwnReport(publicID: string, item: ItemDetail, token: string): Promise<void> {
  if (!(await askConfirm(i18n.t("item.delete"), i18n.t("item.confirmDeleteOwn", { title: item.title })))) return;
  try {
    await api.del(`/api/items/${encodeURIComponent(publicID)}/report`, { [FOLLOW_TOKEN_HEADER]: token });
    toast(i18n.t("item.deleted"));
    const org = item.repository?.organization?.slug ?? "";
    go(item.repository ? `/${org}/${item.repository.slug}` : "/");
  } catch (err) {
    report(err);
    // The team may have started on it while the page was open.
    await showItem(publicID).catch(report);
  }
}

/** Whether a message on this report may carry pictures: the board takes them and
 *  the report is still open. */
function repliesTakePictures(item: ItemDetail): boolean {
  return item.repository?.accepts_images === true && item.commentable !== false;
}

function wireVote(publicID: string, scope: ParentNode | null = root): void {
  scope?.querySelector<HTMLButtonElement>("[data-vote]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const voted = button.classList.contains("voted");
    const result = await api[voted ? "del" : "post"]<{ votes: number; voted: boolean }>(
      `/api/items/${encodeURIComponent(publicID)}/votes`,
    );
    // Only the button is redrawn. Replacing the page would scroll the thread
    // back to the top under whoever was reading it.
    button.classList.toggle("voted", result.voted);
    button.setAttribute("aria-pressed", result.voted ? "true" : "false");
    const label = button.querySelector(".label");
    if (label) label.textContent = result.voted ? i18n.t("item.voted") : i18n.t("item.vote");
    const count = button.querySelector(".count");
    if (count) count.textContent = i18n.number(result.votes);
  });
}

/**
 * The team's report: each card's one job.
 *
 * Every change re-renders the page rather than patching it: the title and the
 * status appear in more than one place on this screen, and updating the one
 * that was easy to reach is how the two start disagreeing.
 */
/**
 * What a report's team view does, wherever it is drawn.
 *
 * On its own page (/i/…) that is the whole page; on the reports screen it is
 * the pane beside the list. The pane passes its own scope and says what
 * happens afterwards — the row in the list changes, or goes — instead of the
 * whole screen being redrawn under the person working down it.
 */
interface TeamItemHost {
  /** Where the view is drawn. The page, when not given. */
  scope?: ParentNode | null;
  /** After a change: redraw what shows it. The whole page, when not given. */
  changed?: () => Promise<void>;
  /** After the report is deleted. Its repository's page, when not given. */
  deleted?: () => void;
  /** A moderation decision, when the host takes those itself. */
  moderate?: (state: string) => Promise<void>;
}

/** The report a note was just saved on, until it is drawn again. */
let notingOn = "";

function wireTeamItem(publicID: string, item: ItemDetail, host: TeamItemHost = {}): void {
  const scope = host.scope ?? root;
  const base = `/api/items/${encodeURIComponent(publicID)}`;
  const act = async (call: () => Promise<unknown>, done?: string) => {
    try {
      await call();
      // A new title, a merge: what the merge lists say has changed.
      boardReports.clear();
      if (done) toast(i18n.t(done));
      await (host.changed ?? render)();
    } catch (err) {
      report(err);
      // Its reporter changed it: put the new text in front of whoever decides.
      if (err instanceof ApiError && err.key === "error.report_changed") await (host.changed ?? render)();
    }
  };

  // The pane is drawn again after a change: what was being written goes back into
  // the box, in the mode it was in, so that a note is never offered as a reply.
  const keepingWhatIsWritten = async (change: () => Promise<void>) => {
    const box = () => root?.querySelector<HTMLTextAreaElement>("#team-reply-body");
    const typed = box()?.value ?? "";
    if (typed && box()?.form?.classList.contains("noting")) notingOn = publicID;
    await change();
    const again = box();
    if (typed && again && !again.value) again.value = typed;
  };

  scope?.querySelectorAll<HTMLButtonElement>("[data-moderate]").forEach((button) =>
    button.addEventListener("click", async () => {
      const state = button.dataset.moderate ?? "";
      if (host.moderate) return host.moderate(state);
      const word = await spamWord(state, item);
      if (word) void act(() => api.post(`${base}/moderation`, { state, revision: item.revision ?? 0, ...word }));
    }),
  );

  scope?.querySelectorAll<HTMLButtonElement>("[data-delete-comment]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!(await askConfirm(i18n.t("item.deleteComment"), i18n.t("item.confirmDeleteComment")))) return;
      void act(() => api.del(`/api/comments/${button.dataset.deleteComment}`), "item.commentDeleted");
    }),
  );

  // Rewriting a message where it stands, as the report's own words are.
  scope?.querySelectorAll<HTMLButtonElement>("[data-edit-comment]").forEach((button) =>
    editInPlace(button, "", (body) =>
      act(() => api.patch(`/api/comments/${button.dataset.editComment}`, { body }), "panel.saved"),
    ),
  );

  // The team's notes, changed the way its messages are.
  scope?.querySelectorAll<HTMLButtonElement>("[data-delete-note]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!(await askConfirm(i18n.t("item.deleteNote"), i18n.t("item.confirmDeleteNote")))) return;
      void act(() => api.del(`/api/notes/${button.dataset.deleteNote}`), "item.noteDeleted");
    }),
  );
  scope?.querySelectorAll<HTMLButtonElement>("[data-edit-note]").forEach((button) =>
    editInPlace(button, "", (body) => act(() => api.patch(`/api/notes/${button.dataset.editNote}`, { body }), "panel.saved")),
  );

  scope?.querySelector<HTMLSelectElement>("#assignee-select")?.addEventListener("change", (e) =>
    keepingWhatIsWritten(() => act(() => api.put(`${base}/assignee`, { user: Number((e.target as HTMLSelectElement).value) }), "toast.assigned")),
  );

  // Deleting, for whoever runs the organisation. Afterwards there is no
  // report to come back to, so it goes to the board it was on.
  scope?.querySelector<HTMLButtonElement>("[data-delete-item]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("item.delete"), i18n.t("item.confirmDelete", { title: item.title })))) return;
    try {
      await api.del(base);
      boardReports.clear();
      toast(i18n.t("item.deleted"));
      if (host.deleted) return host.deleted();
      const org = item.repository?.organization?.slug;
      go(org && item.repository ? `/panel/${org}/repos/${item.repository.slug}` : "/panel");
    } catch (err) {
      report(err);
    }
  });

  scope?.querySelector<HTMLSelectElement>("#status-select")?.addEventListener("change", (e) =>
    keepingWhatIsWritten(() => act(() => api.post(`${base}/status`, { status: (e.target as HTMLSelectElement).value }), "toast.statusChanged")),
  );

  // Rewriting, where the words stand: the pencil swaps them for a form, and
  // Cancel swaps them back without asking the server anything.
  const words = scope?.querySelector<HTMLElement>(".detail-words");
  const pencil = scope?.querySelector<HTMLButtonElement>("[data-rewrite]");
  pencil?.addEventListener("click", async () => {
    if (!words || words.querySelector("form.rewrite")) return;
    const kept = words.innerHTML;
    // The answers are the project's questions, so the project is asked for them.
    // Without it the form is the words alone, and saving leaves the answers be.
    const repo = await api
      .get<RepositorySummary>(
        `/api/orgs/${encodeURIComponent(item.repository?.organization?.slug ?? "")}/repos/${encodeURIComponent(item.repository?.slug ?? "")}`,
      )
      .catch(() => null);
    if (words.querySelector("form.rewrite")) return;
    pencil.hidden = true;
    // The title is a field now: the heading kept aside takes its place.
    const heading = scope?.querySelector<HTMLElement>("[data-edit-heading]");
    if (heading) heading.hidden = false;
    words.innerHTML = views.rewriteForm(
      { title: item.title ?? "", body: item.body ?? "" },
      text,
      repo ? { repo, kind: item.kind } : undefined,
    );
    // The answers of a report are hidden under its words while they are being
    // changed in them: showing both says everything twice.
    const next = words.nextElementSibling;
    const answered = next instanceof HTMLElement && next.classList.contains("answers") ? next : null;
    if (answered) answered.hidden = true;
    const form = words.querySelector<HTMLFormElement>("form.rewrite");
    // Written into the drawn controls, as the reporter's own form is.
    for (const answer of item.fields ?? []) {
      const control = form?.elements.namedItem(answer.key);
      if (control instanceof RadioNodeList || control instanceof HTMLElement) (control as HTMLInputElement).value = answer.value;
    }
    words.querySelector<HTMLInputElement>("input[name=title]")?.focus();
    words.querySelector("[data-rewrite-cancel]")?.addEventListener("click", () => {
      words.innerHTML = kept;
      if (heading) heading.hidden = true;
      pencil.hidden = false;
      if (answered) answered.hidden = false;
    });
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const change: { title: string; body: string; fields?: Record<string, string> } = {
        title: String(data.get("title") ?? ""),
        body: String(data.get("body") ?? ""),
      };
      if (repo) {
        change.fields = {};
        for (const [key, value] of data.entries()) {
          if (key !== "title" && key !== "body") change.fields[key] = String(value);
        }
      }
      void act(() => api.patch(base, change), "panel.saved");
    });
  });

  // Creating an issue answers "queued", not "created": the request does not
  // call the forge — forges rate-limit and forges go down — so saying it was
  // created would be reporting something that has not happened yet.
  scope?.querySelector<HTMLButtonElement>("[data-create-issue]")?.addEventListener("click", async () => {
    try {
      await api.post(`${base}/issue`);
      toast(i18n.t("panel.issueQueued"));
    } catch (err) {
      report(err);
    }
  });
  const attach = scope?.querySelector<HTMLFormElement>("form.attach");
  attach?.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = String(new FormData(attach).get("issue") ?? "");
    void act(() => api.post(`${base}/attach`, { issue: value }), "toast.issueAttached");
  });

  const reply = scope?.querySelector<HTMLFormElement>("form.team-reply");
  const replyTray = wireTray(reply ?? null, { remove: i18n.t("pictures.remove") }, (key) => toastError(i18n.t(key)));
  // A reply or a note, chosen above the box. What is typed stays when the choice changes.
  const modes = [...(scope?.querySelectorAll<HTMLButtonElement>("[data-write]") ?? [])];
  const writeAs = (kind: string) => {
    const note = kind === "note";
    reply?.classList.toggle("noting", note);
    for (const b of modes) {
      b.classList.toggle("on", b.dataset.write === kind);
      b.setAttribute("aria-pressed", String(b.dataset.write === kind));
    }
    const area = reply?.querySelector<HTMLTextAreaElement>("textarea");
    if (area) area.placeholder = (note ? area.dataset.note : area.dataset.reply) ?? "";
  };
  for (const b of modes) {
    b.addEventListener("click", () => {
      writeAs(b.dataset.write ?? "reply");
      reply?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    });
  }
  // Saving a note draws the report again. It comes back ready for another note,
  // not for a reply: the next thing typed was meant for the team.
  if (notingOn === publicID && modes.length > 0) writeAs("note");
  notingOn = "";

  reply?.addEventListener("submit", (event) => {
    event.preventDefault();
    const body = String(new FormData(reply).get("body") ?? "");
    if (reply.classList.contains("noting")) {
      void act(async () => {
        await api.post(`${base}/notes`, { body });
        notingOn = publicID;
      }, "toast.noted");
      return;
    }
    void act(async () => {
      const posted = await api.post<{ id: number }>(`${base}/reply`, { body });
      // The reply's pictures hang on it once it exists. One refused is said;
      // the reply itself is already in.
      const chosen = replyTray?.pictures() ?? [];
      const refused = chosen.length > 0 ? await sendPictures(publicID, chosen, { comment: posted.id }) : "";
      if (refused) toastError(i18n.t("pictures.someFailed", { reason: i18n.t(refused) }));
    }, "toast.replied");
  });

  scope?.querySelectorAll<HTMLButtonElement>("[data-remove-picture]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!(await askConfirm(i18n.t("pictures.remove"), i18n.t("pictures.confirmRemove")))) return;
      void act(() => removePicture(publicID, button.dataset.removePicture ?? ""), "pictures.removed");
    }),
  );

  // Typing narrows the list of reports to the titles that contain it. Hidden
  // options are what the house dropdown leaves out, so the picker shows the
  // same narrowing; the chosen one moves to the first that still matches.
  const search = scope?.querySelector<HTMLInputElement>("[data-merge-search]");
  const into = scope?.querySelector<HTMLSelectElement>("#merge-into");
  search?.addEventListener("input", () => {
    if (!into) return;
    const q = search.value.trim().toLocaleLowerCase();
    let first: HTMLOptionElement | null = null;
    for (const option of into.options) {
      option.hidden = q !== "" && !(option.textContent ?? "").toLocaleLowerCase().includes(q);
      if (!option.hidden && !first) first = option;
    }
    if (into.selectedOptions[0]?.hidden && first) {
      into.value = first.value;
      into.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // Nothing matches: nothing to merge into, and a button that looks ready
    // and does nothing is worse than one that says it cannot.
    const submit = scope?.querySelector<HTMLButtonElement>("form.merge [type=submit]");
    if (submit) submit.disabled = first === null;
  });
  const merge = scope?.querySelector<HTMLFormElement>("form.merge");
  merge?.addEventListener("submit", (event) => {
    event.preventDefault();
    const target = String(new FormData(merge).get("into") ?? "");
    if (!target || into?.selectedOptions[0]?.hidden) return;
    // The merged report now redirects, so the page it lands on is the survivor.
    void act(() => api.post(`${base}/merge`, { into: target }), "toast.merged");
  });
}

/** Storing the forge token, and showing where the forge should deliver. */
function wireCredentials(orgSlug: string): void {
  const form = root?.querySelector<HTMLFormElement>("form.credentials");
  if (!form) return;

  const errorLine = form.querySelector<HTMLParagraphElement>(".form-error");
  // A saved secret is dots: entering the field selects them, so the first key
  // replaces them and Delete empties them.
  form.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((field) =>
    field.addEventListener("focus", () => field.select()),
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    try {
      await api.post(
        `/api/orgs/${encodeURIComponent(orgSlug)}/credentials`,
        credentialsPayload(
          { token: String(data.get("token") ?? ""), webhook_secret: String(data.get("webhook_secret") ?? "") },
          { token: form.hasAttribute("data-has-token"), secret: form.hasAttribute("data-has-secret") },
        ),
      );
      // The address has a card of its own, and re-rendering fills it in. It
      // used to be printed at the foot of this form as well, which meant the
      // same value in two places on one screen.
      await render();
    } catch (err) {
      if (errorLine) {
        errorLine.textContent = i18n.t(err instanceof ApiError ? err.key : "error.internal");
        errorLine.hidden = false;
      }
    }
  });
}

/** Turning notifications on for this browser, trying one, and taking a device off the list. */
function wirePush(view: PushView | null, again: () => Promise<void>): void {
  if (!view) return;
  const fail = async (err: unknown) => {
    // Drawn again first, so the switch shows what is true, and the reason after it.
    await again();
    const line = root?.querySelector<HTMLParagraphElement>("[data-push-error]");
    if (!line) return;
    const key =
      err instanceof ApiError ? err.key : err instanceof Error && err.message === "push.permission_denied" ? "push.permissionDenied" : "error.internal";
    line.textContent = i18n.t(key);
    line.hidden = false;
  };

  root?.querySelector<HTMLInputElement>("[data-push-toggle]")?.addEventListener("change", async (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const on = input.checked;
    // Standing still while the browser and its push service answer, which can take a few seconds:
    // a second press in the middle would turn it off again.
    input.disabled = true;
    try {
      if (on) await enablePush();
      else await disablePush(view.thisDevice);
      await again();
    } catch (err) {
      await fail(err);
    }
  });
  root?.querySelectorAll<HTMLButtonElement>("[data-push-remove]").forEach((button) =>
    button.addEventListener("click", async () => {
      const id = Number(button.dataset.pushRemove);
      try {
        if (id === view.thisDevice) await disablePush(id);
        else await removePushDevice(id);
        await again();
      } catch (err) {
        await fail(err);
      }
    }),
  );
  root?.querySelector<HTMLButtonElement>("[data-push-test]")?.addEventListener("click", async () => {
    try {
      await testPush();
      toast(i18n.t("push.testSent"));
    } catch (err) {
      await fail(err);
    }
  });
}

/** Choosing where a board's team is told something arrived. */
/** The form of one channel of the list at `list`: saved there, tried at `test`, removed from there. */
function wireChannelForm(list: string, test: string, done: () => void): void {
  const id = root?.querySelector<HTMLFormElement>("form.channel")?.dataset.id;
  wireChannel(
    {
      save: (data) => (id ? api.put(`${list}/${id}`, data) : api.post(list, data)),
      test: (data) => api.post(test, data),
    },
    async () => done(),
  );
  root?.querySelector<HTMLButtonElement>("[data-channel-delete]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("action.delete"), i18n.t("channels.deleteConfirm")))) return;
    try {
      await api.del(`${list}/${id}`);
      done();
    } catch (err) {
      report(err);
    }
  });
}

function wireChannel(
  where: { save: (data: Record<string, unknown>) => Promise<unknown>; test: (data: Record<string, unknown>) => Promise<unknown> },
  saved?: () => Promise<void>,
): void {
  const form = root?.querySelector<HTMLFormElement>("form.channel");
  if (!form) return;

  const kind = form.querySelector<HTMLSelectElement>("#chan-kind");
  const fields = form.querySelector<HTMLDivElement>(".channel-fields");
  const mail = form.querySelector<HTMLDivElement>(".channel-mail");
  const serverNote = form.querySelector<HTMLParagraphElement>("[data-channel-server]");
  const pushNote = form.querySelector<HTMLParagraphElement>("[data-channel-push]");
  const errorLine = form.querySelector<HTMLParagraphElement>(".form-error");
  const result = form.querySelector<HTMLParagraphElement>(".channel-result");
  // On a page of its own the test is in the head, outside the form.
  const testButton = form.querySelector<HTMLButtonElement>("[data-channel-test]") ?? root?.querySelector<HTMLButtonElement>("[data-channel-test]");

  // Only the fields the chosen channel needs. Asking for a URL for an email
  // channel is a form arguing with the person filling it in; and the server's
  // channel has nothing to fill in here at all.
  const sync = () => {
    const value = kind?.value ?? "";
    if (fields) fields.hidden = value === "" || value === "smtp" || value === "server" || value === "push";
    if (mail) mail.hidden = value !== "smtp";
    if (serverNote) serverNote.hidden = value !== "server";
    if (pushNote) pushNote.hidden = value !== "push";
  };
  kind?.addEventListener("change", sync);
  sync();

  // The saved token is only the saved token of the kind of channel it was saved
  // for: another kind starts with none, so the dots go when the kind changes.
  const savedKind = form.dataset.kind ?? "";
  const tokenField = form.querySelector<HTMLInputElement>("#chan-token");
  const hadToken = () => form.hasAttribute("data-has-token") && (kind?.value ?? "") === savedKind;
  kind?.addEventListener("change", () => {
    if (tokenField && !hadToken() && secretChange(tokenField.value, true).action === "keep") tokenField.value = "";
    else if (tokenField && hadToken() && tokenField.value === "") tokenField.value = SECRET_MASK;
  });
  // Entering the field selects everything: the first key replaces the dots and
  // Delete empties them.
  tokenField?.addEventListener("focus", () => tokenField.select());

  const read = (): Record<string, unknown> => {
    const data = new FormData(form);
    const payload: Record<string, unknown> = channelPayload(
      {
        kind: String(data.get("kind") ?? ""),
        url: String(data.get("url") ?? ""),
        token: String(data.get("token") ?? ""),
        to: String(data.get("to") ?? ""),
      },
      hadToken(),
    );
    // A saved channel is named, so that its stored token can be the one tried.
    if (form.dataset.id) payload.id = Number(form.dataset.id);
    return payload;
  };
  // The failure stays beside the form as well as toasting: it is about what was
  // typed, and the fix is in the fields somebody is looking at.
  const fail = (err: unknown) => {
    if (result) result.hidden = true;
    if (errorLine) {
      errorLine.textContent = i18n.t(err instanceof ApiError ? err.key : "error.internal");
      errorLine.hidden = false;
    }
    report(err);
  };
  const clear = () => {
    if (errorLine) errorLine.hidden = true;
    if (result) result.hidden = true;
  };

  testButton?.addEventListener("click", async () => {
    clear();
    testButton.disabled = true;
    try {
      await where.test(read());
      if (result) {
        result.textContent = i18n.t("panel.channelTestSent");
        result.hidden = false;
      }
    } catch (err) {
      fail(err);
    } finally {
      testButton.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clear();
    try {
      await where.save(read());
      toast(i18n.t("panel.saved"));
      await saved?.();
    } catch (err) {
      fail(err);
    }
  });
}

/**
 * What the wizard is carrying between steps.
 *
 * In memory on purpose: a half-finished organisation is not something to leave
 * in a database, and a reload landing on step three of a form whose first two
 * steps no longer exist is worse than starting again.
 */
const draft: {
  forge: string;
  orgSlug: string;
  repoSlug: string;
  picture: string;
  logo: string;
  orgIcon: string;
  username: string;
  password: string;
  instance: string;
  claimed: boolean;
} = {
  forge: "none",
  orgSlug: "",
  repoSlug: "",
  // Chosen before the account exists, so held here and sent the moment it does.
  picture: "",
  logo: "",
  orgIcon: "",
  // The account and the installation's name, made at the last step.
  username: "",
  password: "",
  instance: "",
  claimed: false,
};

/**
 * Says what went wrong where it can be seen: the form's own line, else the first
 * on the screen that is not inside a closed dialog, else a notice.
 */
function showFormError(err: unknown, form?: HTMLFormElement): void {
  const line =
    form?.querySelector<HTMLParagraphElement>(".form-error") ??
    [...(root?.querySelectorAll<HTMLParagraphElement>(".form-error") ?? [])].find((l) => !l.closest("dialog:not([open])"));
  const words = i18n.t(err instanceof ApiError ? err.key : "error.internal");
  if (!line || !line.isConnected) {
    toastError(words);
    return;
  }
  line.textContent = words;
  line.hidden = false;
}

/**
 * The forge fields appear only when there is a forge, and their examples change
 * with it: an owner on GitHub and an owner on a self-hosted Forgejo look
 * nothing alike, and a single generic example teaches neither.
 */
function wireForgeChoice(rerender: (forge: string) => void): void {
  const select = root?.querySelector<HTMLSelectElement>("#org-forge");
  select?.addEventListener("change", () => {
    draft.forge = select.value;
    rerender(select.value);
  });
}

/** The line of an error on the way in: what happened, and for a lock, how long is left. */
function entranceError(err: unknown): string {
  if (!(err instanceof ApiError)) return i18n.t("error.internal");
  if (err.key === "error.too_many" && err.retryAfter > 0) {
    return i18n.t("error.too_many_wait", { time: lockTime(err.retryAfter, i18n.current) });
  }
  return i18n.t(err.key);
}

function showSetupStep(step: 1 | 2 | 3): void {
  show(
    views.setupWizard(step, text, {
      languages: availableLocales.map((l) => ({ code: l.code, name: `${l.flag} ${l.name}` })),
      language: i18n.current,
      theme: currentTheme(),
      picture: draft.picture,
      logo: draft.logo,
      username: draft.username,
      password: draft.password,
      instance: draft.instance,
    }),
  );

  if (step === 1) {
    // Applied as they are chosen, not on submit: a language you cannot read is
    // a poor way to ask whether you can read it.
    root?.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach((button) =>
      button.addEventListener("click", () => {
        applyTheme((button.dataset.themeChoice ?? "system") as Theme);
        void render();
      }),
    );
    root?.querySelector<HTMLSelectElement>("#setup-language")?.addEventListener("change", (e) => {
      void i18n.setLanguage((e.target as HTMLSelectElement).value).then(() => void render());
    });
    root?.querySelector<HTMLFormElement>("form.setup-preferences")?.addEventListener("submit", (event) => {
      event.preventDefault();
      go("/setup/account");
    });
    return;
  }

  if (step === 2) {
    const avatarFile = root?.querySelector<HTMLInputElement>("#avatar-file");
    root?.querySelector<HTMLButtonElement>("[data-pick-avatar]")?.addEventListener("click", () => avatarFile?.click());
    avatarFile?.addEventListener("change", async () => {
      const picked = await readAsDataURL(avatarFile.files?.[0]);
      if (picked === null) return;
      // Kept until the account exists: there is nobody to attach it to yet.
      draft.picture = picked;
      showSetupStep(2);
    });

    const form = root?.querySelector<HTMLFormElement>("form.setup-account");
    // Kept as typed: going back, or choosing a picture, draws this step again.
    form?.addEventListener("input", () => {
      const data = new FormData(form);
      draft.username = String(data.get("username") ?? "");
      draft.password = String(data.get("password") ?? "");
    });
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      draft.username = String(data.get("username") ?? "");
      draft.password = String(data.get("password") ?? "");
      const problem = accountProblem(draft.username, draft.password, String(data.get("password_again") ?? ""));
      if (problem) return showFormError(new ApiError(400, problem));
      go("/setup/instance");
    });
    return;
  }

  const logoFile = root?.querySelector<HTMLInputElement>("#logo-file");
  root?.querySelector<HTMLButtonElement>("[data-pick-logo]")?.addEventListener("click", () => logoFile?.click());
  logoFile?.addEventListener("change", async () => {
    const picked = await readAsDataURL(logoFile.files?.[0]);
    if (picked === null) return;
    draft.logo = picked;
    showSetupStep(3);
  });

  const form = root?.querySelector<HTMLFormElement>("form.setup-instance");
  form?.addEventListener("input", () => {
    draft.instance = String(new FormData(form).get("name") ?? "");
  });
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    draft.instance = String(new FormData(form).get("name") ?? "");
    go("/setup/review");
  });
}

/**
 * The summary, and the one place the account is made: nothing exists before
 * "Create" is pressed. A reload has lost what was typed, so it starts over.
 */
function showSetupReview(): void {
  if (!draft.username || !draft.password) return go("/setup/account");
  show(
    views.setupReview(text, {
      username: draft.username,
      instance: draft.instance,
      language: availableLocales.find((l) => l.code === i18n.current)?.name ?? i18n.current,
      theme: currentTheme(),
      picture: draft.picture,
      logo: draft.logo,
    }),
  );
  const form = root?.querySelector<HTMLFormElement>("form.setup-review");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      // Once the account exists, pressing again only finishes what is left, also
      // after going back to put right what was refused.
      if (!draft.claimed) {
        await api.post("/api/setup", { username: draft.username, password: draft.password });
        draft.claimed = true;
      }
      if (draft.picture) await api.post("/api/me/avatar", { avatar: draft.picture }).catch(() => undefined);
      await api.post("/api/instance", { name: draft.instance, logo: draft.logo, accent: "" });
      me = await api.get<Me>("/api/me");
      draft.password = "";
      // Read again: it is held for the life of the page, and would go on
      // saying LastHelp after somebody had just named their installation.
      instanceLoaded = false;
      go("/setup/done");
    } catch (err) {
      showFormError(err);
      if (button) button.disabled = false;
    }
  });
}

function showSetupDone(): void {
  show(views.setupDone(text, instanceLogo));
}

async function showOrganizationWizard(step: 1 | 2): Promise<void> {
  if (!(await requireAdministrator())) return;
  await showInShell(views.organizationWizard(step, text, draft.forge, draft.orgIcon), "/panel/new");
  // Kept in the draft: changing the forge draws this step again.
  wireIconPicker((icon) => {
    draft.orgIcon = icon;
  });

  if (step === 1) {
    wireForgeChoice((forge) => {
      draft.forge = forge;
      showOrganizationWizard(1);
    });
  }

  root?.querySelector<HTMLFormElement>("form.setup-organization")?.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget as HTMLFormElement);
      draft.forge = String(data.get("forge") ?? "none");
      draft.orgSlug = String(data.get("slug") ?? "");
      try {
        await api.post("/api/organizations", {
          name: String(data.get("name") ?? ""),
          slug: draft.orgSlug,
          forge: draft.forge,
          base_url: String(data.get("base_url") ?? ""),
          forge_owner: String(data.get("forge_owner") ?? ""),
          icon: draft.orgIcon,
          private: data.get("private") !== null,
        });
        draft.orgIcon = "";
        go(draft.forge === "none" ? `/panel/${draft.orgSlug}` : "/panel/new/connection");
      } catch (err) {
        showFormError(err);
      }
    },
  );

  root?.querySelector<HTMLFormElement>("form.setup-token")?.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget as HTMLFormElement);
      const token = String(data.get("token") ?? "");
      try {
        if (token) {
          await api.post(`/api/orgs/${encodeURIComponent(draft.orgSlug)}/credentials`, { token });
        }
        go(`/panel/${draft.orgSlug}`);
      } catch (err) {
        showFormError(err);
      }
    },
  );
}

async function showRepositoryWizard(orgSlug: string): Promise<void> {
  if (!(await requireOwner(orgSlug))) return;
  const body = await api.get<{
    organization: OrganizationSummary & { forge?: string };
  }>(`/api/orgs/${encodeURIComponent(orgSlug)}/repos`);
  const panel = await api.get<views.OrganizationPanel>(`/api/orgs/${encodeURIComponent(orgSlug)}/panel`).catch(() => null);
  await showInShell(views.repositoryWizard(body.organization, text, panel?.server_channel), `/panel/${orgSlug}`);
  wireIconPicker();
  wireProjectOptions(panel?.server_channel);
  onSubmit("form.setup-repository", async (data) => {
    await api.post(`/api/orgs/${encodeURIComponent(orgSlug)}/repositories`, newProjectBody(data));
    go(`/panel/${orgSlug}`);
  });
}

async function showSignIn(): Promise<void> {
  const status = await api.get<Status>("/api/status");
  // A fresh instance is claimed through the wizard, which starts by asking
  // which language to say the rest of it in.
  if (status.needs_setup) return go("/setup");
  show(views.signInForm(text, { name: instanceName, logo: instanceLogo }, status.passkeys));

  const form = root?.querySelector<HTMLFormElement>("form.auth");
  const errorLine = root?.querySelector<HTMLParagraphElement>(".form-error");
  offerPasskeys(errorLine ?? null);

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    // `username`, which is what the field is called. It read `email` — the name
    // from before the rename — so every sign-in sent an empty username and was
    // told one was needed, on a form where it was plainly filled in. The two
    // sides of a rename, and only one of them moved.
    const payload = {
      username: String(data.get("username") ?? ""),
      password: String(data.get("password") ?? ""),
      remember: data.get("remember") !== null,
    };
    try {
      // Not /api/setup: a fresh instance was sent to the wizard above, so that
      // branch could never be taken. A branch nothing can reach is a branch
      // nobody tests.
      const answer = await api.post<{ two_step?: boolean; challenge?: string }>("/api/session", payload);
      // An account with a second step answers with a challenge and no session.
      if (answer?.two_step && answer.challenge) {
        askSecondStep(answer.challenge);
        return;
      }
      me = await api.get<Me>("/api/me");
      go("/panel");
    } catch (err) {
      if (errorLine) {
        errorLine.textContent = entranceError(err);
        errorLine.hidden = false;
      }
    }
  });
}

/** Whether "Remember me" is ticked on the sign-in card. */
function rememberMe(): boolean {
  return root?.querySelector<HTMLInputElement>("#auth-remember")?.checked ?? false;
}

/** The passkey request the username field's suggestions are waiting on, so the key can take over from it. */
let passkeyWaiting: AbortController | null = null;

/**
 * Passkeys on the sign-in card, without a second big button: a square key beside "Sign in", quieter
 * than it, and the account's passkeys among the username field's own suggestions where the browser
 * can list them. Only where a passkey can work at all — https with a name, or localhost — so nobody
 * is shown a key that cannot open anything.
 */
function offerPasskeys(errorLine: HTMLParagraphElement | null): void {
  const field = root?.querySelector<HTMLInputElement>("#auth-username");
  const key = root?.querySelector<HTMLButtonElement>("[data-passkey-signin]");
  const row = root?.querySelector<HTMLElement>("[data-passkey-row]");
  if (!field || !key || !row || !passkeysSupported(window)) return;
  row.hidden = false;

  const fail = (err: unknown) => {
    const message = err instanceof ApiError ? entranceError(err) : i18n.t("error.passkey_refused");
    if (err instanceof ApiError && err.key === "error.passkey_unavailable") row.hidden = true;
    if (errorLine) {
      errorLine.textContent = message;
      errorLine.hidden = false;
    }
  };
  key.addEventListener("click", () => void passkeySignIn("button").catch(fail));

  // The suggestions: the browser keeps this request open and answers it when a passkey is picked
  // from the list under the field. A browser that cannot do it keeps the key alone.
  field.autocomplete = "username webauthn";
  const pkc = window.PublicKeyCredential as unknown as { isConditionalMediationAvailable?: () => Promise<boolean> };
  void pkc.isConditionalMediationAvailable?.().then((yes) => {
    if (yes) void passkeySignIn("conditional").catch(fail);
  });
}

/** Asks the browser for a passkey and signs in with it: from the key, or from the field's suggestions. */
async function passkeySignIn(how: "button" | "conditional"): Promise<void> {
  passkeyWaiting?.abort();
  const control = new AbortController();
  passkeyWaiting = control;
  const options = requestOptionsFromServer(await api.post<Record<string, unknown>>("/api/session/passkey/begin", {}));
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.get({
      publicKey: options as unknown as PublicKeyCredentialRequestOptions,
      signal: control.signal,
      ...(how === "conditional" ? { mediation: "conditional" as CredentialMediationRequirement } : {}),
    })) as PublicKeyCredential | null;
  } catch (err) {
    // Closing the browser's dialog, or the key taking over from the suggestions, is a choice.
    const name = (err as { name?: string } | null)?.name;
    if (name === "NotAllowedError" || name === "AbortError") return;
    throw err;
  }
  if (!credential) return;
  const res = credential.response as AuthenticatorAssertionResponse;
  await api.post(
    "/api/session/passkey/finish",
    { remember: rememberMe(), ...assertionToFinishBody({
      rawId: credential.rawId,
      clientDataJSON: res.clientDataJSON,
      authenticatorData: res.authenticatorData,
      signature: res.signature,
      userHandle: res.userHandle,
    }) },
  );
  passkeyWaiting = null;
  me = await api.get<Me>("/api/me");
  go("/panel");
}

/**
 * The code that finishes a sign-in which passed the password. A code from the
 * app or, switched to, a recovery code; back goes to the password, and so does a
 * challenge that ran out.
 */
function askSecondStep(challenge: string): void {
  const passwordForm = root?.querySelector<HTMLFormElement>("form.auth");
  const form = root?.querySelector<HTMLFormElement>("form.auth-code");
  const input = form?.querySelector<HTMLInputElement>("#auth-code");
  const errorLine = form?.querySelector<HTMLParagraphElement>(".form-error");
  if (!passwordForm || !form || !input) return;
  let recovery = false;

  const words = () => {
    const set = (selector: string, key: string) => {
      const el = form.querySelector<HTMLElement>(selector);
      if (el) el.textContent = i18n.t(key);
    };
    set("[data-code-hint]", recovery ? "twoStep.enterRecovery" : "twoStep.enterCode");
    set("[data-code-label]", recovery ? "twoStep.recoveryCode" : "twoStep.code");
    set("[data-code-switch]", recovery ? "twoStep.useApp" : "twoStep.useRecovery");
    input.inputMode = recovery ? "text" : "numeric";
  };
  const back = (key?: string) => {
    form.hidden = true;
    passwordForm.hidden = false;
    const line = passwordForm.querySelector<HTMLParagraphElement>(".form-error");
    if (line) {
      line.textContent = key ? i18n.t(key) : "";
      line.hidden = !key;
    }
    passwordForm.querySelector<HTMLInputElement>("#auth-password")?.focus();
  };

  // The same card, the same size: nothing jumps between the two steps.
  const card = form.querySelector<HTMLElement>(".wizard-card");
  const height = passwordForm.querySelector<HTMLElement>(".wizard-card")?.offsetHeight;
  if (card && height) card.style.minBlockSize = `${height}px`;
  passwordForm.hidden = true;
  form.hidden = false;
  input.value = "";
  if (errorLine) errorLine.hidden = true;
  words();
  input.focus();
  // A code pasted whole goes on by itself.
  input.onpaste = () => setTimeout(() => {
    if (!recovery && /^[0-9]{6}$/.test(normalizeCode(input.value))) form.requestSubmit();
  });

  // Fresh listeners each time: the form is drawn anew with the sign-in page, and
  // a second password step must not stack a second submit on the same one.
  form.onsubmit = async (event) => {
    event.preventDefault();
    const code = normalizeCode(input.value);
    if (!code) return;
    try {
      await api.post("/api/session/second-step", { challenge, code, remember: rememberMe() });
      me = await api.get<Me>("/api/me");
      go("/panel");
    } catch (err) {
      const key = err instanceof ApiError ? err.key : "error.internal";
      if (key === "error.sign_in_expired") return back(key);
      if (errorLine) {
        errorLine.textContent = entranceError(err);
        errorLine.hidden = false;
      }
      // A six-digit code that missed is typed again; a recovery code stays for the fix.
      if (looksLikeAppCode(input.value)) input.value = "";
      input.focus();
    }
  };
  const switcher = form.querySelector<HTMLButtonElement>("[data-code-switch]");
  if (switcher)
    switcher.onclick = () => {
      recovery = !recovery;
      input.value = "";
      words();
      input.focus();
    };
  const backButton = form.querySelector<HTMLButtonElement>("[data-code-back]");
  if (backButton) backButton.onclick = () => back();
}

/** How far back the overview's chart goes. A choice for as long as the page is open, and never needed. */
let overviewDays = 30;

/** The overview on screen, so what "see more" opens can say how many there are in all. */
let shownOverview: Parameters<typeof views.overviewScreen>[0] | null = null;

/**
 * What one "see more" opens: asked of the server when it is pressed, never
 * before, so a page nobody digs into costs nothing beyond its own request.
 * Each answer comes from the listing or the detail the number was counted
 * from, which is what keeps the rows adding up to it.
 */
async function overviewDetail(name: string, board: string): Promise<detail.Filled> {
  const now = Math.floor(Date.now() / 1000);
  const reports = (query: string) => api.get<views.ReportsData>(`/api/reports?${query}`);
  const boards = async () => (await api.get<{ boards: detail.BoardDetail[] }>("/api/overview/boards")).boards;

  switch (name) {
    case "waiting": {
      // The reports and the comments are two lists on the server, as they are
      // on the review screen, and "waiting" is both of them.
      const [queue, messages] = await Promise.all([
        reports("moderation=pending&limit=50"),
        api.get<{ comments: views.WaitingComment[] }>("/api/panel/comments"),
      ]);
      queue.comments = messages.comments ?? [];
      return detail.waitingDetail(queue, now, text);
    }
    case "unanswered":
      return detail.unansweredDetail(await reports("reply=none&limit=50"), now, shownOverview?.unanswered ?? 0, text);
    case "replies":
      return detail.repliesDetail(await boards(), text);
    case "arrived":
      return detail.arrivedDetail(await boards(), text);
    case "voted":
      return detail.votedDetail(await reports("moderation=published&kind=idea&sort=votes&limit=20"), text);
    default: {
      const found = (await boards()).find((b) => `${b.org}/${b.repo}` === board);
      if (!found) throw new Error("no such repository");
      return detail.repoDetail(found, now, text);
    }
  }
}

/**
 * What a day of the chart was, in the reader's own language: the day, the two
 * kinds and what arrived in all. The numbers come from the column that was
 * drawn; the words and the formats come from here, which is where the
 * catalogue is.
 */
function describeDay(point: DOMStringMap): string {
  const day = Number(point.day ?? 0);
  const kinds: Array<[string, string]> = [
    ["idea", point.idea ?? "0"],
    ["bug", point.bug ?? "0"],
  ];
  const rows = kinds
    .map(
      ([kind, n]) => `<div class="tip-row"><i class="ov-key ${kind}"></i>${escapeHTML(i18n.t(`kind.${kind}`))}
        <b>${escapeHTML(i18n.number(Number(n)))}</b></div>`,
    )
    .join("");
  return `<div class="tip-day">${escapeHTML(day > 0 ? i18n.date(day) : "")}</div>${rows}
    <div class="tip-row total">${escapeHTML(i18n.t("overview.reports"))}
      <b>${escapeHTML(i18n.number(Number(point.reports ?? 0)))}</b></div>`;
}

/**
 * The chart's range buttons. One listener on the page's own body, which is
 * replaced every time the screen is drawn, so they never pile up; choosing a
 * range asks the server again and redraws the chart and nothing around it.
 */
function wireOverview(): void {
  attachTrendHover(root, describeDay);
  const dialog = root?.querySelector<HTMLDialogElement>("#ov-modal");
  dialog?.addEventListener("click", (event) => {
    // The backdrop is the dialog element itself; its content is its children.
    if (event.target === dialog || (event.target as Element).closest("[data-ov-close]")) dialog.close();
  });
  const body = root?.querySelector<HTMLElement>(".ov-body");
  // A tile that is a button for the eye is one for the keyboard too: Enter and
  // Space press it, as they press the real thing.
  body?.addEventListener("keydown", (event) => {
    if (!isEnter(event) && event.key !== " ") return;
    const tile = (event.target as Element).closest<HTMLElement>('[role="button"][data-ov-open]');
    if (!tile) return;
    event.preventDefault();
    tile.click();
  });
  body?.addEventListener("click", async (event) => {
    const opener = (event.target as Element).closest<HTMLElement>("[data-ov-open]");
    if (opener && dialog) {
      const heading = dialog.querySelector<HTMLElement>("#ov-modal-title");
      const count = dialog.querySelector<HTMLElement>("[data-ov-count]");
      const content = dialog.querySelector<HTMLElement>("[data-ov-body]");
      if (!heading || !count || !content) return;
      try {
        const filled = await overviewDetail(opener.dataset.ovOpen ?? "", opener.dataset.board ?? "");
        heading.textContent = filled.title;
        count.hidden = !filled.count;
        count.textContent = filled.count ?? "";
        content.innerHTML = filled.body;
        dialog.showModal();
      } catch {
        toastError(i18n.t("error.internal"));
      }
      return;
    }
    const button = (event.target as Element).closest<HTMLElement>("[data-days]");
    if (!button) return;
    const days = Number(button.dataset.days);
    if (days === overviewDays) return;
    const next = await api
      .get<Parameters<typeof views.overviewScreen>[0]>(`/api/overview?days=${days}`)
      .catch(() => null);
    const card = body.querySelector<HTMLElement>('[data-ov="activity"]');
    if (!next || !card) return;
    overviewDays = days;
    card.outerHTML = views.overviewActivity(next, text);
    attachTrendHover(body, describeDay);
  });
}

async function showPanel(): Promise<void> {
  me = await api.get<Me>("/api/me").catch(() => null);
  if (!me) return go("/sign-in");
  // Who is signed in changed, so the nav has to be redrawn: it was rendered
  // before this ran and still says "sign in".
  renderNav();

  const data = await api
    .get<Parameters<typeof views.overviewScreen>[0]>(`/api/overview?days=${overviewDays}`)
    .catch(() => null);

  if (!data) {
    // No role anywhere: nothing to summarise, and nobody to show it to but
    // the administrator who could grant one.
    await showInShell(
      `<h1 class="visually-hidden">${escapeHTML(i18n.t("shell.overview"))}</h1>` +
        views.emptyState(i18n.t("overview.noRoles"), icons.person(28)),
      "/panel",
    );
    return;
  }
  // A team told through Push hears nothing from a browser that is not on its list. Said only where it can be
  // acted on: a browser that cannot take part, or has said no, has nothing to turn on from here. The list is
  // read after the quiet re-adding of a browser that was forgotten, or it would be told off for nothing.
  let pushOff = false;
  if (data.push_boards > 0) {
    await resyncOnce();
    const push = await loadPush().catch(() => null);
    pushOff = push !== null && push.support === "ready" && push.thisDevice === null;
  }
  await showInShell(views.overviewScreen(data, text, undefined, pushOff), "/panel");
  shownOverview = data;
  wireOverview();
}

/**
 * The panel's own listing of reports.
 *
 * The filters live in the address rather than in a variable: a view somebody
 * has narrowed down is then something they can bookmark, reload and send to
 * whoever else looks after that board. Every control writes the address and
 * the screen redraws from it, so there is one source of truth for what is on
 * screen instead of two that drift.
 */
/**
 * Reviewing what is waiting.
 *
 * A place, not a layer: it has its own address, so a filtered view can be sent
 * to somebody and a reload lands back on it. An overlay could do neither.
 *
 * Everything on screen is read from the address — the mode, what is chosen and
 * every narrowing of the archive — so there is one source of truth for what is
 * shown instead of a variable and an address that drift apart.
 */
const REVIEW_PAGE = 50;

/**
 * The repositories whose reports are folded away in the archive. A convenience of
 * this browser, kept between visits and never needed: without storage every
 * heading simply starts open.
 */
const FOLDED_KEY = "lasthelp.review.folded";
const foldedRepositories = new Set<string>(
  (() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]");
      return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  })(),
);

/** Whether the search box had the cursor when the screen was last redrawn. */
let reviewSearching = false;

function leaveReview(): void {
  go(reviewCameFrom);
}

async function showReview(): Promise<void> {
  me = await api.get<Me>("/api/me").catch(() => null);
  if (!me) return go("/sign-in");

  const query = new URLSearchParams(location.search);
  // The door in the bar names no mode: it lands on what is waiting when
  // something is, and on everything when nothing is — an empty queue is not
  // where somebody opening "Reports" wants to be. The tabs always name theirs.
  const waiting = (me.pending?.reports ?? 0) + (me.pending?.messages ?? 0);
  const asked = query.get("mode");
  const mode = asked === "all" ? "all" : asked === "pending" ? "pending" : waiting > 0 ? "pending" : "all";
  const filters: views.ReportFilters = {
    moderation: "",
    kind: "",
    status: "",
    state: "",
    outcome: "",
    reply: "",
    assignee: "",
    board: "",
    sort: "",
    age: "",
    q: "",
  };
  if (mode === "all") {
    for (const key of Object.keys(filters) as (keyof views.ReportFilters)[]) {
      filters[key] = query.get(key) ?? "";
    }
  }

  const ask = (offset: number) => {
    const params = new URLSearchParams(
      mode === "pending" ? { moderation: "pending" } : { ...filters },
    );
    for (const [key, value] of [...params.entries()]) if (value === "") params.delete(key);
    params.set("limit", String(REVIEW_PAGE));
    params.set("offset", String(offset));
    return api.get<views.ReportsData>(`/api/reports?${params.toString()}`);
  };

  const data = await ask(0).catch(() => null);
  if (!data) {
    show(views.failureScreen(i18n.t("error.forbidden"), text));
    return;
  }

  // Messages only in the pending mode, and that is not the old screen's rule
  // in disguise: there they vanished when an unrelated report filter moved,
  // which made a whole queue look like it answered a question it did not.
  // Here the two modes ARE the question — what is waiting, or everything ever
  // — and a message that has been dealt with is not waiting.
  if (mode === "pending") {
    data.comments = await waitingMessages();
  }

  const rows = data.items ?? [];
  const view: views.ReviewView = {
    mode,
    chosen:
      query.get("at") ??
      rows[0]?.public_id ??
      (data.comments?.[0] ? `c:${data.comments[0].id}` : ""),
    filters,
    more: rows.length === REVIEW_PAGE,
    now: Math.floor(Date.now() / 1000),
    waiting,
    folded: foldedRepositories,
  };

  show(views.reviewScreen(data, view, text));
  renderNav();
  await wireReview(data, view, ask);
}

async function waitingMessages(fallback: views.WaitingComment[] = []): Promise<views.WaitingComment[]> {
  const body = await api
    .get<{ comments: views.WaitingComment[] }>("/api/panel/comments")
    .catch(() => ({ comments: fallback }));
  return body.comments ?? [];
}

/**
 * The two panes, the keyboard, and what a decision does.
 *
 * A decision removes the row and moves to the next one rather than redrawing
 * the screen: the list is what somebody is working down, and rebuilding it
 * puts them back at the top after every single item.
 */
async function wireReview(
  data: views.ReportsData,
  view: views.ReviewView,
  ask: (offset: number) => Promise<views.ReportsData>,
): Promise<void> {
  const screen = root?.querySelector<HTMLElement>(".review");
  const list = root?.querySelector<HTMLElement>("[data-list]");
  const pane = root?.querySelector<HTMLElement>("[data-detail]");
  const rowOf = (id: string) => data.items.find((r) => r.public_id === id) ?? null;
  // A message is selected by "c:<id>", which is not a report's public id: the
  // list holds both kinds and the pane has to draw whichever was chosen.
  const commentOf = (id: string) =>
    id.startsWith("c:")
      ? ((data.comments ?? []).find((c) => String(c.id) === id.slice(2)) ?? null)
      : null;
  // What the pane needs for a report: the whole of it, what this account may
  // do to it, and — once per board — the reports it could be merged into.
  // Kept once asked for, and dropped when the report changes: stepping back to
  // a row already read asks the server nothing, and two reads of the same row
  // at once — arriving, then a click on it — share the one request.
  const teams = new Map<string, ReturnType<typeof fetchTeam>>();
  const loadTeam = (id: string) => {
    let kept = teams.get(id);
    if (!kept) {
      kept = fetchTeam(id);
      teams.set(id, kept);
      kept.catch(() => teams.delete(id));
    }
    return kept;
  };
  async function fetchTeam(id: string) {
    // One request per report: what this account may do to it comes inside.
    const item = await api.get<ItemDetail>(`/api/items/${encodeURIComponent(id)}`);
    const allowed = item.team ?? { current: item.status, statuses: [] };
    const board = item.repository ? `${item.repository.organization?.slug ?? ""}/${item.repository.slug}` : "";
    return { item, allowed, others: (await mergeCandidates(board)).filter((o) => o.public_id !== id) };
  }

  // On a phone there is no room for the detail beside the list, so a chosen
  // row opens it as a drawer from the trailing edge. Only a tap opens it: arriving on the
  // screen, or a decision moving to the next row, keeps the list in view.
  const narrow = () => window.matchMedia("(max-width: 640px)").matches;
  const reading = (on: boolean) => screen?.classList.toggle("reading", on);

  // What the pane is showing. Choosing the same row again leaves it alone: the
  // pane may be holding a half-written edit or reply, and drawing it again
  // would throw that away.
  let shown = "";
  const draw = async (id: string, settle = false, force = false) => {
    if (!pane) return;
    if (id === shown && !force) return;
    const note = commentOf(id);
    if (note) {
      pane.innerHTML = views.reviewDetail(text, note);
      shown = id;
      return;
    }
    const row = rowOf(id);
    if (!row) {
      pane.innerHTML = views.reviewDetail(text);
      shown = "";
      return;
    }
    // Walking with the keys, once the selection has settled: a held arrow
    // passes a row every few milliseconds, and reading each one would reach
    // the server's per-address ceiling. A row only passed over is never asked
    // for. Arriving, clicking or deciding reads at once.
    if (settle && !teams.has(id)) {
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      if (view.chosen !== id) return;
    }
    // The report as the team works on it — edit, delete, status, issue, the
    // conversation — not a read-only summary with its door somewhere else.
    const team = await loadTeam(id).catch((err) => {
      report(err);
      return null;
    });
    // Another row may have been chosen while this one loaded, or another read
    // of this one drew it first.
    if (view.chosen !== id || !team || (id === shown && !force)) return;
    pane.innerHTML = `<div class="rev-team">${views.itemTeamView(
      team.item,
      team.allowed,
      team.others,
      text,
      repliesTakePictures(team.item) ? PICTURES_ON_A_MESSAGE : 0,
    )}</div>`;
    shown = id;
    wireVote(id, pane);
    const changed = async () => {
      teams.delete(id);
      // The row wears what changed — its title, its status — and the pane
      // is drawn again from the server, where the list stays put. One read
      // serves both.
      const fresh = await loadTeam(id).catch(() => null);
      const at = data.items.find((r) => r.public_id === id);
      if (fresh && at) {
        at.title = fresh.item.title;
        at.body = fresh.item.body;
        at.status = fresh.item.status;
        at.revision = fresh.item.revision;
        const people = fresh.item.team?.people ?? [];
        const who = people.length > 1 ? people.find((p) => p.id === fresh.item.team?.assignee) : undefined;
        at.assignee = who && { name: who.name, me: who.me };
        if (fresh.item.moderation) at.moderation = fresh.item.moderation;
        redrawList();
      }
      await draw(id, false, true);
      await refresh();
    };
    wireTeamItem(id, team.item, {
      scope: pane,
      changed,
      deleted: () => drop(id),
      // What is waiting goes through the queue's own decision, which moves on
      // to the next row. Anything else — approving a report rejected last
      // week — is a change like any other, and stays where it is.
      moderate: async (state) => {
        if (rowOf(id)?.moderation === "pending") return decide(state);
        const word = await spamWord(state, team.item);
        if (!word) return;
        try {
          await api.post(`/api/items/${encodeURIComponent(id)}/moderation`, { state, revision: team.item.revision ?? 0, ...word });
          await changed();
        } catch (err) {
          report(err);
          if (err instanceof ApiError && err.key === "error.report_changed") await changed();
        }
      },
    });
  };

  // The list, drawn again where it stands: a row changed, and the scroll and
  // the selection stay where the person left them.
  const redrawList = () => {
    if (!list) return;
    const top = list.scrollTop;
    list.innerHTML = views.reviewList(data, view, text);
    list.scrollTop = top;
    bulk.repaint();
  };

  const select = (id: string, settle = false) => {
    view.chosen = id;
    for (const el of root?.querySelectorAll<HTMLElement>("[data-pick]") ?? []) {
      el.classList.toggle("on", el.dataset.pick === id);
    }
    root?.querySelector<HTMLElement>(`[data-pick="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
    // The address follows the selection, so what somebody is looking at is
    // what they can send.
    const next = new URLSearchParams(location.search);
    next.set("at", id);
    history.replaceState({}, "", `/review?${next.toString()}`);
    void draw(id, settle);
  };

  // Deciding many at once. A mode the person enters with "Select": the rows that are waiting get a box, a row is ticked rather than
  // opened, and a bar at the foot of the list says how many and offers the three decisions. Rejecting and marking as spam ask once
  // more, because they are the ones that are hard to take back from a list.
  const bulk = (() => {
    const bar = root?.querySelector<HTMLElement>("[data-bulk]") ?? null;
    const toggle = root?.querySelector<HTMLElement>("[data-bulk-toggle]") ?? null;
    const counter = bar?.querySelector<HTMLElement>("[data-bulk-n]") ?? null;
    const all = bar?.querySelector<HTMLElement>("[data-bulk-all]") ?? null;
    const buttons = [...(bar?.querySelectorAll<HTMLButtonElement>("[data-bulk-do]") ?? [])];
    const picked = new Set<string>();
    let asking = "";
    let asked: ReturnType<typeof setTimeout> | undefined;
    const rows = () => [...(list?.querySelectorAll<HTMLElement>("[data-pending]") ?? [])];
    const label = (state: string) => (state === "published" ? "panel.approve" : state === "rejected" ? "panel.reject" : "panel.spam");
    const paint = () => {
      for (const el of rows()) {
        const on = picked.has(el.dataset.pick ?? "");
        el.classList.toggle("picked", on);
        el.setAttribute("aria-pressed", String(bulk.on && on));
      }
      const every = rows().length > 0 && rows().every((el) => picked.has(el.dataset.pick ?? ""));
      all?.setAttribute("aria-checked", String(every));
      if (counter) counter.textContent = text.t("board.selected", { count: text.number(picked.size) });
      for (const b of buttons) {
        b.disabled = picked.size === 0;
        const state = b.dataset.bulkDo ?? "";
        b.textContent = text.t(asking === state ? "board.confirm" : label(state));
        b.classList.toggle("confirming", asking === state);
      }
    };
    const stopAsking = () => {
      clearTimeout(asked);
      asking = "";
    };
    const api_ = {
      on: false,
      tick(id: string) {
        if (picked.has(id)) picked.delete(id);
        else picked.add(id);
        stopAsking();
        paint();
      },
      enter(on: boolean) {
        api_.on = on;
        picked.clear();
        stopAsking();
        list?.classList.toggle("selecting", on);
        if (bar) bar.hidden = !on;
        toggle?.setAttribute("aria-pressed", String(on));
        paint();
      },
      repaint: paint,
    };
    toggle?.addEventListener("click", () => api_.enter(!api_.on));
    bar?.querySelector("[data-bulk-cancel]")?.addEventListener("click", () => api_.enter(false));
    all?.addEventListener("click", () => {
      const every = rows().length > 0 && rows().every((el) => picked.has(el.dataset.pick ?? ""));
      if (every) picked.clear();
      else for (const el of rows()) picked.add(el.dataset.pick ?? "");
      stopAsking();
      paint();
    });
    for (const b of buttons) {
      b.addEventListener("click", async () => {
        const state = b.dataset.bulkDo ?? "";
        if (picked.size === 0) return;
        // Publishing is easy to undo; turning down is not, so it asks once more.
        if (state !== "published" && asking !== state) {
          asking = state;
          paint();
          asked = setTimeout(() => {
            asking = "";
            paint();
          }, 4000);
          return;
        }
        stopAsking();
        try {
          const done = await api.post<{ done: number; skipped: number; failed: number }>("/api/reports/bulk", {
            ids: [...picked],
            state,
            revisions: Object.fromEntries([...picked].map((id) => [id, rowOf(id)?.revision ?? 0])),
          });
          toast(
            [text.t("board.bulkDone", { count: text.number(done.done) }), ...(done.skipped + done.failed > 0 ? [text.t("board.bulkSkipped", { count: text.number(done.skipped + done.failed) })] : [])].join(" · "),
          );
        } catch (err) {
          report(err);
          return;
        }
        api_.enter(false);
        if (me) me = await api.get<Me>("/api/me").catch(() => me);
        renderNav();
        go(`/review${location.search || "?mode=pending"}`);
      });
    }
    return api_;
  })();

  // Delegated to the list, which survives a further page being drawn into it.
  list?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-pick]");
    // Selecting many: a row that is waiting is ticked, not opened, and one that is not waiting does nothing.
    if (row && bulk.on) {
      if (row.hasAttribute("data-pending")) bulk.tick(row.dataset.pick ?? "");
      return;
    }
    if (row) {
      select(row.dataset.pick ?? "");
      if (narrow()) reading(true);
      return;
    }
    const heading = target.closest<HTMLElement>("[data-fold]");
    if (heading) {
      const name = heading.dataset.fold ?? "";
      const shut = !foldedRepositories.has(name);
      if (shut) foldedRepositories.add(name);
      else foldedRepositories.delete(name);
      heading.classList.toggle("shut", shut);
      heading.setAttribute("aria-expanded", String(!shut));
      const body = heading.nextElementSibling;
      if (body instanceof HTMLElement) body.hidden = shut;
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...foldedRepositories]));
      } catch {
        // Not kept: the next visit starts open.
      }
      return;
    }
    if (target.closest("[data-more]")) void more();
    if (target.closest("[data-unfilter]")) go("/review?mode=all");
  });
  for (const el of root?.querySelectorAll<HTMLElement>("[data-mode]") ?? []) {
    el.addEventListener("click", () => go(`/review?mode=${el.dataset.mode}`));
  }
  root?.querySelector<HTMLElement>("[data-leave]")?.addEventListener("click", leaveReview);
  for (const el of root?.querySelectorAll<HTMLElement>("[data-shut]") ?? []) {
    el.addEventListener("click", () => reading(false));
  }

  // The archive's narrowings write the address and the screen redraws from
  // it. The chosen row is dropped: it may not be in what comes back.
  const narrowTo = (change: Partial<views.ReportFilters>) => {
    const next = new URLSearchParams({ mode: "all" });
    for (const [key, value] of Object.entries({ ...view.filters, ...change })) {
      if (value) next.set(key, String(value));
    }
    go(`/review?${next.toString()}`);
  };
  // Open and closed. Changing side drops the outcome and the status, which belong
  // to the side they were chosen on.
  for (const el of root?.querySelectorAll<HTMLElement>("[data-rstate]") ?? []) {
    el.addEventListener("click", () => narrowTo({ state: el.dataset.rstate ?? "", outcome: "", status: "" }));
  }
  // Everything else is the menu's: one question at a time, each written to the address.
  const filterBox = root?.querySelector<HTMLElement>(".rev-filter");
  filterBox?.addEventListener("fb-pick", (event) => {
    const { group, value } = (event as CustomEvent<FilterPick>).detail;
    narrowTo({ [group]: value });
  });
  // A menu with boxes to tick sends everything at once, when it is applied.
  filterBox?.addEventListener("fb-apply", (event) => narrowTo((event as CustomEvent<FilterApply>).detail.values));
  // A chip comes off by itself: one of several values of a group, or the group's only one.
  filterBox?.querySelectorAll<HTMLElement>("[data-fb-undo]").forEach((b) =>
    b.addEventListener("click", () => {
      const [name = "", value] = (b.dataset.fbUndo ?? "").split(":");
      if (value === undefined) return narrowTo({ [name]: "" });
      const rest = String(view.filters[name as keyof views.ReportFilters] ?? "")
        .split(",")
        .map((v) => (name === "status" && v === "closed" ? "done" : v))
        .filter((v) => v !== "" && v !== value);
      narrowTo({ [name]: rest.join(",") });
    }),
  );
  // What the team asks all the time stays in sight: whoever has had no reply, and what is one's own.
  filterBox?.querySelector<HTMLElement>("[data-rreply]")?.addEventListener("click", () => narrowTo({ reply: view.filters.reply === "none" ? "" : "none" }));
  filterBox?.querySelector<HTMLElement>("[data-rmine]")?.addEventListener("click", () => narrowTo({ assignee: view.filters.assignee === "me" ? "" : "me" }));
  filterBox?.querySelector<HTMLElement>("[data-fb-clear]")?.addEventListener("click", () =>
    narrowTo({ kind: "", moderation: "", status: "", board: "", outcome: "", reply: "", assignee: "", age: "" }),
  );
  const search = root?.querySelector<HTMLInputElement>("[data-q]");
  if (search) {
    search.addEventListener(
      "input",
      debounce(() => {
        reviewSearching = true;
        narrowTo({ q: search.value });
      }, 350),
    );
    // Typing is redrawn from the address like every other narrowing, so the
    // box is handed back the cursor where it was — otherwise every pause in
    // typing would throw the person out of the field they are typing in.
    //
    // Read and cleared here, once, rather than cleared on blur: replacing the
    // screen removes the old box, removing a focused element fires blur, and
    // that blur arrived before this line and wiped the flag it was about to
    // read.
    if (reviewSearching) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  }
  reviewSearching = false;

  // A further page, appended rather than navigated to: the rows already read
  // stay where they are, and so does the scroll.
  // It asks from what is still listed: what was decided has left the server's
  // queue too, so counting it would skip as many.
  const more = async () => {
    const page = await ask(data.items.length).catch((err) => {
      report(err);
      return null;
    });
    if (!page || !list) return;
    const listed = new Set(data.items.map((r) => r.public_id));
    data.items = [...data.items, ...(page.items ?? []).filter((r) => !listed.has(r.public_id))];
    view.more = (page.items ?? []).length === REVIEW_PAGE;
    const top = list.scrollTop;
    list.innerHTML = views.reviewList(data, view, text);
    list.scrollTop = top;
    bulk.repaint();
  };

  if (view.chosen) void draw(view.chosen);

  // Rows in a folded repository are not reachable by the arrow keys.
  const order = () =>
    [...(root?.querySelectorAll<HTMLElement>("[data-pick]") ?? [])].filter((el) => !el.closest(".rev-fold[hidden]"));
  const step = (by: number) => {
    const all = order();
    const at = all.findIndex((el) => el.dataset.pick === view.chosen);
    const next = all[Math.min(all.length - 1, Math.max(0, at + by))];
    if (next) select(next.dataset.pick ?? "", true);
  };

  const decide = async (state: string) => {
    const id = view.chosen;
    if (!id) return;
    const all = order();
    const at = all.findIndex((el) => el.dataset.pick === id);
    // Only what is waiting can be decided: in the archive a key press on a
    // report published last March would undo somebody's work by accident.
    const row = rowOf(id);
    if (!id.startsWith("c:") && row?.moderation !== "pending") return;
    // The version the pane is showing, or the one the list was drawn with when
    // the pane has not read it yet.
    const team = id.startsWith("c:") ? null : await teams.get(id)?.catch(() => null);
    const read = id.startsWith("c:") ? commentOf(id)?.revision : (team?.item.revision ?? row?.revision);
    // The word is asked for once spam has been said, and leaving the question
    // leaves the report as it was.
    const word = id.startsWith("c:") ? {} : await spamWord(state, team?.item);
    if (!word) return;
    try {
      const comment = id.startsWith("c:");
      await api.post(
        comment
          ? `/api/comments/${encodeURIComponent(id.slice(2))}/moderation`
          : `/api/items/${encodeURIComponent(id)}/moderation`,
        {
          state: comment && state === "spam" ? "rejected" : state,
          revision: read ?? 0,
          ...word,
        },
      );
    } catch (err) {
      report(err);
      // The author changed the message while it was open: read it again.
      if (err instanceof ApiError && err.key === "error.comment_changed") {
        await refresh();
        await draw(id, false, true);
        return;
      }
      if (err instanceof ApiError && err.key === "error.report_changed") {
        teams.delete(id);
        const fresh = await loadTeam(id).catch(() => null);
        if (fresh && row) {
          Object.assign(row, { title: fresh.item.title, body: fresh.item.body, revision: fresh.item.revision });
          redrawList();
        }
        await draw(id, false, true);
      }
      return;
    }
    if (view.mode === "all" && view.filters.moderation !== "pending") {
      // In the archive the row stays, wearing its new state: a row that
      // vanished would read as a report that was deleted. Unless the list is
      // filtered to what is waiting — a repository's queue is exactly that —
      // where a decided row no longer answers the filter, and staying would
      // leave it looking undecided.
      if (row) row.moderation = state;
      all[at]?.classList.toggle("out", state === "rejected" || state === "spam");
      teams.delete(id);
      void draw(id, false, true);
      await refresh();
      return;
    }
    drop(id);
  };

  // What a decision changes besides the row: the count in the bar, the one on
  // the tab and, in the queue, the messages still waiting. Asked of the server,
  // so work somebody else did meanwhile shows too.
  async function refresh(): Promise<void> {
    if (me) me = await api.get<Me>("/api/me").catch(() => me);
    renderNav();
    view.waiting = (me?.pending?.reports ?? 0) + (me?.pending?.messages ?? 0);
    const chip = root?.querySelector<HTMLElement>('[data-mode="pending"] .count-chip');
    if (chip) chip.textContent = text.number(view.waiting);
    if (view.mode !== "pending") return;
    data.comments = await waitingMessages(data.comments);
    redrawList();
  }

  // Gone from the list and from the data behind it, so stepping and counting
  // agree with what is on the screen; the next row is chosen. What a decision
  // does in the queue, and what deleting does anywhere.
  function drop(id: string): void {
    const ids = order().map((el) => el.dataset.pick ?? "");
    const at = ids.indexOf(id);
    const gone = rowOf(id);
    const slug = gone?.board ? `${gone.board.org}/${gone.board.repo}` : "";
    const held = data.counts?.waiting;
    if (gone?.moderation === "pending" && held?.[slug]) held[slug] -= 1;
    data.items = data.items.filter((r) => r.public_id !== id);
    if (id.startsWith("c:")) {
      data.comments = (data.comments ?? []).filter((c) => String(c.id) !== id.slice(2));
    }
    // Drawn again rather than taking one row out: a heading left with nothing
    // under it goes with its last report.
    redrawList();
    const listed = () => order().map((el) => el.dataset.pick ?? "");
    const choose = (wanted: (string | undefined)[]) => {
      const rows = listed();
      const next = wanted.find((pick) => pick && rows.includes(pick)) ?? rows[0];
      if (next) return select(next);
      view.chosen = "";
      if (pane) pane.innerHTML = views.reviewDetail(text);
      shown = "";
      reading(false);
    };
    choose([ids[at + 1], ids[at - 1]]);
    void (async () => {
      // The page ran out with more behind it: an empty list would say there
      // is nothing left.
      if (data.items.length === 0 && view.more) await more();
      await refresh();
      if (!data.items.some((r) => r.moderation === "pending")) {
        bulk.enter(false);
        root?.querySelector<HTMLElement>(".rev-select")?.remove();
      }
      if (!listed().includes(view.chosen)) choose([]);
    })();
  }

  // Delegated, because the detail pane is rewritten on every selection and a
  // listener bound to its buttons would die with them.
  pane?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (button) void decide(button.dataset.act ?? "");
  });

  reviewKeys?.();
  reviewKeys = keyboardFor({
    step,
    // While many are being selected a key is not a decision about the one that is open.
    decide: (state: string) => (bulk.on ? Promise.resolve() : decide(state)),
    // Escape closes the drawer first when one is open: on a phone it is the
    // thing in front, and leaving the whole screen from inside it would skip
    // a step the person can see.
    leave: () => (bulk.on ? bulk.enter(false) : screen?.classList.contains("reading") ? reading(false) : leaveReview()),
  });
}

/**
 * The reports a report can be merged into, per board, kept for a minute.
 *
 * Every report read in the pane needs its board's list, and the reports screen
 * is opened again and again: asked each time, it was a request per visit
 * against the per-address ceiling, for a list that changes when somebody
 * writes a report. At worst one that arrived this minute is not offered yet;
 * a change made here drops the list at once.
 */
const boardReports = new Map<string, { at: number; list: { public_id: string; title: string }[] }>();
const BOARD_REPORTS_MS = 60_000;

async function mergeCandidates(board: string): Promise<{ public_id: string; title: string }[]> {
  if (!board) return [];
  const kept = boardReports.get(board);
  if (kept && Date.now() - kept.at < BOARD_REPORTS_MS) return kept.list;
  const siblings = await api
    .get<views.ReportsData>(`/api/reports?${new URLSearchParams({ board, limit: "200" }).toString()}`)
    .catch(() => null);
  const list = (siblings?.items ?? []).map((r) => ({ public_id: r.public_id, title: r.title }));
  boardReports.set(board, { at: Date.now(), list });
  return list;
}

/** How long a selection has to stay before the pane asks the server for it. */
const SETTLE_MS = 150;

/** Set while the review screen is up, so its keys are removed when it is not. */
let reviewKeys: (() => void) | null = null;

function keyboardFor(on: {
  step: (by: number) => void;
  decide: (state: string) => Promise<void>;
  leave: () => void;
}): () => void {
  const handler = (event: KeyboardEvent) => {
    // Only on this screen. The listener is removed when the next one is drawn,
    // but a key pressed between the address changing and that draw would
    // otherwise decide something on a page nobody is looking at.
    if (location.pathname !== "/review") return;
    // Nor behind a dialog: the letter was meant for the question in front.
    if (document.querySelector("dialog[open]")) return;
    // Never while somebody is typing: a queue with single-letter shortcuts and
    // a search box is a queue that approves things while you look for one.
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
      if (event.key === "Escape") target.blur();
      return;
    }
    if (target?.isContentEditable) return;
    // Nor from a dropdown: its trigger is a button, and "p" pressed on the
    // filter somebody just used would publish whatever is chosen behind it.
    if (target?.closest(".sel")) {
      if (event.key === "Escape") target.blur();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    switch (event.key) {
      case "ArrowDown":
      case "j":
        event.preventDefault();
        on.step(1);
        break;
      case "ArrowUp":
      case "k":
        event.preventDefault();
        on.step(-1);
        break;
      case "p":
      case "P":
        event.preventDefault(); // or the letter is typed into the question it opens
        void on.decide("published");
        break;
      case "r":
      case "R":
        event.preventDefault(); // or the letter is typed into the question it opens
        void on.decide("rejected");
        break;
      case "s":
      case "S":
        event.preventDefault(); // or the letter is typed into the question it opens
        void on.decide("spam");
        break;
      case "Escape":
        on.leave();
        break;
    }
  };
  window.addEventListener("keydown", handler);
  return () => window.removeEventListener("keydown", handler);
}

/** The organisations, as cards, with the way to add one. */
async function showOrganizationsPanel(): Promise<void> {
  if (!(await requirePanel())) return;
  // The panel's list, not the public one: the organisations this person may
  // open, with what they are there and what is waiting in them.
  const list = await api.get<{ organizations: views.OrganizationRow[]; can_add: boolean; can_delete: boolean }>(
    "/api/panel/organizations",
  );

  await showInShell(
    views.organizationsScreen(list.organizations ?? [], { canAdd: list.can_add, canDelete: list.can_delete }, text) +
      // Each dialog only for whoever can open it: a form nobody may send is
      // one the server would refuse.
      (!list.can_add
        ? ""
        : views.modal(
        {
          id: "org-modal",
          title: text.t("panel.newOrganization"),
          lead: text.t("setup.orgLead"),
          body: views.iconField(text, "", "", "org-new-icon") + views.organizationFields(text, draft.forge),
          submit: text.t("auth.create"),
          formClass: "org-form",
        },
        text,
      )),
    "/panel/organizations",
  );


  onSubmit("form.org-form", async (data) => {
    await api.post("/api/organizations", {
      name: String(data.get("name") ?? ""),
      slug: String(data.get("slug") ?? ""),
      forge: String(data.get("forge") ?? "none"),
      base_url: String(data.get("base_url") ?? ""),
      forge_owner: String(data.get("forge_owner") ?? ""),
      icon: String(data.get("icon") ?? ""),
      private: data.get("private") !== null,
    });
    await render();
  });
  wireIconPicker();

  root?.querySelectorAll<HTMLButtonElement>("[data-delete-org]").forEach((button) =>
    button.addEventListener("click", async () => {
      const slug = button.dataset.deleteOrg ?? "";
      if (!(await askConfirm(i18n.t("org.delete"), i18n.t("organizations.confirmDelete", { name: button.dataset.name ?? slug })))) return;
      await api.del(`/api/orgs/${encodeURIComponent(slug)}`).catch(showFormError);
      await render();
    }),
  );

  // The forge fields follow the choice inside the modal too.
  const select = root?.querySelector<HTMLSelectElement>("#org-forge");
  const fields = root?.querySelector<HTMLDivElement>(".forge-fields");
  const sync = () => {
    if (fields) fields.hidden = (select?.value ?? "none") === "none";
  };
  select?.addEventListener("change", sync);
  sync();
}

/** What the word list is showing: the search and the page, kept while it reloads after a change. */
let wordView = { query: "", page: 0 };

/** The server's word list and what each check turned away. */
async function showAntiabuse(keep = false): Promise<void> {
  if (!(await requireAdministrator())) return;
  if (!keep) wordView = { query: "", page: 0 };
  const data = (await api.get<views.AntiabuseData>("/api/antiabuse").catch(() => null)) ?? {
    words: [],
    layers: [],
    max_words: 500,
    max_length: 60,
  };
  await showInShell(views.antiabuseScreen(data, text), "/panel/antiabuse");

  const current = data.words.map((w) => w.word);
  const results = root?.querySelector<HTMLElement>(".word-results");
  const search = root?.querySelector<HTMLInputElement>(".word-search input");
  if (search) search.value = wordView.query;

  const save = async (words: string[], to = wordView.page) => {
    await api.put("/api/antiabuse/words", { words });
    wordView.page = to;
    await showAntiabuse(true);
  };

  /** The rows for the current search and page, and what they do. */
  const draw = () => {
    if (!results) return;
    results.innerHTML = views.antiabuseWordRows(data.words, wordView, text);
    wire();
  };

  const wire = () => {
    results?.querySelectorAll<HTMLButtonElement>("[data-page]").forEach((button) =>
      button.addEventListener("click", () => {
        wordView.page = Number(button.dataset.page ?? 0);
        draw();
      }),
    );

    results?.querySelectorAll<HTMLButtonElement>("[data-remove-word]").forEach((button) =>
      button.addEventListener("click", async () => {
        const word = button.dataset.removeWord ?? "";
        if (!(await askConfirm(i18n.t("action.remove"), i18n.t("antiabuse.confirmRemove", { word })))) return;
        await save(current.filter((w) => w !== word)).catch(showFormError);
      }),
    );

    // Editing happens in the row itself: the word becomes a field with a tick and
    // a cross, and nothing else on the screen moves.
    results?.querySelectorAll<HTMLButtonElement>("[data-edit-word]").forEach((button) =>
      button.addEventListener("click", () => {
        const word = button.dataset.editWord ?? "";
        const row = button.closest<HTMLElement>(".settings-item");
        if (!row || row.querySelector("form.word-edit")) return;
        row.innerHTML = `<form class="word-edit">
            <input type="text" name="word" value="${escapeAttr(word)}" maxlength="${data.max_length}"
              aria-label="${escapeAttr(i18n.t("action.edit"))}" autocomplete="off" />
            <button class="icon-button" type="submit" title="${escapeAttr(i18n.t("action.save"))}"
              aria-label="${escapeAttr(i18n.t("action.save"))}">${icons.check()}</button>
            <button class="icon-button" type="button" data-cancel title="${escapeAttr(i18n.t("action.cancel"))}"
              aria-label="${escapeAttr(i18n.t("action.cancel"))}">${icons.close()}</button>
          </form>`;
        const form = row.querySelector<HTMLFormElement>("form.word-edit");
        const input = form?.querySelector<HTMLInputElement>("input");
        input?.focus();
        input?.select();
        row.querySelector("[data-cancel]")?.addEventListener("click", draw);
        input?.addEventListener("keydown", (event) => {
          if (event.key === "Escape") draw();
        });
        form?.addEventListener("submit", async (event) => {
          event.preventDefault();
          const edited = (input?.value ?? "").trim();
          if (edited === "" || edited === word) return draw();
          await save(current.map((w) => (w === word ? edited : w))).catch(showFormError);
        });
      }),
    );
  };

  search?.addEventListener("input", () => {
    wordView = { query: search.value, page: 0 };
    draw();
  });
  wire();
  if (wordView.query || wordView.page) draw();

  // A new word goes at the end of the list, so the page it lands on is the last
  // one: showing page one would look like nothing had been added.
  onSubmit("form.word-add", async (form) => {
    const word = String(form.get("word") ?? "").trim();
    if (word === "") return;
    wordView = { query: "", page: Number.MAX_SAFE_INTEGER };
    await save([...current, word], Number.MAX_SAFE_INTEGER);
  });
}

/** The channel every repository may choose, set once by whoever runs the server. */
function wireFailedJobs(again: () => Promise<void>): void {
  const act = (selector: string, run: (button: HTMLElement) => Promise<boolean>) =>
    root?.querySelectorAll<HTMLButtonElement>(selector).forEach((button) =>
      button.addEventListener("click", async () => {
        try {
          if (await run(button)) await again();
        } catch (err) {
          report(err);
        }
      }),
    );
  act("[data-job-retry]", async (b) => {
    await api.post(`/api/jobs/${b.dataset.jobRetry}/retry`, {});
    return true;
  });
  act("[data-job-discard]", async (b) => {
    if (!(await askConfirm(i18n.t("action.delete"), i18n.t("jobs.discardConfirm")))) return false;
    await api.del(`/api/jobs/${b.dataset.jobDiscard}`);
    return true;
  });
}

async function showNotifications(page = ""): Promise<void> {
  if (!(await requirePanel())) return;
  // Being told is for whoever is on a team: an account with no role has nothing that could reach it.
  if (!hasRole()) {
    go("/panel");
    return;
  }
  // What this account's devices are doing: left out of the page, not an error on it, when it cannot be read.
  const push = await loadPush().catch(() => null);
  // The channels every repository can choose are the administrator's alone, and so is the card that sets them.
  const channels = isAdministrator()
    ? ((await api.get<views.ServerChannels>("/api/notifications").catch(() => null)) ?? { channels: [], updates: false })
    : null;

  const known = channels?.channels.some((c) => String(c.id) === page);
  if (page && (!channels || !known)) return go("/panel/notifications");
  // What the server gave up on sending, which is the administrator's to try again.
  const failed =
    !page && isAdministrator()
      ? ((await api.get<{ jobs: views.FailedJob[] }>("/api/jobs/failed").catch(() => null))?.jobs ?? [])
      : [];
  await showInShell(views.notificationsScreen(channels, push, text, page, failed), "/panel/notifications");
  const again = () => showNotifications(page);
  if (page) {
    wireChannelForm("/api/notifications/channels", "/api/notifications/test", () => go("/panel/notifications"));
    return;
  }
  // The next channel, filled in under the list.
  wireChannelForm("/api/notifications/channels", "/api/notifications/test", () => void again());
  wirePush(push, again);
  wireFailedJobs(again);
  const box = root?.querySelector<HTMLInputElement>('[data-channel-updates] input[name="updates"]');
  box?.addEventListener("change", async () => {
    try {
      await api.put("/api/notifications", { updates: box.checked });
      toast(i18n.t("panel.saved"));
    } catch (err) {
      report(err);
      await again();
    }
  });
}

/** The name, the logo and the accent of this installation. */
async function showPersonalization(): Promise<void> {
  if (!(await requireAdministrator())) return;
  const answer = await api
    .get<{ name: string; logo: string; accent: string }>("/api/instance")
    .catch(() => null);
  // Only what this screen saves: sending the foot back would eat into the room
  // the request leaves for a logo.
  const instance = { name: answer?.name ?? "", logo: answer?.logo ?? "", accent: answer?.accent ?? "" };

  await showInShell(views.personalizationScreen(instance, text), "/panel/personalization");

  let logo = instance.logo;
  const logoFile = root?.querySelector<HTMLInputElement>("#logo-file");
  root?.querySelector<HTMLButtonElement>("[data-pick-logo]")?.addEventListener("click", () => logoFile?.click());
  logoFile?.addEventListener("change", async () => {
    const picked = await readAsDataURL(logoFile.files?.[0]);
    if (picked === null) return;
    logo = picked;
    await api.post("/api/instance", { ...instance, logo }).catch(showFormError);
    instanceLoaded = false;
    await render();
  });
  root?.querySelector<HTMLButtonElement>("[data-clear-logo]")?.addEventListener("click", async () => {
    await api.post("/api/instance", { ...instance, logo: "" }).catch(showFormError);
    instanceLoaded = false;
    await render();
  });
  // The accent swatches. Choosing one writes it into the form's hidden field,
  // which the Save button sends; the eighth takes any colour and wears it,
  // through a rule because this page's policy drops style attributes.
  const accentField = root?.querySelector<HTMLInputElement>("#accent");
  const swatches = [...(root?.querySelectorAll<HTMLElement>(".color-grid .accent-swatch") ?? [])];
  const choose = (chosen: HTMLElement | null, value: string) => {
    if (accentField) accentField.value = value;
    for (const s of swatches) {
      const on = s === chosen;
      s.classList.toggle("on", on);
      s.setAttribute("aria-checked", String(on));
    }
  };
  const paintCustom = (hex: string) =>
    setRule("accent-custom", /^#[0-9a-f]{6}$/i.test(hex) ? `.acc-custom.on{background:${hex}}` : undefined);
  const keep = async (accent: string) => {
    try {
      await api.post("/api/instance", { ...instance, logo, accent });
    } catch (err) {
      showFormError(err);
      return;
    }
    instanceLoaded = false;
    await render();
  };
  root?.querySelectorAll<HTMLButtonElement>("[data-accent]").forEach((b) =>
    b.addEventListener("click", () => {
      choose(b, b.dataset.accent ?? "");
      void keep(b.dataset.accent ?? "");
    }),
  );
  const customInput = root?.querySelector<HTMLInputElement>("[data-accent-custom]");
  if (customInput?.closest(".accent-swatch")?.classList.contains("on")) paintCustom(customInput.value);
  customInput?.addEventListener("input", () => {
    choose(customInput.closest<HTMLElement>(".accent-swatch"), customInput.value.toLowerCase());
    paintCustom(customInput.value);
  });
  // The colour wheel reports while it is being turned; it is kept when it is let go.
  customInput?.addEventListener("change", () => void keep(customInput.value.toLowerCase()));

  onSubmit("form.instance-settings", async (data) => {
    await api.post("/api/instance", {
      name: String(data.get("name") ?? ""),
      logo,
      accent: instance.accent,
    });
    instanceLoaded = false;
    await render();
  });
}

async function showPanelOrganization(orgSlug: string, page = ""): Promise<void> {
  me = await api.get<Me>("/api/me").catch(() => null);
  if (!me) return go("/sign-in");

  const base = `/api/orgs/${encodeURIComponent(orgSlug)}`;
  const data = await api.get<views.OrganizationPanel>(`${base}/panel`).catch(() => null);
  // Nobody with no board here learns anything from the address: the list of
  // organisations says which ones they may open.
  if (!data) return go("/panel/organizations");
  const team = data.can_manage
    ? await api
        .get<{ members: views.TeamMember[]; accounts: { username: string }[] }>(`${base}/team`)
        .catch(() => null)
    : null;
  const forge = data.organization.forge ?? "none";

  await showInShell(
    views.organizationScreen(data, team, me.username ?? "", location.origin, text, page) +
      // Only for whoever may add one: a dialog nobody can open is still a
      // form on the page, one the server would refuse.
      (!data.can_manage
        ? ""
        : views.modal(
        {
          id: "repo-modal",
          title: text.t("panel.newRepository"),
          lead: text.t("repo.lead"),
          body: views.projectForm(text, {
            options: defaultOptions(),
            mode: "create",
            forge,
            serverChannel: data.server_channel,
          }),
          submit: text.t("auth.create"),
          formClass: "repo-form",
          className: "project-modal",
        },
        text,
      ) +
      views.modal(
        {
          id: "member-modal",
          title: text.t("people.roles"),
          lead: text.t("org.editLead"),
          body: views.teamRolesFields(data, text),
          submit: text.t("action.save"),
          formClass: "member-form",
        },
        text,
      )),
    `/panel/${orgSlug}`,
  );

  wireCredentials(orgSlug);

  // The one value on this page that has to end up in another application.
  root?.querySelector<HTMLButtonElement>("[data-copy-webhook]")?.addEventListener("click", async (event) => {
    const address = root?.querySelector<HTMLElement>("[data-webhook]")?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(address);
      const button = event.currentTarget as HTMLButtonElement;
      const label = button.querySelector("span");
      if (label) label.textContent = i18n.t("action.copied");
    } catch {
      // No clipboard permission, or an insecure origin. The address is on the
      // screen and selectable, which is the fallback that always worked.
    }
  });

  onSubmit("form.repo-form", async (formData) => {
    await api.post(`${base}/repositories`, newProjectBody(formData));
    await render();
  });
  wireIconPicker();
  wireProjectOptions(data.server_channel);

  root?.querySelectorAll<HTMLButtonElement>("[data-delete-repo]").forEach((button) =>
    button.addEventListener("click", async () => {
      const slug = button.dataset.deleteRepo ?? "";
      if (!(await askConfirm(i18n.t("repo.delete"), i18n.t("organizations.confirmDeleteRepo", { name: button.dataset.name ?? slug })))) return;
      try {
        await api.del(`${base}/repos/${encodeURIComponent(slug)}`);
        await render();
      } catch (err) {
        showFormError(err);
      }
    }),
  );

  // The whole team is managed here: added with a role, changed with the pencil,
  // taken off with the bin. A role is one of two things — "owner" of the
  // organisation, or "repo:<slug>" for a collaborator on one repository — and
  // each is given or taken through the same endpoint.
  const setRole = (username: string, role: string, on: boolean) =>
    role === "owner"
      ? api.post(`${base}/team`, { username, repository: "", role: on ? "owner" : "" })
      : api.post(`${base}/team`, { username, repository: role.slice("repo:".length), role: on ? "collaborator" : "" });
  const rolesOf = (button: HTMLElement) => [
    ...(button.dataset.owner === "true" ? ["owner"] : []),
    ...(button.dataset.repos ?? "").split(" ").filter(Boolean).map((slug) => `repo:${slug}`),
  ];

  onSubmit("form.member-add", async (formData) => {
    await setRole(String(formData.get("username") ?? ""), String(formData.get("role") ?? ""), true);
    await render();
  });

  let member = "";
  let memberHad: string[] = [];
  root?.querySelectorAll<HTMLButtonElement>("[data-edit-member]").forEach((button) =>
    button.addEventListener("click", () => {
      member = button.dataset.editMember ?? "";
      memberHad = rolesOf(button);
      root?.querySelectorAll<HTMLInputElement>('form.member-form input[name="roles"]').forEach((box) => {
        box.checked = memberHad.includes(box.value);
      });
      openModal("member-modal");
    }),
  );
  onSubmit("form.member-form", async (formData) => {
    const want = formData.getAll("roles").map(String);
    // Given before taken: an owner turned into a collaborator is never, for a
    // moment, nobody on the team.
    await askingOnce(async () => {
      for (const role of want.filter((r) => !memberHad.includes(r))) await setRole(member, role, true);
      for (const role of memberHad.filter((r) => !want.includes(r))) await setRole(member, role, false);
    });
    await render();
  });

  root?.querySelectorAll<HTMLButtonElement>("[data-remove-member]").forEach((button) =>
    button.addEventListener("click", async () => {
      const username = button.dataset.removeMember ?? "";
      if (!(await askConfirm(i18n.t("org.removeMember"), i18n.t("org.confirmRemove", { name: username, organization: data.organization.name })))) return;
      try {
        await askingOnce(async () => {
          for (const role of rolesOf(button)) await setRole(username, role, false);
        });
        await render();
      } catch (err) {
        report(err);
      }
    }),
  );

  onSubmit("form.org-settings", async (formData) => {
    await api.patch(base, {
      name: String(formData.get("name") ?? ""),
      icon: String(formData.get("icon") ?? ""),
      private: formData.get("private") !== null,
    });
    toast(i18n.t("panel.saved"));
    await render();
  });

  root?.querySelector<HTMLButtonElement>("[data-delete-org]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("org.delete"), i18n.t("organizations.confirmDelete", { name: data.organization.name })))) return;
    try {
      await api.del(base);
      go("/panel/organizations");
    } catch (err) {
      report(err);
    }
  });
}

/**
 * A project's own questions, on its settings page: one dialog that adds a
 * question or edits one, and the buttons on each row to move and remove it.
 * Every change redraws the page from what the server now says.
 */
function wireQuestions(base: string, fields: Question[]): void {
  const dialog = root?.querySelector<HTMLDialogElement>("#question-modal");
  const form = dialog?.querySelector<HTMLFormElement>("form.question-form");
  if (!dialog || !form) return;
  const input = <T extends Element>(name: string) => form.elements.namedItem(name) as T | null;
  const typeSelect = input<HTMLSelectElement>("type");
  const options = form.querySelector<HTMLElement>("[data-options]");
  const fixed = form.querySelector<HTMLElement>("[data-type-fixed]");
  const title = dialog.querySelector("h2");
  // The choices are asked for only when the answer is a choice.
  const showOptions = () => {
    if (options && typeSelect) options.hidden = typeSelect.value !== "choice";
  };
  typeSelect?.addEventListener("change", showOptions);

  const open = (q?: Question) => {
    form.reset();
    const key = input<HTMLInputElement>("key");
    const label = input<HTMLInputElement>("label");
    const asked = input<HTMLSelectElement>("for");
    const choices = input<HTMLTextAreaElement>("options");
    const required = input<HTMLInputElement>("required");
    if (key) key.value = q?.key ?? "";
    if (label) label.value = q?.label ?? "";
    if (asked) asked.value = q?.for ?? "both";
    if (choices) choices.value = (q?.options ?? []).join("\n");
    if (required) required.checked = q?.required ?? false;
    // The kind of answer is chosen once: answers already given were given to it.
    if (typeSelect) {
      typeSelect.value = q?.type ?? "short";
      typeSelect.disabled = !!q;
    }
    if (fixed) fixed.hidden = !q;
    if (title) title.textContent = i18n.t(q ? "repo.editQuestion" : "repo.addQuestion");
    showOptions();
    dialog.showModal();
  };

  root?.querySelector("[data-add-question]")?.addEventListener("click", () => open());
  root?.querySelectorAll<HTMLButtonElement>("[data-edit-question]").forEach((button) =>
    button.addEventListener("click", () => open(fields.find((q) => q.key === button.dataset.editQuestion))),
  );

  onSubmit("form.question-form", async (data) => {
    const key = String(data.get("key") ?? "");
    const body = {
      label: String(data.get("label") ?? ""),
      // Read from the control, not the form data: on an edit it is disabled,
      // and the server keeps the question's kind whatever is sent.
      type: typeSelect?.value ?? "short",
      required: data.get("required") !== null,
      for: String(data.get("for") ?? "both"),
      options: String(data.get("options") ?? "").split("\n"),
    };
    if (key) await api.patch(`${base}/fields/${encodeURIComponent(key)}`, body);
    else await api.post(`${base}/fields`, body);
    toast(i18n.t("panel.saved"));
    await render();
  });

  root?.querySelectorAll<HTMLButtonElement>("[data-remove-question]").forEach((button) =>
    button.addEventListener("click", async () => {
      const label = button.dataset.label ?? "";
      if (!(await askConfirm(i18n.t("action.remove"), i18n.t("question.confirmRemove", { label })))) return;
      try {
        await api.del(`${base}/fields/${encodeURIComponent(button.dataset.removeQuestion ?? "")}`);
        await render();
      } catch (err) {
        report(err);
      }
    }),
  );

  root?.querySelectorAll<HTMLButtonElement>("[data-move-question]").forEach((button) =>
    button.addEventListener("click", async () => {
      try {
        await api.post(`${base}/fields/${encodeURIComponent(button.dataset.moveQuestion ?? "")}/move`, {
          direction: button.dataset.direction,
        });
        await render();
      } catch (err) {
        report(err);
      }
    }),
  );
}

async function showPanelRepository(orgSlug: string, repoSlug: string, page = ""): Promise<void> {
  me = await api.get<Me>("/api/me").catch(() => null);
  if (!me) return go("/sign-in");

  const base = `/api/orgs/${encodeURIComponent(orgSlug)}/repos/${encodeURIComponent(repoSlug)}`;
  const repo = await api.get<views.RepositoryPanel>(`${base}/panel`).catch(() => null);
  // Nobody who may not triage it learns anything from the address: the
  // organisation's page says what they may open.
  if (!repo) return go(`/panel/${encodeURIComponent(orgSlug)}`);
  const team = repo.can_manage
    ? await api
        .get<{ members: views.TeamMember[]; accounts: { username: string }[] }>(
          `/api/orgs/${encodeURIComponent(orgSlug)}/team`,
        )
        .catch(() => null)
    : null;

  await showInShell(views.repositoryScreen(repo, team, text, page), `/panel/${orgSlug}`);

  onSubmit("form.repo-settings", async (data) => {
    const form = root?.querySelector<HTMLFormElement>("form.repo-settings");
    await api.patch(base, {
      name: String(data.get("name") ?? ""),
      forge_repo: String(data.get("forge_repo") ?? repo.forge_repo),
      icon: String(data.get("icon") ?? ""),
      ...toRequest(form ? optionsIn(form) : fromProject(repo)),
    });
    toast(i18n.t("panel.saved"));
    await render();
  });
  wireIconPicker();
  if (repo.can_manage) wireQuestions(base, repo.fields ?? []);

  wireChannelForm(`${base}/channels`, `${base}/channels/test`, () => go(`/panel/${orgSlug}/repos/${repoSlug}/channel`));

  const teamURL = `/api/orgs/${encodeURIComponent(orgSlug)}/team`;
  onSubmit("form.team-add", async (data) => {
    await api.post(teamURL, {
      username: String(data.get("username") ?? ""),
      repository: repoSlug,
      role: "collaborator",
    });
    await render();
  });
  root?.querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!(await askConfirm(i18n.t("repo.revoke"), i18n.t("repo.confirmRevoke", { name: button.dataset.name ?? "" })))) return;
      try {
        await api.post(teamURL, { username: button.dataset.revoke ?? "", repository: repoSlug, role: "" });
        await render();
      } catch (err) {
        report(err);
      }
    }),
  );

  root?.querySelector<HTMLButtonElement>("[data-delete-repo]")?.addEventListener("click", async () => {
    if (!(await askConfirm(i18n.t("repo.delete"), i18n.t("organizations.confirmDeleteRepo", { name: repo.name })))) return;
    try {
      await api.del(base);
      go(`/panel/${encodeURIComponent(orgSlug)}`);
    } catch (err) {
      report(err);
    }
  });
}

// --- odds and ends ---------------------------------------------------------

/**
 * What a decision carries besides itself. Marking a report as spam asks the
 * administrator, whose list it is, for the word that gave it away; nobody else
 * is asked, and no other decision has anything to add. Null when the question
 * was closed: then nothing is decided.
 */
async function spamWord(state: string, item: ItemDetail | undefined): Promise<{ add_word?: string } | null> {
  if (state !== "spam" || !item?.team?.can_add_words) return {};
  const word = await askSpamWord(text);
  if (word === null) return null;
  return word ? { add_word: word } : {};
}

function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return ((...args: never[]) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

/**
 * The language of the account that is signed in, if it has one.
 *
 * The browser's preference decides for somebody with no account, which is
 * every visitor of a public board. For somebody signed in it is a setting of
 * theirs, so it follows them to the next machine instead of living in one
 * browser's storage.
 */
async function applyAccountLanguage(): Promise<void> {
  const chosen = me?.language;
  if (chosen && chosen !== i18n.current) await i18n.setLanguage(chosen);
}

/** The first run reads English until the administrator says otherwise. */
async function startInEnglish(): Promise<void> {
  if (i18n.chosen) return;
  await i18n.setLanguage("en");
}

void (async () => {
  await i18n.ready;
  me = await api.get<Me>("/api/me").catch(() => null);
  await applyAccountLanguage();
  i18n.subscribe(() => renderNav());
  // Once, for every dialog the product will ever draw.
  wireDialogs();
  installInfoTips();
  wireSwipe();
  wirePanelToggle();
  // And for every select: the house dropdown over each one, wherever it is
  // drawn, now or later.
  watchSelects();
  // Ctrl+K, to whichever search box the screen has.
  installSearchShortcut(document);
  // The menus of every filter bar, once: a screen draws its bar again, the menus stay wired.
  installFilterMenus();
  await render();
})();
