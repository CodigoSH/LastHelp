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
  headingWords,
  KIND_NAMES,
  LANDING_LAYOUTS,
  landingPage,
  type LandingBand,
  type LandingContent,
  type LandingReport,
  type LandingBoard,
  type LandingColumns,
  type LandingKind,
  type LandingLink,
  type LandingModule,
  type LandingSettings,
} from "./landing";
import { LANDING_THEMES, themed, type LandingTheme } from "./landingThemes";
import type { Text } from "./templates";

// --- the bar ------------------------------------------------------------------

export interface EditBarState {
  canUndo: boolean;
  canRedo: boolean;
  phone: boolean;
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
      ${barTool("desktop", text.t("landing.previewDesktop"), icons.monitor(16), true, !s.phone)}
      ${barTool("phone", text.t("landing.previewPhone"), phoneIcon(), true, s.phone)}
    </div>
    ${state}
    <div class="lpe-bar-group end">
      <button type="button" class="button small ghost lpe-bar-page" data-bar="settings" aria-pressed="${s.pageOpen === true}">${icons.palette(16)}<span>${escapeHTML(text.t("landing.pageSettings"))}</span></button>
    </div>
  </div>`;
}

function phoneIcon(): string {
  return `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false">
    <rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>`;
}

// --- the panel ----------------------------------------------------------------

export interface PanelContext {
  boards: LandingBoard[];
  /** What the page's data modules hold now, which a theme's preview is drawn from. */
  content: LandingContent;
  instance: { name?: string };
  tab: "content" | "appearance";
  /** The default name a band of the default page wears, or "". */
  defaultName: (band: LandingBand) => string;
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
 */
export function panel(
  chosen:
    | { band: LandingBand }
    | { module: LandingModule; layout?: string }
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
  return modulePanel(chosen.module, chosen.layout ?? "", ctx, text);
}

function panelHead(icon: string, title: string, text: Text): string {
  return `<header class="lpe-panel-head">
    <span class="lpe-panel-icon" aria-hidden="true">${icon}</span>
    <h2>${escapeHTML(title)}</h2>
    <button type="button" class="lpe-close" data-bar="deselect"
      title="${escapeAttr(text.t("action.close"))}" aria-label="${escapeAttr(text.t("action.close"))}">${icons.close(16)}</button>
  </header>`;
}

/** A segmented choice: a short closed list, all visible at once. */
function choice(bind: string, current: string, options: Array<[string, string]>, label: string): string {
  return `<div class="field">
    <span class="label">${escapeHTML(label)}</span>
    <div class="segmented lpe-seg" role="radiogroup" aria-label="${escapeAttr(label)}">
      ${options
        .map(
          ([value, name]) => `<button type="button" class="segment${value === current ? " on" : ""}" role="radio"
            aria-checked="${value === current}" data-set="${escapeAttr(bind)}" data-value="${escapeAttr(value)}">
            <span>${escapeHTML(name)}</span></button>`,
        )
        .join("")}
    </div>
  </div>`;
}

function input(bind: string, label: string, value: string, opts: { placeholder?: string; hint?: string; max?: number; required?: boolean; type?: string } = {}): string {
  const id = `lpe-${bind.replace(/\W/g, "-")}`;
  return `<div class="field">
    ${opts.hint ? `<div class="field-head"><label for="${escapeAttr(id)}">${escapeHTML(label)}</label>${infoTip(opts.hint)}</div>` : `<label for="${escapeAttr(id)}">${escapeHTML(label)}</label>`}
    <input id="${escapeAttr(id)}" type="${escapeAttr(opts.type ?? "text")}" data-bind="${escapeAttr(bind)}"
      value="${escapeAttr(value)}" ${opts.placeholder ? `placeholder="${escapeAttr(opts.placeholder)}"` : ""}
      ${opts.max ? `maxlength="${opts.max}"` : ""} ${opts.required ? "required" : ""} autocomplete="off" />
  </div>`;
}

/** A sentence that names a setting of the server: the name is set in code, so it reads as a name and not as a broken key. */
const SETTINGS = /LASTHELP_[A-Z_]+/g;
function setting(sentence: string): string {
  return escapeHTML(sentence).replace(SETTINGS, (name) => `<code>${name}</code>`);
}

function check(bind: string, label: string, on: boolean, invert = false): string {
  return `<label class="lpe-check">
    <input type="checkbox" data-bind="${escapeAttr(bind)}" ${invert ? 'data-invert="1"' : ""} ${on ? "checked" : ""} />
    <span>${escapeHTML(label)}</span>
  </label>`;
}

/** The colours offered as one-click swatches, the same few everywhere a colour is chosen. */
const SWATCHES = ["#e8520e", "#f87171", "#fb923c", "#facc15", "#4ade80", "#2dd4bf", "#60a5fa", "#a78bfa", "#f472b6", "#9ca3af"];

/** A set of controls under a title, drawn as a box with its name on the edge. */
function group(title: string, body: string): string {
  return `<fieldset class="lpe-grp"><legend>${escapeHTML(title)}</legend>${body}</fieldset>`;
}

/** A colour for one part of a module: the theme's own first, a swatch each, and any other at the end. */
function colour(bind: string, label: string, value: string | undefined, text: Text): string {
  const own = SWATCHES.map((c) => c.toLowerCase());
  const other = !!value && !own.includes(value.toLowerCase());
  const std = text.t("landing.iconDefault");
  return `<div class="field">
    <span class="label">${escapeHTML(label)}</span>
    <div class="lpe-sws" role="radiogroup" aria-label="${escapeAttr(label)}">
      <button type="button" role="radio" class="lpe-sw lpe-sw-theme" aria-checked="${!value}" data-set="${escapeAttr(bind)}" data-value="" title="${escapeAttr(std)}" aria-label="${escapeAttr(std)}"></button>
      ${SWATCHES.map(
        (c) => `<button type="button" role="radio" class="lpe-sw" aria-checked="${value?.toLowerCase() === c}" data-set="${escapeAttr(bind)}" data-value="${c}" aria-label="${c}"></button>`,
      ).join("")}
      <span class="lpe-sw lpe-sw-other${other ? " on" : ""}" title="${escapeAttr(text.t("landing.accentColour"))}">
        <input type="color" data-bind="${escapeAttr(bind)}" value="${escapeAttr(value || "#888888")}" aria-label="${escapeAttr(text.t("landing.accentColour"))}" />
      </span>
    </div>
  </div>`;
}

/** What dresses a module's box and words, each over what the page's theme gives. */
function frameGroups(m: LandingModule, text: Text): string {
  const std = text.t("landing.iconDefault");
  return `${group(
    text.t("landing.colours"),
    colour("ink", text.t("landing.inkColour"), m.ink, text) +
      colour("fill", text.t("landing.fillColour"), m.fill, text) +
      colour("border_color", text.t("landing.borderColour"), m.border_color, text),
  )}
  ${group(
    text.t("landing.border"),
    choice("border", m.border ?? "", [["", std], ["none", text.t("landing.borderNone")], ["thin", text.t("landing.borderThin")], ["medium", text.t("landing.borderMedium")], ["thick", text.t("landing.borderThick")]], text.t("landing.border")) +
      choice("border_style", m.border_style ?? "", [["", std], ["dashed", text.t("landing.borderDashed")], ["dotted", text.t("landing.borderDotted")]], text.t("landing.borderStyle")) +
      choice("corners", m.corners ?? "", [["", std], ["sharp", text.t("landing.radiusSharp")], ["round", text.t("landing.radiusRound")]], text.t("landing.radius")) +
      choice("shadow", m.shadow ?? "", [["", std], ["none", text.t("landing.shadowNone")], ["soft", text.t("landing.shadowSoft")], ["strong", text.t("landing.shadowStrong")]], text.t("landing.shadow")),
  )}
  ${group(
    text.t("landing.textGroup"),
    choice("text_size", m.text_size ?? "", [["small", text.t("landing.sizeSmall")], ["", std], ["large", text.t("landing.sizeLarge")], ["xlarge", text.t("landing.sizeXLarge")]], text.t("landing.textSize")) +
      choice("text_weight", m.text_weight ?? "", [["", std], ["medium", text.t("landing.weightMedium")], ["bold", text.t("landing.weightBold")]], text.t("landing.textWeight")) +
      choice("padding", m.padding ?? "", [["none", text.t("landing.paddingNone")], ["compact", text.t("landing.densityCompact")], ["", std], ["roomy", text.t("landing.paddingRoomy")]], text.t("landing.innerSpacing")),
  )}`;
}

function select(bind: string, label: string, current: string, options: Array<[string, string]>, attrs = ""): string {
  const id = `lpe-${bind.replace(/\W/g, "-")}`;
  return `<div class="field">
    <label for="${escapeAttr(id)}">${escapeHTML(label)}</label>
    <select id="${escapeAttr(id)}" data-bind="${escapeAttr(bind)}" ${attrs}>
      ${options
        .map(
          ([value, name]) =>
            `<option value="${escapeAttr(value)}"${value === current ? " selected" : ""}>${escapeHTML(name)}</option>`,
        )
        .join("")}
    </select>
  </div>`;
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

/**
 * The page as a whole: what a browser tab and a shared link call it, the
 * picture a shared link shows, the links at its foot, and the way back to the
 * page every installation starts with.
 */
/**
 * What a theme's preview is filled with: the installation's own projects and reports when it has any, and a few
 * invented ones when it does not, so a theme is always judged on a page that looks lived in.
 */
function previewContent(theme: LandingTheme, ctx: PanelContext, text: Text): LandingContent {
  const real = Object.values(ctx.content);
  const reports = (real.find((v) => Array.isArray(v) && v.length > 0 && "public_id" in (v[0] as object)) as LandingReport[] | undefined) ?? [
    { public_id: "a", title: text.t("landing.sampleReport1"), kind: "idea", status: "planned", votes: 24, board: "Atlas", changed_at: 1 },
    { public_id: "b", title: text.t("landing.sampleReport2"), kind: "bug", status: "done", votes: 9, board: "Atlas", closed_at: 1, changed_at: 1 },
    { public_id: "c", title: text.t("landing.sampleReport3"), kind: "idea", status: "open", votes: 5, board: "Orbit", changed_at: 1 },
  ];
  const boards: LandingBoard[] = ctx.boards.length
    ? ctx.boards.slice(0, 6)
    : ["Atlas", "Orbit", "Nova"].map((name) => ({ org: "o", org_name: "Org", slug: name.toLowerCase(), name, accepts_bugs: true, accepts_ideas: true, total_bugs: 12, total_ideas: 30, standing: { new: 6, planned: 5, in_progress: 3, done: 28 } }));
  const out: LandingContent = {};
  const standing = { new: 19, planned: 8, in_progress: 4, done: 87 };
  for (const m of theme.bands().flatMap((b) => b.cells.flat())) {
    if (m.kind === "boards") out[m.id] = boards.slice(0, m.rows ?? 6);
    else if (m.kind === "reports") out[m.id] = (m.show === "most_voted" ? [...reports].sort((a, b) => b.votes - a.votes) : reports).slice(m.skip ?? 0).slice(0, m.rows ?? 5);
    else if (m.kind === "statistics") out[m.id] = { received: 128, open: 31, done: 87, votes: 214, projects: boards.length, standing };
    else if (m.kind === "roadmap") out[m.id] = { open: reports.slice(0, 3), planned: reports.slice(0, 2), in_progress: reports.slice(0, 1), done: reports.slice(1, 3) };
  }
  return out;
}

/**
 * A theme as it looks: the page itself, drawn at about a fifth of its size and untouchable. What the card shows is what applying it makes, because it is made by the same code.
 */
function themePreview(t: LandingTheme, set: LandingSettings, ctx: PanelContext, text: Text): string {
  // Without its foot: a preview is the top of the page, and the foot is the operator's whatever the theme.
  const page = themed(t, { ...set, footer: [], footer_text: "", footer_hide_brand: true, footer_hide_credit: true });
  // The card is a button, and one inside another ends the first where the second begins: the page's own are drawn as spans.
  const drawn = landingPage(page, { instance: ctx.instance, content: previewContent(t, ctx, text) }, text).replace(/<(\/?)button\b/g, "<$1span");
  return `<span class="lpe-thumb" aria-hidden="true"><span class="lpe-thumb-page" inert>${drawn}</span></span>`;
}

/** The ready-made fronts, as cards to choose from: the one the page started from is marked. */
function themeGallery(set: LandingSettings, ctx: PanelContext, text: Text): string {
  return `<div class="field">
    <span class="label">${escapeHTML(text.t("landing.themes"))}</span>
    <div class="lpe-themes" role="list">
      ${LANDING_THEMES.map(
        (t) => `<button type="button" role="listitem" class="lpe-theme${(set.look ?? "") === t.id && set.look !== undefined ? " on" : ""}"
          data-act="theme" data-theme="${escapeAttr(t.id)}">
          ${themePreview(t, set, ctx, text)}
          <span class="lpe-theme-name">${escapeHTML(text.t(t.name))}</span>
          <span class="lpe-theme-about">${escapeHTML(text.t(t.about))}</span>
        </button>`,
      ).join("")}
    </div>
    <p class="hint">${escapeHTML(text.t("landing.themesHint"))}</p>
  </div>`;
}

/** Every choice that dresses the page, each one the operator's to change after a theme set it. */
function pageDress(set: LandingSettings, text: Text): string {
  const std = text.t("landing.iconDefault");
  return `<div class="lpe-group">
    <span class="label">${escapeHTML(text.t("landing.appearance"))}</span>
    ${select("page.frame", text.t("landing.frameShape"), set.frame ?? "", [
      ["", text.t("landing.frameStacked")],
      ["sidebar", text.t("landing.frameSidebar")],
      ["split", text.t("landing.frameSplit")],
    ])}
    ${set.frame
      ? `${choice("page.side", set.side ?? "", [["", text.t("landing.sideStart")], ["end", text.t("landing.sideEnd")]], text.t("landing.side"))}
         <p class="hint">${escapeHTML(text.t("landing.frameHint"))}</p>`
      : ""}
    ${select("page.cards", text.t("landing.cardStyle"), set.cards ?? "", [
      ["", std],
      ["outline", text.t("landing.cardOutline")],
      ["raised", text.t("landing.cardRaised")],
      ["flat", text.t("landing.cardFlat")],
      ["line", text.t("landing.cardLine")],
      ["marked", text.t("landing.cardMarked")],
    ])}
    ${select("page.radius", text.t("landing.radius"), set.radius ?? "", [
      ["sharp", text.t("landing.radiusSharp")],
      ["", std],
      ["round", text.t("landing.radiusRound")],
    ])}
    ${select("page.titles", text.t("landing.titleStyle"), set.titles ?? "", [
      ["", std],
      ["rule", text.t("landing.titleRule")],
      ["centered", text.t("landing.titleCentered")],
      ["caps", text.t("landing.titleCaps")],
      ["plain", text.t("landing.titlePlain")],
    ])}
    ${select("page.backdrop", text.t("landing.backdrop"), set.backdrop ?? "", [
      ["", std],
      ["plain", text.t("landing.backdropPlain")],
      ["gradient", text.t("landing.backdropGradient")],
      ["mesh", text.t("landing.backdropMesh")],
      ["dots", text.t("landing.backdropDots")],
      ["grid", text.t("landing.backdropGrid")],
      ["paper", text.t("landing.backdropPaper")],
    ])}
    ${select("page.font", text.t("landing.font"), set.font ?? "", [
      ["", std],
      ["sans", text.t("landing.fontSans")],
      ["serif", text.t("landing.fontSerif")],
      ["mono", text.t("landing.fontMono")],
    ])}
    ${select("page.density", text.t("landing.pageSpacing"), set.density ?? "", [
      ["compact", text.t("landing.densityCompact")],
      ["", std],
      ["airy", text.t("landing.densityAiry")],
    ])}
    ${select("page.width", text.t("landing.pageWidth"), set.width ?? "", [
      ["narrow", text.t("landing.widthNarrow")],
      ["", std],
      ["wide", text.t("landing.widthWide")],
    ])}
    <div class="field">
      <label for="lpe-page-accent">${escapeHTML(text.t("landing.accentColour"))}</label>
      <div class="lpe-accent">
        <input id="lpe-page-accent" type="color" data-bind="page.accent" value="${escapeAttr(set.accent ?? "#e8520e")}" />
        ${
          set.accent
            ? `<button type="button" class="button ghost small" data-act="drop-accent">${escapeHTML(text.t("landing.accentReset"))}</button>`
            : `<span class="hint">${escapeHTML(text.t("landing.iconDefault"))}</span>`
        }
      </div>
    </div>
  </div>`;
}

function pagePanel(set: LandingSettings, ctx: PanelContext, text: Text): string {
  return `${panelHead(icons.palette(16), text.t("landing.pageSettings"), text)}
    <div class="lpe-panel-body">
      ${themeGallery(set, ctx, text)}
      ${pageDress(set, text)}
      ${input("page.title", text.t("landing.pageTitle"), set.title ?? "", {
        placeholder: ctx.instance.name || text.t("app.name"),
        hint: text.t("landing.pageTitleHint"),
        max: 120,
      })}
      ${input("page.description", text.t("landing.pageDescription"), set.description ?? "", {
        hint: text.t("landing.pageDescriptionHint"),
        max: 200,
      })}
      <div class="field">
        <span class="label">${escapeHTML(text.t("landing.shareImage"))}</span>
        <div class="lpe-image">
          ${
            set.share_image
              ? `<img src="${escapeAttr(set.share_image)}" alt="" />`
              : `<div class="lpe-image-none">${icons.image(28)}</div>`
          }
          <div class="lpe-image-actions">
            <button type="button" class="button ghost small" data-act="pick-share">${icons.upload(14)}<span>${escapeHTML(
              text.t(set.share_image ? "landing.replaceImage" : "landing.uploadImage"),
            )}</span></button>
            ${
              set.share_image
                ? `<button type="button" class="button ghost small danger" data-act="drop-share">${escapeHTML(text.t("action.remove"))}</button>`
                : ""
            }
          </div>
        </div>
        <p class="hint">${setting(text.t("landing.shareImageHint"))}</p>
        ${ctx.shareReady ? "" : `<p class="hint lpe-warn">${icons.info(13)}<span>${setting(text.t("landing.shareImageNoURL"))}</span></p>`}
      </div>
      <div class="lpe-restore">
        <p class="hint">${escapeHTML(text.t("landing.restoreHint"))}</p>
        <button type="button" class="button ghost small danger" data-act="restore">${escapeHTML(text.t("landing.restore"))}</button>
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
      ${input("page.footer_text", text.t("landing.footerText"), set.footer_text ?? "", {
        placeholder: text.t("landing.footerTextPlaceholder"),
        max: 240,
      })}
      ${check("page.footer_hide_brand", text.t("landing.showBrand"), set.footer_hide_brand !== true, true)}
      ${check("page.footer_hide_credit", text.t("landing.showCredit"), set.footer_hide_credit !== true, true)}
      <div class="field">
        <span class="label">${escapeHTML(text.t("landing.footerLinks"))}</span>
        ${linksFields(set.footer ?? [], ctx, text, true)}
      </div>
    </div>`;
}

function bandPanel(b: LandingBand, ctx: PanelContext, text: Text): string {
  const fallback = ctx.defaultName(b);
  return `${panelHead(icons.section(16), text.t("landing.section"), text)}
    <div class="lpe-panel-body">
      ${input("band.name", text.t("landing.name"), b.name ?? "", {
        placeholder: fallback || text.t("landing.noName"),
        max: 80,
      })}
      ${fallback ? check("band.hide_name", text.t("landing.hideName"), b.hide_name === true) : ""}
      <div class="field">
        <span class="label">${escapeHTML(text.t("landing.layout"))}</span>
        <div class="lpe-layouts" role="radiogroup" aria-label="${escapeAttr(text.t("landing.layout"))}">
          ${LANDING_LAYOUTS.map(
            (l) => `<button type="button" class="lpe-layout${l === b.columns ? " on" : ""}" role="radio"
              aria-checked="${l === b.columns}" data-set="band.columns" data-value="${l}"
              title="${escapeAttr(layoutName(l, text))}" aria-label="${escapeAttr(layoutName(l, text))}">${layoutDiagram(l)}</button>`,
          ).join("")}
        </div>
        <p class="hint">${escapeHTML(text.t("landing.layoutHint"))}</p>
      </div>
      ${choice("band.background", b.background ?? "", [
        ["", text.t("landing.bgNone")],
        ["soft", text.t("landing.bgSoft")],
        ["accent", text.t("landing.bgAccent")],
        ["sheet", text.t("landing.bgSheet")],
        ["solid", text.t("landing.bgSolid")],
      ], text.t("landing.background"))}
      ${choice("band.width", b.width ?? "", [
        ["", text.t("landing.widthPage")],
        ["full", text.t("landing.widthFull")],
      ], text.t("landing.width"))}
      ${choice("band.spacing", b.spacing ?? "", [
        ["compact", text.t("landing.spaceCompact")],
        ["", text.t("landing.spaceNormal")],
        ["airy", text.t("landing.spaceAiry")],
        ["screen", text.t("landing.spaceScreen")],
      ], text.t("landing.spacing"))}
      ${check("band.overlap", text.t("landing.overlap"), b.overlap === true)}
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
};

