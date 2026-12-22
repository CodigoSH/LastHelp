/**
 * The front page editor's own markup: the bar above the page, the panel beside
 * it and the two pickers. The page itself is drawn by ./landing, with editing
 * on; nothing here draws a second version of it.
 *
 * Pure functions, like every view, so the text comes in as a parameter.
 */
import { infoTip } from "./infoTip";
import { escapeAttr, escapeHTML } from "../escape";
import { icons } from "./icons";
import {
  BAND_HEIGHT,
  BAND_WIDTHS,
  widthName,
  hasMiddle,
  headingWords,
  KIND_NAMES,
  LANDING_LAYOUTS,
  moduleLabel,
  type LandingBand,
  type LandingBoard,
  type LandingColumns,
  type LandingKind,
  type LandingLink,
  type LandingModule,
  type LandingSettings,
} from "./landing";
import { designDrawing, designsOf, themeDrawing } from "./landingThumbs";
import { LANDING_THEMES } from "./landingThemes";
import type { Text } from "./templates";

// --- the bar ------------------------------------------------------------------

export type PreviewSize = "desktop" | "tablet" | "phone";

export interface EditBarState {
  canUndo: boolean;
  canRedo: boolean;
  /** The width the page is previewed at. */
  size: PreviewSize;
  saving: "idle" | "saving" | "failed";
  /** Why the page cannot be saved as it is, in words for the operator. */
  problem?: string;
  /** Whether the page settings are what the panel shows. */
  pageOpen?: boolean;
}

/**
 * The editor's bar: undo and redo, the width it is previewed at, and whether
 * the last change is saved. There is nothing to publish: every change is the
 * page.
 */
export function editBar(s: EditBarState, text: Text): string {
  const state = s.problem
    ? `<span class="lpe-state problem" role="alert">${icons.warning(14)}<span>${escapeHTML(s.problem)}</span></span>`
    : s.saving === "failed"
      ? `<span class="lpe-state problem" role="alert">${icons.warning(14)}<span>${escapeHTML(
          text.t("landing.notSaved"),
        )}</span></span>`
      : s.saving === "saving"
        ? `<span class="lpe-state draft"><i aria-hidden="true"></i><span>${escapeHTML(
            text.t("landing.saving"),
          )}</span></span>`
        : `<span class="lpe-state live"><i aria-hidden="true"></i><span>${escapeHTML(
            text.t("landing.saved"),
          )}</span></span>`;
  const barTool = (act: string, label: string, icon: string, on = true, pressed?: boolean) =>
    `<button type="button" class="icon-button${on ? "" : " cannot"}" data-bar="${act}" ${on ? "" : "disabled"}
       ${pressed === undefined ? "" : `aria-pressed="${pressed}"`}
       title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">${icon}</button>`;
  return `<div class="lpe-bar" role="toolbar" aria-label="${escapeAttr(text.t("landing.compose"))}">
    <div class="lpe-bar-group">
      ${barTool("undo", `${text.t("words.undo")} (Ctrl+Z)`, icons.undo(16), s.canUndo)}
      ${barTool("redo", `${text.t("words.redo")} (Ctrl+Shift+Z)`, icons.redo(16), s.canRedo)}
    </div>
    <div class="lpe-bar-group">
      ${barTool("desktop", text.t("landing.previewDesktop"), icons.monitor(16), true, s.size === "desktop")}
      ${barTool("tablet", text.t("landing.previewTablet"), tabletIcon(), true, s.size === "tablet")}
      ${barTool("phone", text.t("landing.previewPhone"), phoneIcon(), true, s.size === "phone")}
    </div>
    ${state}
    <div class="lpe-bar-group end">
      <button type="button" class="button small ghost lpe-bar-page" data-bar="settings" aria-pressed="${s.pageOpen === true}">${icons.palette(16)}<span>${escapeHTML(text.t("landing.pageSettings"))}</span></button>
    </div>
  </div>`;
}

function tabletIcon(): string {
  return `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false">
    <rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M10.5 18h3"/></svg>`;
}

function phoneIcon(): string {
  return `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false">
    <rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>`;
}

// --- the panel ----------------------------------------------------------------

/** The tabs of the panel: the page's own three, and a module's. */
export type PanelTab = "themes" | "look" | "page" | "content" | "design" | "style";

export interface PanelContext {
  boards: LandingBoard[];
  instance: { name?: string };
  tab: PanelTab;
  /** Which boxes the operator opened or closed, over how each one starts. */
  open: ReadonlyMap<string, boolean>;
  /** The words a band wears when it has none of its own, or "". */
  defaultWords: (band: LandingBand) => { name: string; line: string };
  /** Whether a public address is configured, which a share picture needs. */
  shareReady: boolean;
  /** The sections and modules of the page a link can go to, with what each is called. */
  places: Array<[string, string]>;
}

/**
 * The panel beside the page: what the chosen band or module is made of.
 *
 * Every control writes to the draft as it is changed, and the page beside it
 * redraws — there is no Save here, because the page IS the preview and a save
 * button would make it a question whether what is on it is real.
 *
 * It is laid out to be read down one edge: the name of each option at the start of its row and its control at the
 * end, in boxes that open and close, with a drawing for every choice that changes how something looks.
 */
export function panel(
  chosen:
    | { band: LandingBand }
    | { module: LandingModule; layout?: string; height?: number }
    | { page: LandingSettings }
    | { footer: LandingSettings }
    | null,
  ctx: PanelContext,
  text: Text,
): string {
  if (!chosen) {
    return `<div class="lpe-panel-empty">
      ${icons.module(28)}
      <p>${escapeHTML(text.t("landing.chooseSomething"))}</p>
    </div>`;
  }
  if ("page" in chosen) return pagePanel(chosen.page, ctx, text);
  if ("footer" in chosen) return footerPanel(chosen.footer, ctx, text);
  if ("band" in chosen) return bandPanel(chosen.band, ctx, text);
  return modulePanel(chosen.module, chosen.layout ?? "", chosen.height ?? 0, ctx, text);
}

/** The head of the panel, which stays in sight with its tabs while what is under them scrolls. */
function panelHead(icon: string, title: string, text: Text, tabs: Array<[PanelTab, string]> = [], current?: PanelTab): string {
  return `<header class="lpe-panel-top">
    <div class="lpe-panel-head">
      <span class="lpe-panel-icon" aria-hidden="true">${icon}</span>
      <h2>${escapeHTML(title)}</h2>
      <button type="button" class="lpe-close" data-bar="deselect"
        title="${escapeAttr(text.t("action.close"))}" aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(16)}</button>
    </div>
    ${
      tabs.length > 1
        ? `<div class="lpe-tabs" role="tablist">${tabs
            .map(
              ([tab, name]) => `<button type="button" role="tab" class="lpe-tab${tab === current ? " on" : ""}" aria-selected="${tab === current}"
                data-tab="${tab}">${escapeHTML(text.t(name))}</button>`,
            )
            .join("")}</div>`
        : ""
    }
  </header>`;
}

