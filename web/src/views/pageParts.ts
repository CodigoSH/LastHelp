/**
 * What every page of the settings is made of: a head that says how its subject stands, always as tall, and boxes of
 * rows, each with what it is on one side and the way into its own page on the other. An inner page has its own
 * address, so the browser's back goes up one, and a way back drawn in the head.
 *
 * Pure: words arrive already translated and are escaped here. The parameters named `Html` are markup and are not.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { PIECE_PATHS, tilesHtml, type Focus } from "./brandTiles";

export type Tone = "ok" | "warn" | "bad" | "accent" | "idle";

/** The tiles gather behind the figure, measured from the head's top left corner. */
const AROUND: Focus = { x: 78, y: 66, reach: 250, hole: 46 };

export interface Head {
  title: string;
  note?: string;
  tone?: Tone;
  /** The drawing inside the frame. */
  iconHtml?: string;
  /** In place of the frame and the drawing: a picture. */
  figureHtml?: string;
  actHtml?: string;
  /** An inner page says where it goes back to. */
  back?: { href: string; label: string };
}

/** The bubble of the mark, drawn as a frame around the page's own drawing. */
const FRAME = `<svg class="set-head__frame" viewBox="0 0 64 64" aria-hidden="true"><path d="${PIECE_PATHS[0]}"/></svg>`;

export const headHtml = (h: Head): string => `<header class="set-head" data-tone="${h.tone ?? "idle"}">
    ${tilesHtml(AROUND, AROUND)}
    ${
      h.back
        ? `<a class="set-back" href="${escapeAttr(h.back.href)}" title="${escapeAttr(h.back.label)}" aria-label="${escapeAttr(h.back.label)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></a>`
        : ""
    }
    <div class="set-head__fig">${h.figureHtml ?? `${FRAME}<span class="set-head__icon" aria-hidden="true">${h.iconHtml ?? ""}</span>`}</div>
    <div class="set-head__text">
      <h1>${escapeHTML(h.title)}</h1>
      ${h.note ? `<p><span>${escapeHTML(h.note)}</span></p>` : ""}
    </div>
    ${h.actHtml ? `<div class="set-head__act">${h.actHtml}</div>` : ""}
  </header>`;

export const pageHtml = (head: Head, bodyHtml: string, attrs = ""): string =>
  `<div class="set-page"${attrs ? ` ${attrs}` : ""}>${headHtml(head)}${bodyHtml}</div>`;

/** Room around what is not a row: fields, a paragraph. */
export const padHtml = (html: string): string => `<div class="set-pad">${html}</div>`;

/** The end of a form: what saves it at the end of the line, what takes the thing away at the start. */
export const footHtml = (endHtml: string, startHtml = ""): string =>
  `<div class="set-foot">${startHtml || "<span></span>"}${endHtml}</div>`;

/** A subject: its name on the border, its rows from edge to edge. */
export const boxHtml = (title: string, rowsHtml: string): string =>
  `<section class="bento-card set-box"><h2>${escapeHTML(title)}</h2>${rowsHtml}</section>`;

export interface Row {
  title: string;
  /** Beside the title: a short label. */
  tagHtml?: string;
  note?: string;
  noteTone?: "ok" | "warn";
  iconHtml?: string;
  /** In place of the drawing: a dot. */
  leadHtml?: string;
  /** The page this row leads to. */
  href: string;
  /** More attributes, already written as markup. */
  attrs?: string;
}

const words = (r: Omit<Row, "href">): string => {
  const lead = r.iconHtml ?? r.leadHtml;
  return `${lead ? `<span class="set-row__lead" aria-hidden="true">${lead}</span>` : ""}
    <span class="set-row__text"><b>${escapeHTML(r.title)}${r.tagHtml ?? ""}</b>${
      r.note ? `<span${r.noteTone ? ` class="is-${r.noteTone}"` : ""}>${escapeHTML(r.note)}</span>` : ""
    }</span>`;
};

export const rowHtml = (r: Row): string => `<a class="set-row" href="${escapeAttr(r.href)}"${r.attrs ? ` ${r.attrs}` : ""}>
    ${words(r)}
    <svg class="set-row__go" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
  </a>`;

/** A row whose control is at its end: what takes one touch changes right here. */
export const controlRowHtml = (r: Omit<Row, "href"> & { ctlHtml: string }): string => `<div class="set-row set-row--ctl"${r.attrs ? ` ${r.attrs}` : ""}>
    ${words(r)}
    <span class="set-row__ctl">${r.ctlHtml}</span>
  </div>`;