export function kindIcon(kind: LandingKind, size = 16): string {
  return KIND_ICONS[kind](size);
}

const NAMED = new Set<LandingKind>(["boards", "reports", "roadmap", "statistics", "links"]);

function modulePanel(m: LandingModule, layout: string, ctx: PanelContext, text: Text): string {
  const tabs = `<div class="lpe-tabs" role="tablist">
    ${(["content", "appearance"] as const)
      .map(
        (t) => `<button type="button" role="tab" class="lpe-tab${ctx.tab === t ? " on" : ""}" aria-selected="${ctx.tab === t}"
          data-tab="${t}">${escapeHTML(text.t(t === "content" ? "landing.tabContent" : "landing.tabAppearance"))}</button>`,
      )
      .join("")}
  </div>`;
  const body = ctx.tab === "content" ? contentFields(m, ctx, text) : appearanceFields(m, text, layout);
  return `${panelHead(kindIcon(m.kind), text.t(KIND_NAMES[m.kind]), text)}
    ${tabs}
    <div class="lpe-panel-body">${body}</div>`;
}

/** The designs each kind of module can be drawn in besides its usual one: the server holds the same list. */
const VARIANTS: Partial<Record<LandingKind, string[]>> = {
  heading: ["display", "banner", "split", "masthead"],
  boards: ["tiles", "chips", "filter", "progress"],
  reports: ["ranked", "cards", "timeline", "table", "featured", "headlines", "axis", "months"],
  roadmap: ["board"],
  statistics: ["tiles", "inline", "progress"],
  links: ["cards", "menu", "callout"],
};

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