/**
 * A box of controls that opens and closes. `start` is how it begins; what the operator did with it since is kept by
 * the editor. `changed` marks one that holds something of the operator's own, so a closed box does not hide it.
 */
function box(ctx: PanelContext, key: string, title: string, body: string, opts: { start?: boolean; changed?: boolean } = {}): string {
  if (!body.trim()) return "";
  const open = ctx.open.get(key) ?? opts.start !== false;
  return `<details class="lpe-box" data-box="${escapeAttr(key)}"${open ? " open" : ""}>
    <summary><span>${escapeHTML(title)}</span>${opts.changed ? '<i class="lpe-changed"></i>' : ""}<span class="lpe-turn" aria-hidden="true">${icons.chevron(14)}</span></summary>
    <div class="lpe-box-body">${body}</div>
  </details>`;
}

/** A control under its name, across the whole panel: for words, and for anything that needs the width. */
function tall(label: string, control: string, id = "", hint = ""): string {
  const name = id ? `<label for="${escapeAttr(id)}">${escapeHTML(label)}</label>` : `<span class="label">${escapeHTML(label)}</span>`;
  return `<div class="field lpe-tall">${hint ? `<div class="field-head">${name}${infoTip(hint)}</div>` : name}${control}</div>`;
}

/** A control beside its name. */
function row(label: string, control: string, id = ""): string {
  return `<div class="field lpe-row">${id ? `<label for="${escapeAttr(id)}">${escapeHTML(label)}</label>` : `<span class="label">${escapeHTML(label)}</span>`}${control}</div>`;
}

const fieldID = (bind: string) => `lpe-${bind.replace(/\W/g, "-")}`;

/** A segmented choice: a short closed list, all visible at once. */
function choice(bind: string, current: string, options: Array<[string, string]>, label: string): string {
  return tall(
    label,
    `<div class="segmented lpe-seg" role="radiogroup" aria-label="${escapeAttr(label)}">
      ${options
        .map(
          ([value, name]) => `<button type="button" class="segment${value === current ? " on" : ""}" role="radio"
            aria-checked="${value === current}" data-set="${escapeAttr(bind)}" data-value="${escapeAttr(value)}">
            <span>${escapeHTML(name)}</span></button>`,
        )
        .join("")}
    </div>`,
  );
}

/** A choice of how something looks: each one drawn, with its name under it. */
function drawn(bind: string, current: string, options: Array<[value: string, drawing: string, name: string]>, label: string, named = true): string {
  const tiles = `<div class="lpe-tiles${options.length === 4 ? " four" : ""}" role="radiogroup" aria-label="${escapeAttr(label)}">
    ${options
      .map(
        ([value, drawing, name]) => `<button type="button" class="lpe-tile${value === current ? " on" : ""}" role="radio"
          aria-checked="${value === current}" data-set="${escapeAttr(bind)}" data-value="${escapeAttr(value)}" title="${escapeAttr(name)}">${drawing}<span>${escapeHTML(name)}</span></button>`,
      )
      .join("")}
  </div>`;
  return named ? tall(label, tiles) : tiles;
}

/** A small drawing made of a class: a card, a corner, a background, as the stylesheet of the page draws it. */
const swatch = (cls: string) => `<span class="lpe-look ${cls}" aria-hidden="true"><i></i></span>`;

function input(bind: string, label: string, value: string, opts: { placeholder?: string; hint?: string; max?: number; required?: boolean; long?: boolean } = {}): string {
  const id = fieldID(bind);
  const common = `id="${escapeAttr(id)}" data-bind="${escapeAttr(bind)}" ${opts.placeholder ? `placeholder="${escapeAttr(opts.placeholder)}"` : ""}
      ${opts.max ? `maxlength="${opts.max}"` : ""} ${opts.required ? "required" : ""} autocomplete="off"`;
  return tall(
    label,
    opts.long ? `<textarea rows="2" ${common}>${escapeHTML(value)}</textarea>` : `<input type="text" ${common} value="${escapeAttr(value)}" />`,
    id,
    opts.hint,
  );
}

function count(bind: string, label: string, value: number, min: number, max: number): string {
  const id = fieldID(bind);
  return row(label, `<input id="${escapeAttr(id)}" class="lpe-count" type="number" inputmode="numeric" min="${min}" max="${max}" data-bind="${escapeAttr(bind)}" value="${value}" />`, id);
}

/** A sentence that names a setting of the server: the name is set in code, so it reads as a name and not as a broken key. */
const SETTINGS = /LASTHELP_[A-Z_]+/g;
function setting(sentence: string): string {
  return escapeHTML(sentence).replace(SETTINGS, (name) => `<code>${name}</code>`);
}

function check(bind: string, label: string, on: boolean, invert = false): string {
  return `<label class="lpe-row lpe-check"><span>${escapeHTML(label)}</span>
    <span class="toggle"><input type="checkbox" role="switch" data-bind="${escapeAttr(bind)}" ${invert ? 'data-invert="1"' : ""} ${on ? "checked" : ""} /><span class="toggle-track" aria-hidden="true"></span></span>
  </label>`;
}

/** The colours offered as one-click swatches, the same few everywhere a colour is chosen. */
const SWATCHES = ["#e8520e", "#f87171", "#fb923c", "#facc15", "#4ade80", "#2dd4bf", "#60a5fa", "#a78bfa", "#f472b6", "#9ca3af"];

/** A colour for one part of a module or the page: the theme's own first, a swatch each, and any other at the end. */
function colour(bind: string, label: string, value: string | undefined, text: Text): string {
  const other = !!value && !SWATCHES.includes(value.toLowerCase());
  const std = text.t("landing.iconDefault");
  return tall(
    label,
    `<div class="lpe-sws" role="radiogroup" aria-label="${escapeAttr(label)}">
      <button type="button" role="radio" class="lpe-sw lpe-sw-theme" aria-checked="${!value}" data-set="${escapeAttr(bind)}" data-value="" title="${escapeAttr(std)}" aria-label="${escapeAttr(std)}"></button>
      ${SWATCHES.map(
        (c) => `<button type="button" role="radio" class="lpe-sw" aria-checked="${value?.toLowerCase() === c}" data-set="${escapeAttr(bind)}" data-value="${c}" aria-label="${c}"></button>`,
      ).join("")}
      <span class="lpe-sw lpe-sw-other${other ? " on" : ""}" title="${escapeAttr(text.t("landing.anyColour"))}">
        <input type="color" data-bind="${escapeAttr(bind)}" value="${escapeAttr(value || "#888888")}" aria-label="${escapeAttr(`${label}: ${text.t("landing.anyColour")}`)}" />
      </span>
    </div>`,
  );
}

