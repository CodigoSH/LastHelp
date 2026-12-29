/**
 * The one place an update happens.
 *
 * It owns the whole flow — what the version brings, progress, restart, outcome — and the page only opens it. The
 * window is drawn once and kept; its body is redrawn when the view changes, and between the steps of a running update
 * only the words and the mark move, so nothing replays under the reader's eyes.
 */
import { writeHeaders } from "./api";
import { i18n } from "./services/i18n";
import { countChanges, NOTE_KINDS, parseReleaseNotes, type ReleaseNotes } from "./services/releaseNotes";
import { paintTiles } from "./views/brandTiles";
import {
  DOCKER_COMMAND,
  noteListHtml,
  piecesOf,
  releaseUrl,
  stepAt,
  stillRunning,
  updateDialogShell,
  updateModalBody,
  viewOf,
  type StepStatus,
  type UpdatePhase,
  type UpdateView,
} from "./views/updateModal";

/** What the last check found — the server's /api/update answer. */
export interface UpdateInfo {
  current: string;
  latest?: string;
  available?: boolean;
  container?: boolean;
  /** False when the binary cannot be replaced from here: the dialog then says to update the image. */
  replaceable?: boolean;
  /** What the newer version says of itself. */
  notes?: string;
  /** Whether an update is being installed right now, whoever started it. */
  updating?: boolean;
}

/** The steps the server reports, in the order they run. Mirrors UpdateSteps in update.go. */
export const UPDATE_STEPS = ["signature", "download", "checksum", "prove", "backup", "install", "restart"] as const;
type StepId = (typeof UPDATE_STEPS)[number];

const CHANGELOG_URL = "https://git.codigosh.com/CodigoSH/LastHelp/releases";

/** How long the finished timeline stays on screen before the page reloads. */
const RELOAD_DELAY_MS = 2700;
/** How long to wait for the new binary to answer before giving up. */
const RESTART_POLL_INTERVAL_MS = 1000;
const RESTART_TIMEOUT_MS = 90_000;

const freshSteps = (): Record<StepId, StepStatus> =>
  Object.fromEntries(UPDATE_STEPS.map((id) => [id, "pending"])) as Record<StepId, StepStatus>;

let dialog: HTMLDialogElement | null = null;
let info: UpdateInfo | null = null;
let phase: UpdatePhase = "idle";
let steps = freshSteps();
let errorKey = "";
let renderedView: UpdateView | null = null;
let notes: ReleaseNotes = parseReleaseNotes();
/** Whether the notes are being read, and which kind of change. */
let reading = false;
let tab = 0;
let reloading = false;

const busy = () => phase === "running" || phase === "restarting";

/** Opens the window on what the last check found. One already under way is waited for, not started again. */
export function openUpdateDialog(found: UpdateInfo): void {
  ensureDialog();
  if (!busy()) {
    info = found;
    phase = "available";
    steps = freshSteps();
    errorKey = "";
    reading = false;
    tab = 0;
    notes = parseReleaseNotes(found.notes);
  }
  renderBody();
  if (!dialog?.open) dialog?.showModal();
  if (found.updating && !busy()) {
    phase = "restarting";
    steps = { ...steps, restart: "running" };
    apply();
    void waitForRestart(found.current, true);
  }
}

function ensureDialog(): void {
  if (dialog?.isConnected) return;
  document.body.insertAdjacentHTML("beforeend", updateDialogShell());
  dialog = document.getElementById("update-dialog") as HTMLDialogElement;
  paintTiles(dialog);
  dialog.addEventListener("click", onClick);
  dialog.addEventListener("keydown", onKey);
  // Escape must not abandon a running update: there is nothing to return to.
  // A browser asks only once, so a second Escape closes it without asking:
  // then it comes back.
  dialog.addEventListener("cancel", (e) => {
    if (busy()) e.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (busy()) dialog?.showModal();
  });
}

function close(): void {
  if (!busy()) dialog?.close();
}

function focusOn(selector: string): void {
  dialog?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
}

function onClick(e: Event): void {
  const target = e.target as HTMLElement | null;
  if (!target) return;
  // Clicking the backdrop reports the dialog itself as the target.
  if (target === dialog) return close();
  const kind = target.closest<HTMLElement>("[data-kind]");
  if (kind) return openKind(Number(kind.dataset.kind));
  const button = target.closest<HTMLElement>("[data-um]");
  switch (button?.dataset.um) {
    case "close":
      return close();
    case "back":
      reading = false;
      renderBody();
      return focusOn(`[data-kind="${tab}"]`);
    case "copy":
      return void copyCommand(button);
    case "install":
    case "retry":
      return void start();
  }
}