function appearanceFields(m: LandingModule, text: Text, layout = ""): string {
  const named = NAMED.has(m.kind);
  const reports = m.kind === "reports";
  const designs = (VARIANTS[m.kind] ?? []).map((v): [string, string] => [v, text.t(`landing.variant${v[0]!.toUpperCase()}${v.slice(1)}`)]);
  const shape =
    (designs.length ? choice("variant", m.variant ?? "", [["", text.t("landing.variantUsual")], ...designs], text.t("landing.variant")) : "") +
    choice("style", m.style ?? "", [["", text.t("landing.styleCard")], ["soft", text.t("landing.styleSoft")], ["plain", text.t("landing.stylePlain")], ["solid", text.t("landing.bgSolid")]], text.t("landing.style")) +
    (m.kind === "boards" || reports
      ? choice("density", m.density ?? "", [["", text.t("landing.densityNormal")], ["compact", text.t("landing.densityCompact")]], text.t("landing.density"))
      : "");
  const title = named
    ? input("name", text.t("landing.name"), m.name ?? "", { placeholder: text.t("landing.nameDefault"), max: 80 }) +
      check("hide_name", text.t("landing.hideName"), m.hide_name === true) +
      select("icon", text.t("landing.icon"), m.icon ?? "", markChoices(text))
    : "";
  const rows = reports
    ? select("lead", text.t("landing.lead"), m.lead ?? "", [
        ["", text.t("landing.leadAuto")],
        ["votes", text.t("landing.leadVotes")],
        ["kind", text.t("landing.leadKind")],
        ["none", text.t("landing.leadNone")],
      ]) +
      select("date", text.t("landing.date"), m.date ?? "", [
        ["", text.t("landing.dateAuto")],
        ["show", text.t("landing.dateShow")],
        ["hide", text.t("landing.dateHide")],
      ]) +
      check("hide_project", text.t("landing.showProject"), m.hide_project !== true, true) +
      check("show_status", text.t("landing.showStatus"), m.show_status === true) +
      check("hide_more", text.t("landing.showMore"), m.hide_more !== true, true)
    : m.kind === "boards"
      ? check("hide_more", text.t("landing.showMore"), m.hide_more !== true, true)
      : "";
  const tile =
    layout === "mosaic"
      ? choice("span", String(m.span ?? 4), SPANS.map((n): [string, string] => [String(n), `${text.number(n)}/${text.number(12)}`]), text.t("landing.tileWidth")) +
        check("tall", text.t("landing.tileTall"), m.tall === true)
      : "";
  return `${tile ? group(text.t("landing.tile"), tile) : ""}
  ${group(text.t("landing.shape"), shape)}
  ${title ? group(text.t("landing.name"), title) : ""}
  ${rows ? group(text.t("landing.listGroup"), rows) : ""}
  ${frameGroups(m, text)}`;
}