function select(bind: string, label: string, current: string, options: Array<[string, string]>): string {
  const id = fieldID(bind);
  return row(
    label,
    `<select id="${escapeAttr(id)}" data-bind="${escapeAttr(bind)}">
      ${options.map(([value, name]) => `<option value="${escapeAttr(value)}"${value === current ? " selected" : ""}>${escapeHTML(name)}</option>`).join("")}
    </select>`,
    id,
  );
}

/**
 * Where a data module reads from: everything, one organisation, or one board.
 * A board that no longer exists keeps its line, marked, so the choice on the
 * page is still the one shown here.
 */
export function scopeOptions(boards: LandingBoard[], current: string, text: Text, boardsOnly = false): Array<[string, string]> {
  const out: Array<[string, string]> = boardsOnly ? [] : [["", text.t("landing.scopeAll")]];
  const orgs = [...new Map(boards.map((b) => [b.org, b.org_name ?? b.org])).entries()];
  for (const [org, orgName] of orgs) {
    if (!boardsOnly) out.push([org, text.t("landing.scopeOrg", { org: orgName })]);
    for (const b of boards.filter((x) => x.org === org)) {
      out.push([`${b.org}/${b.slug}`, orgs.length > 1 || !boardsOnly ? `${orgName} / ${b.name}` : b.name]);
    }
  }
  if (current && !out.some(([v]) => v === current)) out.push([current, text.t("landing.scopeGone", { scope: current })]);
  return out;
}

// --- the page as a whole ---

const PAGE_TABS: Array<[PanelTab, string]> = [
  ["themes", "landing.themes"],
  ["look", "landing.style"],
  ["page", "landing.widthPage"],
];

function pagePanel(set: LandingSettings, ctx: PanelContext, text: Text): string {
  const tab = PAGE_TABS.some(([t]) => t === ctx.tab) ? ctx.tab : "themes";
  const body = tab === "themes" ? themeGallery(set, text) : tab === "look" ? pageLook(set, ctx, text) : pageFacts(set, ctx, text);
  return `${panelHead(icons.palette(16), text.t("landing.pageSettings"), text, PAGE_TABS, tab)}
    <div class="lpe-panel-body">${body}</div>`;
}

/** The ready-made fronts, each drawn as its shape: the one the page started from is marked. */
function themeGallery(set: LandingSettings, text: Text): string {
  return `<p class="hint">${escapeHTML(text.t("landing.themesHint"))}</p>
    <div class="lpe-themes" role="list">
      ${LANDING_THEMES.map(
        (t) => `<div role="listitem"><button type="button" class="lpe-theme${set.look === t.id ? " on" : ""}" aria-pressed="${set.look === t.id}"
          data-act="theme" data-theme="${escapeAttr(t.id)}" title="${escapeAttr(text.t(t.about))}">${themeDrawing(t.id)}<span class="lpe-theme-name">${escapeHTML(text.t(t.name))}</span></button></div>`,
      ).join("")}
    </div>`;
}

/** Every choice that dresses the page, each one the operator's to change after a theme set it. */
function pageLook(set: LandingSettings, ctx: PanelContext, text: Text): string {
  const std = text.t("landing.iconDefault");
  return (
    box(
      ctx,
      "page-colour",
      text.t("landing.backdrop"),
      drawn(
        "page.backdrop",
        set.backdrop ?? "",
        [
          ["", swatch("is-page"), std],
          ["plain", swatch("is-page b-plain"), text.t("landing.backdropPlain")],
          ["gradient", swatch("is-page b-gradient"), text.t("landing.backdropGradient")],
          ["mesh", swatch("is-page b-mesh"), text.t("landing.backdropMesh")],
          ["dots", swatch("is-page b-dots"), text.t("landing.backdropDots")],
          ["grid", swatch("is-page b-grid"), text.t("landing.backdropGrid")],
          ["paper", swatch("is-page b-paper"), text.t("landing.backdropPaper")],
        ],
        text.t("landing.backdrop"),
        false,
      ) + colour("page.accent", text.t("landing.accentColour"), set.accent, text),
    ) +
    box(
      ctx,
      "page-cards",
      text.t("landing.cardStyle"),
      drawn(
        "page.cards",
        set.cards ?? "",
        [
          ["", swatch("is-card"), std],
          ["outline", swatch("is-card c-outline"), text.t("landing.cardOutline")],
          ["raised", swatch("is-card c-raised"), text.t("landing.cardRaised")],
          ["flat", swatch("is-card c-flat"), text.t("landing.cardFlat")],
          ["line", swatch("is-card c-line"), text.t("landing.cardLine")],
          ["marked", swatch("is-card c-marked"), text.t("landing.cardMarked")],
        ],
        text.t("landing.cardStyle"),
        false,
      ) +
        choice("page.radius", set.radius ?? "", [["sharp", text.t("landing.radiusSharp")], ["", std], ["round", text.t("landing.radiusRound")]], text.t("landing.radius")),
    ) +
    box(
      ctx,
      "page-type",
      text.t("landing.textGroup"),
      drawn(
        "page.titles",
        set.titles ?? "",
        [
          ["", swatch("is-title"), std],
          ["headline", swatch("is-title t-headline"), text.t("landing.titleHeadline")],
          ["rule", swatch("is-title t-rule"), text.t("landing.titleRule")],
          ["centered", swatch("is-title t-centered"), text.t("landing.titleCentered")],
          ["caps", swatch("is-title t-caps"), text.t("landing.titleCaps")],
          ["plain", swatch("is-title t-plain"), text.t("landing.titlePlain")],
        ],
        text.t("landing.titleStyle"),
      ) +
        select("page.font", text.t("landing.font"), set.font ?? "", [
          ["", std],
          ["sans", text.t("landing.fontSans")],
          ["serif", text.t("landing.fontSerif")],
          ["mono", text.t("landing.fontMono")],
        ]),
    ) +
    box(
      ctx,
      "page-frame",
      text.t("landing.frameShape"),
      drawn(
        "page.frame",
        set.frame ?? "",
        [
          ["", swatch("is-frame"), text.t("landing.frameStacked")],
          ["sidebar", swatch("is-frame f-sidebar"), text.t("landing.frameSidebar")],
          ["split", swatch("is-frame f-split"), text.t("landing.frameSplit")],
        ],
        text.t("landing.frameShape"),
        false,
      ) +
        (set.frame
          ? `<p class="hint">${escapeHTML(text.t("landing.frameHint"))}</p>${choice("page.side", set.side ?? "", [["", text.t("landing.sideStart")], ["end", text.t("landing.sideEnd")]], text.t("landing.side"))}`
          : "") +
        choice("page.width", set.width ?? "", [["narrow", text.t("landing.widthNarrow")], ["", std], ["wide", text.t("landing.widthWide")]], text.t("landing.pageWidth")) +
        choice("page.density", set.density ?? "", [["compact", text.t("landing.densityCompact")], ["", std], ["airy", text.t("landing.densityAiry")]], text.t("landing.pageSpacing")),
    )
  );
}