/** Left and right move between the kinds of change, as in any row of tabs. */
function onKey(e: KeyboardEvent): void {
  if (e.key === "Escape" && busy()) return e.preventDefault();
  const on = (e.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
  if (!on || e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  e.preventDefault();
  const forward = (e.key === "ArrowRight") !== (getComputedStyle(on).direction === "rtl");
  openKind((tab + (forward ? 1 : notes.kinds.length - 1)) % notes.kinds.length);
}

async function copyCommand(button: HTMLElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(DOCKER_COMMAND);
  } catch {
    // Plain HTTP has no clipboard: the command is selectable as it stands.
    const code = dialog?.querySelector(".um-cmd code");
    if (code) getSelection()?.selectAllChildren(code);
    return;
  }
  const was = button.getAttribute("aria-label") ?? "";
  if (button.classList.contains("is-done")) return;
  button.classList.add("is-done");
  button.setAttribute("aria-label", button.dataset.done ?? was);
  setTimeout(() => {
    button.classList.remove("is-done");
    button.setAttribute("aria-label", was);
  }, 1600);
}

function openKind(next: number): void {
  if (!notes.kinds[next]) return;
  tab = next;
  if (renderedView !== "notes") {
    reading = true;
    renderBody();
  } else {
    dialog?.querySelectorAll<HTMLElement>('[role="tab"]').forEach((b, i) => {
      b.setAttribute("aria-selected", String(i === next));
      b.tabIndex = i === next ? 0 : -1;
    });
    const list = dialog?.querySelector<HTMLElement>("#um-list");
    if (list) {
      list.setAttribute("aria-labelledby", `um-tab-${next}`);
      list.innerHTML = `<ul>${noteListHtml(notes, next)}</ul>`;
      list.scrollTop = 0;
    }
  }
  focusOn(`#um-tab-${next}`);
}

// --- state → DOM ------------------------------------------------------------

const statuses = (): StepStatus[] => UPDATE_STEPS.map((id) => steps[id]);
const phrase = () => i18n.t(`update.step.${UPDATE_STEPS[stepAt(statuses())]}`);
const count = () =>
  i18n.t("update.stepOf", { step: i18n.number(stepAt(statuses()) + 1), total: i18n.number(UPDATE_STEPS.length) });

/** The mark takes itself apart and fills in with the steps, and the board behind it lights up at their pace. */
function paintMark(view: UpdateView): void {
  if (!dialog) return;
  dialog.dataset.view = view;
  const pieces = piecesOf(view, statuses());
  dialog.querySelectorAll(".um-piece").forEach((el, i) => {
    el.classList.toggle("is-off", pieces[i] === "off");
    el.classList.toggle("is-now", pieces[i] === "now");
  });
  const lit = view === "run" ? (stepAt(statuses()) + 1) / UPDATE_STEPS.length : view === "done" ? 1 : 0;
  dialog.querySelectorAll<SVGElement>(".um-tiles rect").forEach((el) =>
    el.classList.toggle("is-lit", Number(el.getAttribute("data-r")) < lit),
  );
}

function renderBody(): void {
  const host = document.getElementById("update-dialog-body");
  if (!host) return;
  if (!notes.kinds[tab]) tab = 0;
  if (!notes.kinds.length) reading = false;
  const view = viewOf(phase, reading);
  const outside = info?.container === true || info?.replaceable === false;
  const current = info?.current ?? "";
  const latest = info?.latest ?? "";
  host.innerHTML = updateModalBody({
    view,
    currentVersion: current,
    latestVersion: latest,
    outside,
    command: info?.container === true,
    notes,
    kindNames: Object.fromEntries(NOTE_KINDS.map((id) => [id, i18n.t(`update.kind${id[0]!.toUpperCase()}${id.slice(1)}`)])),
    tab,
    phrase: phrase(),
    count: count(),
    errorText: errorKey ? i18n.t(errorKey) : "",
    safeText: current && stillRunning(steps.install, steps.restart) ? i18n.t("update.stillOn", { version: current }) : "",
    changelogUrl: releaseUrl(CHANGELOG_URL, latest),
    text: {
      title: i18n.t("update.modalTitle"),
      close: i18n.t("action.close"),
      back: i18n.t("nav.back"),
      install: i18n.t("update.install"),
      retry: i18n.t("update.retry"),
      have: i18n.t("update.have", { version: current }),
      backup: i18n.t("update.backupFirst"),
      changes: i18n.t("update.changes", { count: i18n.number(countChanges(notes)) }),
      whatsNew: i18n.t("update.whatsNew", { version: latest }),
      changelog: i18n.t("update.changelog"),
      keepOpen: i18n.t("update.runningHint"),
      done: i18n.t("update.doneTitle", { version: latest }),
      errorTitle: i18n.t("update.errorTitle"),
      outside: i18n.t(info?.container === true ? "update.dockerDesc" : "update.imageDesc"),
      copy: i18n.t("action.copy"),
      copied: i18n.t("action.copied"),
    },
  });
  renderedView = view;
  paintMark(view);
}

/** A new view is another layout; a step changing inside the running one is not. */
function apply(): void {
  if (!dialog?.open) return;
  const view = viewOf(phase, reading);
  if (view !== renderedView) {
    renderBody();
    focusOn("#um-title");
  } else if (view === "run") {
    paintMark(view);
    const said = dialog.querySelector("#um-phase");
    if (said && said.textContent !== phrase()) said.textContent = phrase();
    const at = dialog.querySelector("#um-count");
    if (at && at.textContent !== count()) at.textContent = count();
  }
  if (phase === "done" && !reloading) {
    reloading = true;
    setTimeout(() => location.reload(), RELOAD_DELAY_MS);
  }
}

// --- the update itself ------------------------------------------------------

interface StepEvent {
  step: string;
  status: "running" | "ok" | "skipped" | "error";
  error?: string;
}

function applyEvent(event: StepEvent): void {
  const id = event.step as StepId;
  if (!UPDATE_STEPS.includes(id)) return;
  steps = { ...steps, [id]: event.status };
  if (event.status === "error") {
    phase = "error";
    errorKey = event.error || "error.update_failed";
  } else if (id === "restart" && event.status === "running") {
    // The server announces the restart and then replaces itself: the last
    // event a successful run ever sends.
    phase = "restarting";
  }
  apply();
}

/**
 * A refusal that arrived before the update started, as the key to show. What
 * the session or the form token turns away is not the release's fault, and
 * the way out of it is to sign in again — so it says that.
 */
async function refusalKey(res: Response): Promise<string> {
  if (res.status === 401 || res.status === 403) return "update.sessionExpired";
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error?.startsWith("error.") ? body.error : "error.update_failed";
}

async function start(): Promise<void> {
  if (busy()) return;
  const previous = info?.current ?? "";
  phase = "running";
  steps = freshSteps();
  errorKey = "";
  apply();

  try {
    const res = await fetch("/api/update", {
      method: "POST",
      headers: { Accept: "text/event-stream", ...writeHeaders() },
      cache: "no-store",
    });
    if (!res.ok) {
      phase = "error";
      errorKey = await refusalKey(res);
      apply();
      return;
    }
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // Events are separated by a blank line; a partial one waits for the rest.
        let sep = buffer.indexOf("\n\n");
        while (sep !== -1) {
          const frame = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const payload = frame
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("");
          if (payload) {
            try {
              applyEvent(JSON.parse(payload) as StepEvent);
            } catch {
              // A malformed frame is skipped; the next one carries on.
            }
          }
          sep = buffer.indexOf("\n\n");
        }
      }
    }
  } catch {
    // The connection dropped. If the install had finished, the server is
    // restarting; otherwise nothing says it did, and waiting finds out.
  }

  // Read through a function: the events changed it while this was awaiting,
  // and the compiler still believes the value set above.
  const now = (): UpdatePhase => phase;
  if (now() === "error") return;
  if (now() !== "restarting") {
    phase = "restarting";
    steps = { ...steps, restart: "running" };
    apply();
  }
  await waitForRestart(previous);
}

