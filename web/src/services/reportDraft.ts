/**
 * What somebody started saying on the front page, carried to the form of the project it is for.
 *
 * In this tab's own storage and not in the address: a report is somebody's words, and an address ends up in logs and
 * histories. It is read once, by the first form that opens.
 */
export interface ReportDraft {
  kind?: string;
  title?: string;
}

const KEY = "report-draft";
/** A draft nobody followed with a form is forgotten: the kind pressed an hour ago is not the one wanted now. */
const LIFE = 15 * 60 * 1000;

export function keepDraft(draft: ReportDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...draft, at: Date.now() }));
  } catch {
    // A browser that keeps nothing: the form opens empty, as it always did.
  }
}

export function takeDraft(): ReportDraft {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as ReportDraft & { at?: number };
    sessionStorage.removeItem(KEY);
    return Date.now() - (kept.at ?? 0) < LIFE ? { kind: kept.kind, title: kept.title } : {};
  } catch {
    return {};
  }
}