function contentFields(m: LandingModule, ctx: PanelContext, text: Text): string {
  const scope = (label = text.t("landing.scope")) => select("scope", label, m.scope ?? "", scopeOptions(ctx.boards, m.scope ?? "", text));
  switch (m.kind) {
    case "heading":
      return `${input("title", text.t("landing.title"), m.title ?? "", {
        placeholder: headingWords(m, ctx.instance, text).title,
        max: 120,
      })}
        ${input("subtitle", text.t("landing.subtitle"), m.subtitle ?? "", { placeholder: headingWords(m, ctx.instance, text).subtitle, max: 240 })}
        ${choice("align", m.align ?? "", [
          ["", text.t("landing.alignCenter")],
          ["start", text.t("landing.alignStart")],
        ], text.t("landing.align"))}
        ${check("hide_logo", text.t("landing.showLogo"), m.hide_logo !== true, true)}
        ${m.hide_logo ? "" : choice("logo_size", m.logo_size ?? "", [
          ["small", text.t("landing.logoSmall")],
          ["", text.t("landing.logoMedium")],
          ["large", text.t("landing.logoLarge")],
        ], text.t("landing.logoSize"))}
        ${check("with_search", text.t("landing.showSearch"), m.with_search === true)}
        <p class="hint">${escapeHTML(text.t("landing.writeOnPage"))}</p>
        <div class="field"><span class="label">${escapeHTML(text.t("landing.moduleLinks"))}</span>${linksFields(m.links ?? [], ctx, text)}</div>`;
    case "text":
      return `${choice("tone", m.tone ?? "", [
        ["", text.t("landing.toneNormal")],
        ["note", text.t("landing.toneNote")],
        ["notice", text.t("landing.toneNotice")],
      ], text.t("landing.tone"))}
        <p class="hint">${escapeHTML(text.t("landing.writeOnPage"))}</p>`;
    case "search":
      return `<p class="hint">${escapeHTML(text.t("landing.aboutSearch"))}</p>`;
    case "boards":
      return `${choice("display", m.display ?? "", [
        ["", text.t("landing.displayCards")],
        ["list", text.t("landing.displayList")],
      ], text.t("landing.display"))}
        ${input("rows", text.t("landing.projectsPerOrg"), String(m.rows || 6), { type: "number", max: 2 })}
        ${scope()}`;
    case "reports":
      return `${select("show", text.t("landing.show"), m.show === "most_voted" ? "" : (m.show ?? ""), [
        ["", text.t("landing.moduleVoted")],
        ["recently_done", text.t("landing.moduleDone")],
        ["latest", text.t("landing.moduleActivity")],
        ["planned", text.t("landing.showPlanned")],
      ])}
        ${choice("type", m.type ?? "", [
          ["", text.t("board.all")],
          ["bug", text.t("overview.bugs")],
          ["idea", text.t("overview.ideas")],
        ], text.t("overview.colType"))}
        ${select("sort", text.t("board.sort"), m.sort ?? "", [
          ["", text.t("landing.sortOwn")],
          ["new", text.t("board.sortNew")],
          ["votes", text.t("board.sortVotes")],
        ])}
        ${input("rows", text.t("landing.rows"), String(m.rows || 5), { type: "number", max: 2 })}
        ${input("skip", text.t("landing.skip"), String(m.skip ?? 0), { type: "number", max: 2 })}
        ${scope()}`;
    case "statistics":
      return `${select("figure", text.t("landing.figure"), m.figure ?? "", [
        ["", text.t("landing.figureAll")],
        ["received", text.t("landing.countReceived")],
        ["open", text.t("landing.countOpen")],
        ["done", text.t("landing.countDone")],
        ["votes", text.t("landing.countVotes")],
        ["projects", text.t("landing.countProjects")],
      ])}
        ${scope()}`;
    case "roadmap":
      return scope();
    case "links":
      return linksFields(m.links ?? [], ctx, text);
    case "image":
      return imageFields(m, text);
  }
}