/**
 * Waits until a DIFFERENT version answers. The old process exits a moment
 * after replying, so "the server responds" would go green while still talking
 * to the binary being replaced; a changed version is the one signal that the
 * new build is serving.
 */
async function waitForRestart(previous: string, joined = false): Promise<void> {
  let deadline = Date.now() + RESTART_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, RESTART_POLL_INTERVAL_MS));
    try {
      const res = await fetch("/healthz", { cache: "no-store" });
      const version = ((await res.json()) as { version?: string }).version ?? "";
      if (res.ok && version && version !== previous) {
        // Joined halfway, the version that came is the only name it has.
        if (info && !info.latest) info = { ...info, latest: version };
        steps = { ...steps, restart: "ok" };
        phase = "done";
        apply();
        return;
      }
      // Joined halfway there are no events to tell of a failure: the server
      // saying it is no longer updating, on the same version, is it.
      if (joined && res.ok) {
        const now = (await (await fetch("/api/update", { cache: "no-store" })).json()) as { updating?: boolean };
        if (!now.updating) break;
        // Still downloading for whoever started it: the wait is for the server
        // to finish, which bounds itself, and not for a restart yet.
        deadline = Date.now() + RESTART_TIMEOUT_MS;
      }
    } catch {
      // Refused while the process is being replaced: expected.
    }
  }
  steps = { ...steps, restart: "error" };
  phase = "error";
  errorKey = joined ? "error.update_failed" : "update.restartTimeout";
  apply();
}
