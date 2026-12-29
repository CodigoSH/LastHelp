/**
 * The update window.
 *
 * One size in every view: what changes between them is drawn inside it, and the mark in the middle is the same
 * element all along. It takes itself apart and fills in again as the update advances. Pure, like the other templates:
 * every string arrives translated, so the markup can be checked without the i18n singleton.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { NOTE_KINDS, noteItemHtml, type NoteItem, type NoteKind, type ReleaseNotes } from "../services/releaseNotes";
import { markHtml, tilesHtml, type Focus, type PieceState } from "./brandTiles";

export type StepStatus = "pending" | "running" | "ok" | "skipped" | "error";
export type UpdatePhase = "idle" | "available" | "running" | "restarting" | "done" | "error";
export type UpdateView = "new" | "notes" | "run" | "done" | "err";

export interface UpdateModalText {
  /** What the window is about, for a screen reader while a step is all there is to read. */
  title: string;
  close: string;
  back: string;
  install: string;
  retry: string;
  have: string;
  /** Said under the button: nothing is replaced before the copy is made. */
  backup: string;
  /** What stands for the headline of a release that has none. */
  changes: string;
  whatsNew: string;
  changelog: string;
  keepOpen: string;
  done: string;
  errorTitle: string;
  /** How an installation that cannot replace itself is updated. */
  outside: string;
  copy: string;
  copied: string;
}

export interface UpdateModalData {
  view: UpdateView;
  currentVersion: string;
  latestVersion: string;
  /** Updated from outside: there is no button here to do it. */
  outside: boolean;
  /** Whether there is a command that does it, which is so with Compose. */
  command: boolean;
  notes: ReleaseNotes;
  /** The names of the kinds this page knows, in the reader's language. */
  kindNames: Record<string, string>;
  /** Which kind the notes are open on. */
  tab: number;
  /** What is being done now, and how far along it is. */
  phrase: string;
  count: string;
  /** Translated failure message, empty when there is none. */
  errorText: string;
  /** That the old version still runs, empty when that is not certain. */
  safeText: string;
  changelogUrl: string;
  text: UpdateModalText;
}

/** What updates a container installed with Compose. Typed as it is in any language. */
export const DOCKER_COMMAND = "docker compose pull && docker compose up -d";

/** The page of one release; the list of all of them when the version is not one that can be a page's name. */
export const releaseUrl = (base: string, version: string): string =>
  /^v\d[\w.-]*$/.test(version) ? `${base}/tag/${version}` : base;

export const viewOf = (phase: UpdatePhase, reading: boolean): UpdateView => {
  if (phase === "running" || phase === "restarting") return "run";
  if (phase === "done") return "done";
  if (phase === "error") return "err";
  return reading ? "notes" : "new";
};

/** Which step the update is on: the one that runs or failed, or the first that has not been done. */
export const stepAt = (statuses: StepStatus[]): number => {
  const at = statuses.findIndex((s) => s === "running" || s === "error");
  const next = at < 0 ? statuses.findIndex((s) => s === "pending") : at;
  return next < 0 ? statuses.length - 1 : next;
};

/** The piece each step fills: fetching (two), checking (two), putting in place and coming back (three). */
const PIECE_OF_STEP = [0, 0, 1, 1, 2, 2, 2];

export function piecesOf(view: UpdateView, statuses: StepStatus[]): PieceState[] {
  if (view !== "run" && view !== "err") return ["on", "on", "on"];
  const now = PIECE_OF_STEP[stepAt(statuses)] ?? 2;
  return [0, 1, 2].map((i) => (i < now ? "on" : i > now ? "off" : view === "err" ? "off" : "now"));
}

/**
 * Whether the version there was is certainly the one still running. Until the new one takes its place nothing has
 * changed; from there on (the answer was lost while installing, or the restart did not come back) it cannot be told
 * from here, so it is not claimed.
 */
export const stillRunning = (install: StepStatus, restart: StepStatus): boolean =>
  restart === "pending" && (install === "pending" || install === "error");

const kindName = (kind: NoteKind, names: Record<string, string>) => escapeHTML(names[kind.id] ?? kind.name);
const kindTone = (kind: NoteKind) => ((NOTE_KINDS as readonly string[]).includes(kind.id) ? kind.id : "removed");