/**
 * What a browser tab and a shared link call the page, the picture a shared link shows, and the way back to the page
 * every installation starts with.
 */
function pageFacts(set: LandingSettings, ctx: PanelContext, text: Text): string {
  return (
    box(
      ctx,
      "page-name",
      text.t("landing.pageTitle"),
      input("page.title", text.t("landing.title"), set.title ?? "", {
        placeholder: ctx.instance.name || text.t("app.name"),
        hint: text.t("landing.pageTitleHint"),
        max: 120,
      }) + input("page.description", text.t("landing.pageDescription"), set.description ?? "", { hint: text.t("landing.pageDescriptionHint"), max: 200, long: true }),
    ) +
    box(
      ctx,
      "page-share",
      text.t("landing.shareImage"),
      picture(set.share_image, "share", text) +
        `<p class="hint">${setting(text.t("landing.shareImageHint"))}</p>
        ${ctx.shareReady ? "" : `<p class="hint lpe-warn">${icons.info(13)}<span>${setting(text.t("landing.shareImageNoURL"))}</span></p>`}`,
    ) +
    box(
      ctx,
      "page-restore",
      text.t("landing.restore"),
      `<p class="hint">${escapeHTML(text.t("landing.restoreHint"))}</p>
        <button type="button" class="button ghost small danger" data-act="restore">${escapeHTML(text.t("landing.restore"))}</button>`,
    )
  );
}

/** A picture, or the place for one, with what can be done to it. */
function picture(src: string | undefined, act: "share" | "image", text: Text): string {
  return `<div class="lpe-image">
    ${src ? `<img src="${escapeAttr(src)}" alt="" />` : `<div class="lpe-image-none">${icons.image(28)}</div>`}
    <div class="lpe-image-actions">
      <button type="button" class="button ghost small" data-act="pick-${act}">${icons.upload(14)}<span>${escapeHTML(text.t(src ? "landing.replaceImage" : "landing.uploadImage"))}</span></button>
      ${src ? `<button type="button" class="button ghost small danger" data-act="drop-${act}">${escapeHTML(text.t("action.remove"))}</button>` : ""}
    </div>
  </div>`;
}

/**
 * The foot of the page, every part of it: the line of words, which is also
 * written in place on the page; the name and mark and the credit, each kept or
 * dropped; and the links.
 */
function footerPanel(set: LandingSettings, ctx: PanelContext, text: Text): string {
  return `${panelHead(icons.section(16), text.t("landing.footer"), text)}
    <div class="lpe-panel-body">
      ${box(
        ctx,
        "foot-words",
        text.t("landing.tabContent"),
        input("page.footer_text", text.t("landing.footerText"), set.footer_text ?? "", { placeholder: text.t("landing.footerTextPlaceholder"), max: 240 }) +
          check("page.footer_hide_brand", text.t("landing.showBrand"), set.footer_hide_brand !== true, true) +
          check("page.footer_hide_credit", text.t("landing.showCredit"), set.footer_hide_credit !== true, true),
      )}
      ${box(ctx, "foot-links", text.t("landing.footerLinks"), linksFields(set.footer ?? [], ctx, text, true))}
    </div>`;
}

function bandPanel(b: LandingBand, ctx: PanelContext, text: Text): string {
  const fallback = ctx.defaultWords(b);
  return `${panelHead(icons.section(16), text.t("landing.section"), text)}
    <div class="lpe-panel-body">
      ${box(
        ctx,
        "band-words",
        text.t("landing.textGroup"),
        input("band.name", text.t("landing.name"), b.name ?? "", { placeholder: fallback.name || text.t("landing.noName"), max: 80 }) +
          input("band.about", text.t("landing.lineBelow"), b.about ?? "", { placeholder: fallback.line, max: 240 }) +
          (fallback.name ? check("band.hide_name", text.t("landing.showName"), b.hide_name !== true, true) : ""),
      )}
      ${box(
        ctx,
        "band-layout",
        text.t("landing.layout"),
        `<div class="lpe-layouts" role="radiogroup" aria-label="${escapeAttr(text.t("landing.layout"))}">
          ${LANDING_LAYOUTS.map(
            (l) => `<button type="button" class="lpe-layout${l === b.columns && !b.split ? " on" : ""}" role="radio"
              aria-checked="${l === b.columns && !b.split}" data-set="band.columns" data-value="${l}"
              title="${escapeAttr(layoutName(l, text))}" aria-label="${escapeAttr(layoutName(l, text))}">${layoutDiagram(l)}</button>`,
          ).join("")}
        </div>
        <p class="hint">${escapeHTML(text.t("landing.layoutHint"))}</p>
        ${hasMiddle(b) ? check("band.seal", text.t("landing.seal"), b.seal === true) : ""}`,
      )}
      ${box(
        ctx,
        "band-look",
        text.t("landing.background"),
        drawn(
          "band.background",
          b.background ?? "",
          [
            ["", swatch("is-band"), text.t("landing.bgNone")],
            ["soft", swatch("is-band bg-soft"), text.t("landing.bgSoft")],
            ["accent", swatch("is-band bg-accent"), text.t("landing.bgAccent")],
            ["sheet", swatch("is-band bg-sheet"), text.t("landing.bgSheet")],
            ["solid", swatch("is-band bg-solid"), text.t("landing.bgSolid")],
          ],
          text.t("landing.background"),
          false,
        ),
      )}
      ${box(
        ctx,
        "band-room",
        text.t("landing.spacing"),
        choice("band.spacing", b.height ? "own" : (b.spacing ?? ""), [
          ["compact", text.t("landing.spaceCompact")],
          ["", text.t("landing.spaceNormal")],
          ["airy", text.t("landing.spaceAiry")],
          ["screen", text.t("landing.spaceScreen")],
        ], text.t("landing.spacing")) +
          heightRow("band.height", b.height ?? 0, text) +
          choice("band.width", b.width ?? "", BAND_WIDTHS.map((w): [string, string] => [w, widthName(w, text)]), text.t("landing.width")) +
          check("band.overlap", text.t("landing.overlap"), b.overlap === true),
      )}
    </div>`;
}