function linksFields(links: LandingLink[], ctx: PanelContext, text: Text, foot = false): string {
  const boards = scopeOptions(ctx.boards, "", text, true);
  const rows = links
    .map((l, i) => {
      const where =
        l.to === "bug" || l.to === "idea"
          ? `<p class="hint">${escapeHTML(text.t("landing.reportWhere"))}</p>`
          : l.to === "section"
          ? `<select data-link="${i}" data-link-field="scope" aria-label="${escapeAttr(text.t("landing.section"))}">
               <option value="">${escapeHTML(text.t("landing.linkPickSection"))}</option>
               ${ctx.places.map(([v, n]) => `<option value="${escapeAttr(v)}"${v === l.scope ? " selected" : ""}>${escapeHTML(n)}</option>`).join("")}
             </select>`
          : l.to === "url"
          ? `<input type="url" data-link="${i}" data-link-field="url" value="${escapeAttr(l.url ?? "")}"
               placeholder="https://" aria-label="${escapeAttr(text.t("landing.linkURL"))}" />`
          : `<select data-link="${i}" data-link-field="scope" aria-label="${escapeAttr(text.t("landing.linkBoard"))}">
               <option value="">${escapeHTML(text.t("landing.linkPickBoard"))}</option>
               ${[...boards, ...(l.scope && !boards.some(([v]) => v === l.scope) ? [[l.scope, l.scope] as [string, string]] : [])]
                 .map(([v, n]) => `<option value="${escapeAttr(v)}"${v === l.scope ? " selected" : ""}>${escapeHTML(n)}</option>`)
                 .join("")}
             </select>`;
      return `<li class="lpe-link">
        <div class="lpe-link-head">
          <input type="text" data-link="${i}" data-link-field="label" value="${escapeAttr(l.label)}" maxlength="80"
            placeholder="${escapeAttr(text.t(l.to === "section" || l.to === "bug" || l.to === "idea" ? "landing.nameDefault" : "landing.linkLabel"))}" aria-label="${escapeAttr(text.t("landing.linkLabel"))}" />
          <button type="button" class="lpe-tool" data-link="${i}" data-link-act="up" data-turn="up"
            title="${escapeAttr(text.t("landing.moveUp"))}" aria-label="${escapeAttr(text.t("landing.moveUp"))}" ${i === 0 ? "disabled" : ""}>${icons.chevron(14)}</button>
          <button type="button" class="lpe-tool" data-link="${i}" data-link-act="remove" data-danger="1"
            title="${escapeAttr(text.t("action.remove"))}" aria-label="${escapeAttr(text.t("action.remove"))}">${icons.remove(14)}</button>
        </div>
        <select data-link="${i}" data-link-field="to" aria-label="${escapeAttr(text.t("landing.linkTo"))}">
          ${(
            [
              ["form", text.t("landing.toForm")],
              ["board", text.t("landing.toBoard")],
              ["roadmap", text.t("landing.toRoadmap")],
              ["url", text.t("landing.toURL")],
              ...(foot
                ? []
                : [
                    ["section", text.t("landing.toSection")],
                    ["bug", text.t("landing.reportBug")],
                    ["idea", text.t("landing.reportIdea")],
                  ]),
            ] as Array<[string, string]>
          )
            .map(([v, n]) => `<option value="${v}"${v === l.to ? " selected" : ""}>${escapeHTML(n)}</option>`)
            .join("")}
        </select>
        ${where}
        ${foot ? "" : `<input type="text" data-link="${i}" data-link-field="about" value="${escapeAttr(l.about ?? "")}" maxlength="80"
          placeholder="${escapeAttr(text.t("landing.linkAbout"))}" aria-label="${escapeAttr(text.t("landing.linkAbout"))}" />
        <select data-link="${i}" data-link-field="icon" aria-label="${escapeAttr(text.t("landing.icon"))}">
          ${markChoices(text).map(([v, n]) => `<option value="${escapeAttr(v)}"${v === (l.icon ?? "") ? " selected" : ""}>${escapeHTML(v ? n : `${text.t("landing.icon")}: ${n}`)}</option>`).join("")}
        </select>`}
        <label class="lpe-check">
          <input type="checkbox" data-link="${i}" data-link-field="button" ${l.button ? "checked" : ""} />
          <span>${escapeHTML(text.t("landing.linkButton"))}</span>
        </label>
      </li>`;
    })
    .join("");
  return `<ul class="lpe-links">${rows}</ul>
    <button type="button" class="button ghost small" data-act="add-link" ${links.length >= 8 ? "disabled" : ""}>
      ${icons.add(14)}<span>${escapeHTML(text.t("landing.addLink"))}</span></button>`;
}

function imageFields(m: LandingModule, text: Text): string {
  return `<div class="lpe-image">
      ${
        m.image
          ? `<img src="${escapeAttr(m.image)}" alt="" />`
          : `<div class="lpe-image-none">${icons.image(28)}</div>`
      }
      <div class="lpe-image-actions">
        <button type="button" class="button ghost small" data-act="pick-image">${icons.upload(14)}<span>${escapeHTML(
          text.t(m.image ? "landing.replaceImage" : "landing.uploadImage"),
        )}</span></button>
        ${
          m.image
            ? `<button type="button" class="button ghost small danger" data-act="drop-image">${escapeHTML(text.t("action.remove"))}</button>`
            : ""
        }
      </div>
    </div>
    ${input("alt", text.t("landing.alt"), m.alt ?? "", { hint: text.t("landing.altHint"), max: 200, required: !!m.image })}
    ${input("caption", text.t("landing.caption"), m.caption ?? "", { max: 200 })}`;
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

/** The nine kinds, in two groups: what the operator writes, and what the portal fills in. */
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