const line = (path: string, size: number) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const CHEVRON = line('<path d="M9 5l7 7-7 7"/>', 16);
const BACK = line('<path d="M15 5l-7 7 7 7"/>', 17);
const CROSS = line('<path d="M6 6l12 12M18 6L6 18"/>', 17);
const COPY = line('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>', 16);
const CHECK = line('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 16);

/** Where the tiles gather while the window waits and while the update runs. Measured from its top centre. */
const REST: Focus = { x: 0, y: 94, reach: 178, hole: 40, below: 44 };
const RUN: Focus = { x: 0, y: 200, reach: 215, hole: 62, below: 66 };

/**
 * The window itself, drawn once. Only what is inside its body is swapped as the update advances, so it keeps its open
 * state and the mark is never born again halfway.
 */
export const updateDialogShell = (): string =>
  `<dialog class="update-dialog" id="update-dialog" tabindex="-1" aria-labelledby="um-title" data-view="new"><div class="um-stage">
  ${tilesHtml(REST, RUN)}
  <div class="um-mark">${markHtml()}</div>
  <div id="update-dialog-body"></div>
</div></dialog>`;

/** A door for each kind the notes bring, always in the same space. */
function strip(data: UpdateModalData): string {
  const kinds = data.notes.kinds;
  if (!kinds.length) {
    return `<div class="um-strip" data-n="1"><a href="${escapeAttr(data.changelogUrl)}" target="_blank" rel="noopener noreferrer"><span>${escapeHTML(data.text.changelog)}</span>${CHEVRON}</a></div>`;
  }
  return `<div class="um-strip" data-n="${Math.min(kinds.length, 5)}">${kinds
    .map(
      (k, i) =>
        `<button type="button" data-kind="${i}" class="um-tone-${kindTone(k)}"><b>${k.items.length}</b><span><i aria-hidden="true"></i>${kindName(k, data.kindNames)}</span>${kinds.length === 1 ? CHEVRON : ""}</button>`,
    )
    .join("")}</div>`;
}

/** What is at the foot of the window before starting: the button, or how it is done from outside. */
function action(data: UpdateModalData): string {
  if (!data.outside) {
    return `<div class="um-act"><button type="button" class="button primary" data-um="install">${escapeHTML(data.text.install)}</button><p class="um-fine">${escapeHTML(data.text.backup)}</p></div>`;
  }
  const command = data.command
    ? `<div class="um-cmd" dir="ltr"><code>${escapeHTML(DOCKER_COMMAND).replace("&amp;&amp; ", "&amp;&amp;<br>")}</code><button type="button" data-um="copy" aria-label="${escapeAttr(data.text.copy)}" data-done="${escapeAttr(data.text.copied)}"><span class="um-cmd__copy">${COPY}</span><span class="um-cmd__done">${CHECK}</span></button></div>`
    : "";
  return `<div class="um-act">${command}<p class="um-fine">${escapeHTML(data.text.outside)}</p></div>`;
}

const noteItem = (item: NoteItem) =>
  `<li>${noteItemHtml(item.text)}${item.sub.length ? `<ul>${item.sub.map((s) => `<li>${noteItemHtml(s)}</li>`).join("")}</ul>` : ""}</li>`;

/** The changes of one kind. What the release says before its lists goes before the first of them. */
export function noteListHtml(notes: ReleaseNotes, tab: number): string {
  const intro = tab === 0 ? notes.intro.map((text) => ({ text, sub: [] })) : [];
  return [...intro, ...(notes.kinds[tab]?.items ?? [])].map(noteItem).join("");
}

function view(data: UpdateModalData): string {
  const t = data.text;
  switch (data.view) {
    case "new":
      return `<div class="um-view um-view--new">
  <h3 id="um-title">LastHelp ${escapeHTML(data.latestVersion)}</h3>
  <p class="um-sub">${escapeHTML(t.have)}</p>
  <p class="um-what" dir="auto"${data.notes.title ? ' lang="en"' : ""}>${escapeHTML(data.notes.title || t.changes)}</p>
  ${strip(data)}
</div>${action(data)}`;
    case "notes":
      return `<div class="um-view um-view--notes">
  <h3 class="um-notes-name" id="um-title">${escapeHTML(t.whatsNew)}</h3>
  <div class="um-tabs" role="tablist" aria-labelledby="um-title">${data.notes.kinds
    .map(
      (k, i) =>
        `<button type="button" role="tab" id="um-tab-${i}" data-kind="${i}" aria-controls="um-list" aria-selected="${i === data.tab}" tabindex="${i === data.tab ? 0 : -1}">${kindName(k, data.kindNames)}<small>${k.items.length}</small></button>`,
    )
    .join("")}</div>
  <div class="um-list" id="um-list" role="tabpanel" tabindex="0" aria-labelledby="um-tab-${data.tab}" lang="en" dir="ltr"><ul>${noteListHtml(data.notes, data.tab)}</ul></div>
</div>${action(data)}`;
    case "run":
      return `<div class="um-view um-view--run" aria-busy="true">
  <h3 class="visually-hidden" id="um-title" tabindex="-1">${escapeHTML(t.title)}</h3>
  <p class="um-phase" id="um-phase" aria-live="polite">${escapeHTML(data.phrase)}</p>
  <p class="um-sub" id="um-count">${escapeHTML(data.count)}</p>
  <p class="um-keep">${escapeHTML(t.keepOpen)}</p>
</div>`;
    case "done":
      return `<div class="um-view um-view--done">
  <h3 id="um-title" tabindex="-1">${escapeHTML(t.done)}</h3>
  <div class="um-load"></div>
</div>`;
    case "err":
      return `<div class="um-view um-view--err">
  <h3 id="um-title" tabindex="-1">${escapeHTML(t.errorTitle)}</h3>
  <p class="um-why" role="alert">${escapeHTML(data.errorText)}</p>
  ${data.safeText ? `<p class="um-safe">${escapeHTML(data.safeText)}</p>` : ""}
</div><div class="um-act"><button type="button" class="button primary" data-um="retry">${escapeHTML(t.retry)}</button></div>`;
  }
}

export function updateModalBody(data: UpdateModalData): string {
  // While the update runs there is no way back: half a binary swap cannot be
  // undone on request, so no way out is drawn.
  const closable = data.view !== "run" && data.view !== "done";
  return `${data.view === "notes" ? `<button type="button" class="um-corner um-corner--back" data-um="back" aria-label="${escapeAttr(data.text.back)}">${BACK}</button>` : ""}
${closable ? `<button type="button" class="um-corner um-corner--close" data-um="close" aria-label="${escapeAttr(data.text.close)}">${CROSS}</button>` : ""}
${view(data)}`;
}