export function layoutName(l: LandingColumns, text: Text): string {
  return text.t(`landing.layouts.${l.replace(/-/g, "_")}`);
}

/** A layout, drawn as its columns. */
export function layoutDiagram(l: LandingColumns): string {
  if (l === "mosaic" || l === "tabs") {
    return `<span class="lpe-diagram is-${l}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
  }
  return `<span class="lpe-diagram" aria-hidden="true">${l
    .split("-")
    .map((w) => `<i class="w${w}"></i>`)
    .join("")}</span>`;
}

const KIND_ICONS: Record<LandingKind, (s?: number) => string> = {
  heading: icons.overview,
  text: icons.edit,
  search: icons.search,
  boards: icons.repository,
  reports: icons.idea,
  roadmap: icons.open,
  statistics: icons.monitor,
  links: icons.link,
  image: icons.image,
  calendar: icons.clock,
};

export function kindIcon(kind: LandingKind, size = 16): string {
  return KIND_ICONS[kind](size);
}

/** The field for a height set by hand, of a band or of a row of modules; empty is automatic. */
function heightRow(bind: string, height: number, text: Text): string {
  return row(
    text.t("landing.height"),
    `<input id="${fieldID(bind)}" class="lpe-count" type="number" inputmode="numeric" min="${BAND_HEIGHT.min}" max="${BAND_HEIGHT.max}" step="${BAND_HEIGHT.step}"
      data-bind="${bind}" value="${height || ""}" placeholder="${escapeAttr(text.t("landing.heightAuto"))}" />`,
    fieldID(bind),
  );
}

// --- a module ---

const NAMED = new Set<LandingKind>(["boards", "reports", "roadmap", "statistics", "links", "calendar"]);

function modulePanel(m: LandingModule, layout: string, height: number, ctx: PanelContext, text: Text): string {
  const fields: Partial<Record<PanelTab, string>> = {
    content: contentFields(m, ctx, text),
    design: designFields(m, ctx, text, layout),
    style: styleFields(m, ctx, text) + box(ctx, "style-height", text.t("landing.height"), heightRow("height", height, text)),
  };
  const tabs = (
    [
      ["content", "landing.tabContent"],
      ["design", "landing.variant"],
      ["style", "landing.style"],
    ] as Array<[PanelTab, string]>
  ).filter(([t]) => fields[t]?.trim());
  const tab = tabs.some(([t]) => t === ctx.tab) ? ctx.tab : tabs[0]![0];
  return `${panelHead(kindIcon(m.kind), text.t(KIND_NAMES[m.kind]), text, tabs, tab)}
    <div class="lpe-panel-body">${fields[tab]}</div>`;
}

/** The marks a module or a link can be drawn with; empty is its own. */
function markChoices(text: Text): Array<[string, string]> {
  return [
    ["", text.t("landing.iconDefault")],
    ["idea", text.t("kind.idea")],
    ["bug", text.t("kind.bug")],
    ["check", text.t("landing.iconCheck")],
    ["queue", text.t("landing.iconQueue")],
    ["repository", text.t("overview.colRepository")],
    ["open", text.t("landing.iconOpen")],
    ["link", text.t("landing.iconLink")],
    ["overview", text.t("landing.iconOverview")],
  ];
}

/** The widths a tile of a mosaic can have, in twelfths: the server holds the same list. */
const SPANS = [3, 4, 5, 6, 7, 8, 9, 12];

const variantName = (v: string) => (v ? `landing.variant${v[0]!.toUpperCase()}${v.slice(1)}` : "landing.variantUsual");
/** The designs that lay their reports out themselves: how a row starts, and whether it is dated, is not a question there. */
const NO_ROWS = new Set(["door", "podium", "chat", "deck", "bubbles", "notes", "headlines", "featured"]);

/** How the module is drawn: its design, and what that design can show or leave out. */
function designFields(m: LandingModule, ctx: PanelContext, text: Text, layout: string): string {
  const v = m.variant ?? "";
  const all = designsOf(m.kind);
  const gallery = all.length
    ? drawn("variant", v, all.map((d): [string, string, string] => [d, designDrawing(m.kind, d), text.t(variantName(d))]), text.t("landing.variant"), false)
    : "";
  let shows = "";
  switch (m.kind) {
    case "heading":
      shows =
        choice("align", m.align ?? "", [["", text.t("landing.alignCenter")], ["start", text.t("landing.alignStart")]], text.t("landing.align")) +
        check("hide_logo", text.t("landing.showLogo"), m.hide_logo !== true, true) +
        (m.hide_logo
          ? ""
          : choice("logo_size", m.logo_size ?? "", [["small", text.t("landing.logoSmall")], ["", text.t("landing.logoMedium")], ["large", text.t("landing.logoLarge")]], text.t("landing.logoSize"))) +
        check("with_search", text.t("landing.showSearch"), m.with_search === true);
      break;
    case "text":
      shows = choice("tone", m.tone ?? "", [["", text.t("landing.toneNormal")], ["note", text.t("landing.toneNote")], ["notice", text.t("landing.toneNotice")]], text.t("landing.tone"));
      break;
    case "reports":
      shows =
        (NO_ROWS.has(v)
          ? ""
          : select("lead", text.t("landing.lead"), m.lead ?? "", [
              ["", text.t("landing.leadAuto")],
              ["votes", text.t("landing.leadVotes")],
              ["kind", text.t("landing.leadKind")],
              ["none", text.t("landing.leadNone")],
            ])) +
        (NO_ROWS.has(v) && v !== "chat"
          ? ""
          : select("date", text.t("landing.date"), m.date ?? "", [
              ["", text.t("landing.dateAuto")],
              ["show", text.t("landing.dateShow")],
              ["hide", text.t("landing.dateHide")],
            ])) +
        (v === "door" ? "" : check("hide_project", text.t("landing.showProject"), m.hide_project !== true, true)) +
        (NO_ROWS.has(v) ? "" : check("show_status", text.t("landing.showStatus"), m.show_status === true)) +
        check("hide_more", text.t("landing.showMore"), m.hide_more !== true, true);
      break;
    case "boards":
      shows =
        (v === "" ? choice("display", m.display ?? "", [["", text.t("landing.displayCards")], ["list", text.t("landing.displayList")]], text.t("landing.display")) : "") +
        check("hide_more", text.t("landing.showMore"), m.hide_more !== true, true);
      break;
  }
  if ((m.kind === "boards" && v === "") || (m.kind === "reports" && !NO_ROWS.has(v))) {
    shows += choice("density", m.density ?? "", [["", text.t("landing.densityNormal")], ["compact", text.t("landing.densityCompact")]], text.t("landing.density"));
  }
  const tile =
    layout === "mosaic"
      ? choice("span", String(m.span ?? 4), SPANS.map((n): [string, string] => [String(n), `${text.number(n)}/${text.number(12)}`]), text.t("landing.tileWidth")) +
        check("tall", text.t("landing.tileTall"), m.tall === true)
      : "";
  return box(ctx, "design", text.t("landing.variant"), gallery) + box(ctx, "design-shows", text.t("landing.shows"), shows) + box(ctx, "design-tile", text.t("landing.tile"), tile);
}

/** What dresses a module's box and words, each over what the page's theme gives. */
function styleFields(m: LandingModule, ctx: PanelContext, text: Text): string {
  const std = text.t("landing.iconDefault");
  const any = (...keys: Array<keyof LandingModule>) => ({ changed: keys.some((k) => !!m[k]) });
  return (
    box(
      ctx,
      "style-box",
      text.t("landing.shape"),
      drawn(
        "style",
        m.style ?? "",
        [
          ["", swatch("is-mod"), text.t("landing.styleCard")],
          ["soft", swatch("is-mod s-soft"), text.t("landing.styleSoft")],
          ["plain", swatch("is-mod s-plain"), text.t("landing.stylePlain")],
          ["solid", swatch("is-mod s-solid"), text.t("landing.bgSolid")],
        ],
        text.t("landing.shape"),
        false,
      ) +
        choice("padding", m.padding ?? "", [["none", text.t("landing.paddingNone")], ["compact", text.t("landing.densityCompact")], ["", std], ["roomy", text.t("landing.paddingRoomy")]], text.t("landing.innerSpacing")) +
        choice("shadow", m.shadow ?? "", [["", std], ["none", text.t("landing.shadowNone")], ["soft", text.t("landing.shadowSoft")], ["strong", text.t("landing.shadowStrong")]], text.t("landing.shadow")),
    ) +
    box(
      ctx,
      "style-colours",
      text.t("landing.colours"),
      colour("ink", text.t("landing.inkColour"), m.ink, text) + colour("fill", text.t("landing.fillColour"), m.fill, text) + colour("border_color", text.t("landing.borderColour"), m.border_color, text),
      any("ink", "fill", "border_color"),
    ) +
    box(
      ctx,
      "style-border",
      text.t("landing.border"),
      choice("border", m.border ?? "", [["", std], ["none", text.t("landing.borderNone")], ["thin", text.t("landing.borderThin")], ["medium", text.t("landing.borderMedium")], ["thick", text.t("landing.borderThick")]], text.t("landing.border")) +
        choice("border_style", m.border_style ?? "", [["", std], ["dashed", text.t("landing.borderDashed")], ["dotted", text.t("landing.borderDotted")]], text.t("landing.borderStyle")) +
        choice("corners", m.corners ?? "", [["", std], ["sharp", text.t("landing.radiusSharp")], ["round", text.t("landing.radiusRound")]], text.t("landing.radius")),
      { start: false, ...any("border", "border_style", "corners") },
    ) +
    box(
      ctx,
      "style-text",
      text.t("landing.textGroup"),
      choice("text_size", m.text_size ?? "", [["small", text.t("landing.sizeSmall")], ["", std], ["large", text.t("landing.sizeLarge")], ["xlarge", text.t("landing.sizeXLarge")]], text.t("landing.textSize")) +
        choice("text_weight", m.text_weight ?? "", [["", std], ["medium", text.t("landing.weightMedium")], ["bold", text.t("landing.weightBold")]], text.t("landing.textWeight")),
      { start: false, ...any("text_size", "text_weight") },
    )
  );
}

/** What the module says and what it shows. */
function contentFields(m: LandingModule, ctx: PanelContext, text: Text): string {
  const scope = () => select("scope", text.t("landing.scope"), m.scope ?? "", scopeOptions(ctx.boards, m.scope ?? "", text));
  const v = m.variant ?? "";
  let words = "";
  let data = "";
  switch (m.kind) {
    case "heading": {
      const own = headingWords(m, ctx.instance, text);
      return (
        box(
          ctx,
          "words",
          text.t("landing.textGroup"),
          input("title", text.t("landing.title"), m.title ?? "", { placeholder: own.title, max: 120 }) +
            input("subtitle", text.t("landing.subtitle"), m.subtitle ?? "", { placeholder: own.subtitle, max: 240, long: true }) +
            `<p class="hint">${escapeHTML(text.t("landing.writeOnPage"))}</p>`,
        ) + box(ctx, "links", text.t("landing.moduleLinks"), linksFields(m.links ?? [], ctx, text))
      );
    }
    case "text":
      return `<p class="hint">${escapeHTML(text.t("landing.writeOnPage"))}</p>`;
    case "search":
      return `<p class="hint">${escapeHTML(text.t("landing.aboutSearch"))}</p>`;
    case "image":
      return (
        box(ctx, "image", text.t("landing.kindImage"), picture(m.image, "image", text)) +
        box(
          ctx,
          "words",
          text.t("landing.textGroup"),
          input("alt", text.t("landing.alt"), m.alt ?? "", { hint: text.t("landing.altHint"), max: 200, required: !!m.image }) + input("caption", text.t("landing.caption"), m.caption ?? "", { max: 200 }),
        )
      );
    case "boards":
      data = count("rows", text.t(v === "orbit" || v === "chapters" ? "landing.rows" : "landing.projectsPerOrg"), m.rows || (v === "chapters" ? 3 : v === "orbit" ? 8 : 6), 1, 20) + scope();
      break;
    case "reports":
      data =
        select("show", text.t("landing.show"), m.show === "most_voted" ? "" : (m.show ?? ""), [
          ["", text.t("landing.moduleVoted")],
          ["recently_done", text.t("landing.moduleDone")],
          ["latest", text.t("landing.moduleActivity")],
          ["planned", text.t("landing.showPlanned")],
        ]) +
        select("sort", text.t("board.sort"), m.sort ?? "", [
          ["", text.t("landing.sortOwn")],
          ["new", text.t("board.sortNew")],
          ["votes", text.t("board.sortVotes")],
        ]) +
        scope() +
        count("rows", text.t("landing.rows"), m.rows || 5, 1, 20) +
        count("skip", text.t("landing.skip"), m.skip ?? 0, 0, 20) +
        choice("type", m.type ?? "", [["", text.t("board.all")], ["bug", text.t("overview.bugs")], ["idea", text.t("overview.ideas")]], text.t("overview.colType")) +
        (m.show === "recently_done" || m.show === "planned" ? "" : check("open_only", text.t("landing.openOnly"), m.open_only === true));
      break;
    case "statistics":
      data =
        (v === "ring" || v === "pulse"
          ? ""
          : select("figure", text.t("landing.figure"), m.figure ?? "", [
              ["", text.t("landing.figureAll")],
              ["received", text.t("landing.countReceived")],
              ["open", text.t("landing.countOpen")],
              ["done", text.t("landing.countDone")],
              ["votes", text.t("landing.countVotes")],
              ["projects", text.t("landing.countProjects")],
            ])) +
        scope() +
        (v === "ring" ? count("rows", text.t("landing.rows"), m.rows || 5, 1, 20) : "");
      break;
    case "roadmap":
      data = scope() + count("rows", text.t("landing.perStop"), m.rows || 4, 1, 20);
      break;
    case "calendar":
      data =
        choice("events", m.events ?? "", [["", text.t("board.all")], ["received", text.t("landing.countReceived")], ["done", text.t("landing.countDone")]], text.t("landing.show")) + scope();
      break;
  }
  if (NAMED.has(m.kind)) {
    words =
      input("name", text.t("landing.name"), m.name ?? "", { placeholder: moduleLabel({ ...m, name: "" }, text) || text.t("landing.nameDefault"), max: 80 }) +
      (v === "door" ? input("about", text.t("landing.lineBelow"), m.about ?? "", { placeholder: text.t(m.type === "bug" ? "landing.doorBugLine" : "landing.doorIdeaLine"), max: 240 }) : "") +
      check("hide_name", text.t("landing.showName"), m.hide_name !== true, true) +
      (m.hide_name || v === "door" || v === "callout" ? "" : select("icon", text.t("landing.icon"), m.icon ?? "", markChoices(text)));
  }
  return (
    box(ctx, "data", text.t("landing.data"), data) +
    (m.kind === "links" ? box(ctx, "links", text.t("landing.moduleLinks"), linksFields(m.links ?? [], ctx, text)) : "") +
    box(ctx, "name", text.t("landing.textGroup"), words)
  );
}

/** The list of links, each one a line that opens on what it is made of. */
function linksFields(links: LandingLink[], ctx: PanelContext, text: Text, foot = false): string {
  const boards = scopeOptions(ctx.boards, "", text, true);
  const targets: Array<[string, string]> = [
    ["form", text.t("landing.toForm")],
    ["board", text.t("landing.toBoard")],
    ["roadmap", text.t("landing.toRoadmap")],
    ["url", text.t("landing.toURL")],
    ...((foot
      ? []
      : [
          ["section", text.t("landing.toSection")],
          ["bug", text.t("landing.reportBug")],
          ["idea", text.t("landing.reportIdea")],
        ]) as Array<[string, string]>),
  ];
  const rows = links
    .map((l, i) => {
      const field = (name: string) => `data-link="${i}" data-link-field="${name}" id="lpe-link-${i}-${name}"`;
      const id = (name: string) => `lpe-link-${i}-${name}`;
      const pick = (name: string, empty: string, options: Array<[string, string]>) =>
        `<select ${field(name)}><option value="">${escapeHTML(empty)}</option>${options
          .map(([v, n]) => `<option value="${escapeAttr(v)}"${v === l.scope ? " selected" : ""}>${escapeHTML(n)}</option>`)
          .join("")}</select>`;
      const where =
        l.to === "bug" || l.to === "idea"
          ? `<p class="hint">${escapeHTML(text.t("landing.reportWhere"))}</p>`
          : l.to === "section"
            ? row(text.t("landing.section"), pick("scope", text.t("landing.linkPickSection"), ctx.places), id("scope"))
            : l.to === "url"
              ? tall(text.t("landing.linkURL"), `<input type="url" ${field("url")} value="${escapeAttr(l.url ?? "")}" placeholder="https://" />`, id("url"))
              : row(
                  text.t("landing.linkBoard"),
                  pick("scope", text.t("landing.linkPickBoard"), [...boards, ...(l.scope && !boards.some(([v]) => v === l.scope) ? [[l.scope, l.scope] as [string, string]] : [])]),
                  id("scope"),
                );
      const named = targets.find(([v]) => v === l.to)?.[1] ?? "";
      const open = ctx.open.get(`link-${i}`) === true;
      return `<li><details class="lpe-link" data-box="link-${i}"${open ? " open" : ""}>
        <summary>
          <span class="lpe-link-name"><b>${escapeHTML(l.label || named)}</b>${l.label ? `<span>${escapeHTML(named)}</span>` : ""}</span>
          <button type="button" class="lpe-tool" data-link="${i}" data-link-act="up" data-turn="up"
            title="${escapeAttr(text.t("landing.moveUp"))}" aria-label="${escapeAttr(text.t("landing.moveUp"))}" ${i === 0 ? "disabled" : ""}>${icons.chevron(14)}</button>
          <button type="button" class="lpe-tool" data-link="${i}" data-link-act="remove" data-danger="1"
            title="${escapeAttr(text.t("action.remove"))}" aria-label="${escapeAttr(text.t("action.remove"))}">${icons.remove(14)}</button>
          <span class="lpe-turn" aria-hidden="true">${icons.chevron(14)}</span>
        </summary>
        <div class="lpe-box-body">
          ${tall(
            text.t("landing.linkLabel"),
            `<input type="text" ${field("label")} value="${escapeAttr(l.label)}" maxlength="80"
              placeholder="${escapeAttr(l.to === "section" || l.to === "bug" || l.to === "idea" ? text.t("landing.nameDefault") : "")}" />`,
            id("label"),
          )}
          ${row(text.t("landing.linkTo"), `<select ${field("to")}>${targets.map(([v, n]) => `<option value="${v}"${v === l.to ? " selected" : ""}>${escapeHTML(n)}</option>`).join("")}</select>`, id("to"))}
          ${where}
          ${
            foot
              ? ""
              : tall(text.t("landing.linkAbout"), `<input type="text" ${field("about")} value="${escapeAttr(l.about ?? "")}" maxlength="80" />`, id("about")) +
                row(
                  text.t("landing.icon"),
                  `<select ${field("icon")}>${markChoices(text).map(([v, n]) => `<option value="${escapeAttr(v)}"${v === (l.icon ?? "") ? " selected" : ""}>${escapeHTML(n)}</option>`).join("")}</select>`,
                  id("icon"),
                )
          }
          <label class="lpe-row lpe-check"><span>${escapeHTML(text.t("landing.linkButton"))}</span>
            <span class="toggle"><input type="checkbox" role="switch" ${field("button")} ${l.button ? "checked" : ""} /><span class="toggle-track" aria-hidden="true"></span></span></label>
        </div>
      </details></li>`;
    })
    .join("");
  return `${rows ? `<ul class="lpe-links">${rows}</ul>` : `<p class="hint">${escapeHTML(text.t("landing.noLinks"))}</p>`}
    <button type="button" class="button ghost small lpe-add-link" data-act="add-link" ${links.length >= 8 ? "disabled" : ""}>
      ${icons.add(14)}<span>${escapeHTML(text.t("landing.addLink"))}</span></button>`;
}

// --- the pickers ----------------------------------------------------------------

type Card = [kind: string, icon: string, name: string, about: string];

function pickerDialog(id: string, title: string, lead: string, groups: Array<[string, string]>, text: Text): string {
  return `<dialog class="modal chooser lpe-picker" id="${escapeAttr(id)}">
    <div class="picker-head">
      <div class="title-group">
        <h2>${escapeHTML(title)}</h2>
        <p>${escapeHTML(lead)}</p>
      </div>
      <button type="button" class="picker-close" data-close
        aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(20)}</button>
    </div>
    ${groups
      .map(
        ([name, cards]) => `<section class="lpe-pick-group">
          <h3 class="lpe-group-name">${escapeHTML(name)}</h3>
          <div class="picker-grid">${cards}</div>
        </section>`,
      )
      .join("")}
  </dialog>`;
}

function cards(list: Card[], attr: string): string {
  return list
    .map(
      ([kind, icon, name, about]) => `<button type="button" class="picker-card" ${attr}="${escapeAttr(kind)}">
        <span class="picker-icon" aria-hidden="true">${icon}</span>
        <span class="picker-name">${escapeHTML(name)}</span>
        <span class="picker-about">${escapeHTML(about)}</span>
      </button>`,
    )
    .join("");
}

/** The ten kinds, in two groups: what the operator writes, and what the portal fills in. */
export function modulePicker(text: Text): string {
  const card = (kind: LandingKind, about: string): Card => [kind, kindIcon(kind, 32), text.t(KIND_NAMES[kind]), text.t(about)];
  const content = cards(
    [
      card("heading", "landing.aboutHeading"),
      card("text", "landing.aboutText"),
      card("links", "landing.aboutLinks"),
      card("image", "landing.aboutImage"),
      card("search", "landing.aboutSearch"),
    ],
    "data-pick",
  );
  const portal = cards(
    [
      card("boards", "landing.aboutBoards"),
      card("reports", "landing.aboutReports"),
      card("roadmap", "landing.aboutRoadmap"),
      card("statistics", "landing.aboutStats"),
      card("calendar", "landing.aboutCalendar"),
    ],
    "data-pick",
  );
  return pickerDialog(
    "lpe-module-picker",
    text.t("landing.newModule"),
    text.t("landing.newModuleLead"),
    [
      [text.t("landing.groupContent"), content],
      [text.t("landing.groupPortal"), portal],
    ],
    text,
  );
}

/** The ready-made sections a new one can start from, by id. */
export const READY_MADE = ["heading", "where", "lists", "points", "roadmap", "text", "links"] as const;
export type ReadyMade = (typeof READY_MADE)[number];

/** A section: empty in one of the six layouts, or one of the ready-made ones. */
export function sectionPicker(text: Text): string {
  const layouts = cards(
    LANDING_LAYOUTS.map((l): Card => [
      `layout:${l}`,
      layoutDiagram(l),
      layoutName(l, text),
      text.t("landing.aboutEmpty"),
    ]),
    "data-pick-section",
  );
  const readyIcons: Record<ReadyMade, string> = {
    heading: icons.overview(32),
    where: icons.repository(32),
    lists: icons.idea(32),
    points: icons.check(32),
    roadmap: icons.open(32),
    text: icons.edit(32),
    links: icons.link(32),
  };
  const ready = cards(
    READY_MADE.map((r): Card => [
      `ready:${r}`,
      readyIcons[r],
      text.t(`landing.ready.${r}`),
      text.t(`landing.readyAbout.${r}`),
    ]),
    "data-pick-section",
  );
  return pickerDialog(
    "lpe-section-picker",
    text.t("landing.newSection"),
    text.t("landing.newSectionLead"),
    [
      [text.t("landing.groupReady"), ready],
      [text.t("landing.groupLayouts"), layouts],
    ],
    text,
  );
}

// --- writing --------------------------------------------------------------------

/** The bar that follows whichever block of words has the cursor. */
export function wordsBar(text: Text): string {
  const tool = (does: string, label: string, icon: string, wide = false) =>
    `<button type="button" class="words-tool${wide ? " wide" : ""}" data-do="${escapeAttr(does)}"
      title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">${icon}</button>`;

  const ink = (name: string, label: string) =>
    `<button type="button" class="words-ink ${name}" data-do="ink:${escapeAttr(name)}"
      title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}"><span></span></button>`;

  return `<div class="words-bar" hidden>
    <div class="words-group">
      ${tool("formatBlock:h2", text.t("words.h2"), "H2", true)}
      ${tool("formatBlock:h3", text.t("words.h3"), "H3", true)}
      ${tool("formatBlock:p", text.t("words.paragraph"), "P", true)}
    </div>
    <div class="words-group">
      ${tool("bold", text.t("words.bold"), icons.bold(15))}
      ${tool("italic", text.t("words.italic"), icons.italic(15))}
      ${tool("underline", text.t("words.underline"), icons.underline(15))}
      ${tool("strikeThrough", text.t("words.strike"), icons.strike(15))}
    </div>
    <div class="words-group">
      ${tool("align:align-start", text.t("words.alignStart"), icons.alignStart(15))}
      ${tool("align:align-center", text.t("words.alignCenter"), icons.alignCenter(15))}
      ${tool("align:align-end", text.t("words.alignEnd"), icons.alignEnd(15))}
    </div>
    <div class="words-group">
      ${tool("insertUnorderedList", text.t("words.bullets"), icons.bullets(15))}
      ${tool("insertOrderedList", text.t("words.numbers"), icons.numbers(15))}
      ${tool("link:", text.t("words.link"), icons.link(15))}
      ${tool("image:", text.t("words.image"), icons.image(15))}
    </div>
    <div class="words-group">
      ${ink("ink-plain", text.t("words.inkPlain"))}
      ${ink("ink-dim", text.t("words.inkDim"))}
      ${ink("ink-accent", text.t("words.inkAccent"))}
      ${ink("ink-success", text.t("words.inkSuccess"))}
      ${ink("ink-info", text.t("words.inkInfo"))}
    </div>
  </div>`;
}
