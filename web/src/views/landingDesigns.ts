/**
 * The designs of the front page that draw more than a list of rows: a door, a podium, a conversation, a deck, bubbles,
 * a wall of notes, a path, an orbit, a chapter per project, a year, a ring and a month.
 *
 * Pure functions of what the server sent, like the page they belong to. Anything that comes from the data — a size, a
 * share, a place on a line — is an SVG attribute, a class with its rule in the stylesheet or a rule in the adopted
 * sheet: the page's policy refuses inline styles.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { setRule } from "../services/dynamicStyles";
import { icons } from "./icons";
import type { LandingBoard, LandingCounts, LandingModule, LandingMonth, LandingReport, LandingRoadmap, LandingStanding } from "./landing";
import { STATES, bubble, openOf, seeAll, sheetAttrs, stateIcon, stateRound, stateStrip, totalOf, type LandingTally, type StateKey } from "./landingParts";
import { talkMark } from "./rowLead";
import { markOf, type Text } from "./templates";

const STATE: Record<string, StateKey> = {
  new: "new",
  confirmed: "planned",
  planned: "planned",
  in_progress: "in_progress",
  done: "done",
  closed: "done",
};
const stateOf = (r: LandingReport): StateKey => STATE[r.status ?? "new"] ?? "new";
const href = (r: { public_id: string }) => `/i/${escapeAttr(r.public_id)}`;
const day = (r: LandingReport) => r.closed_at ?? r.changed_at;
const votes = (n: number, text: Text) => `${text.number(n)} ${text.t("roadmap.votes")}`;

/** A state as a dot and its name: the colour never says it alone. */
export function stateMark(status: string | undefined, text: Text, after = ""): string {
  const s = status || "new";
  return `<span class="lp-st k-${STATE[s] ?? "new"}">${escapeHTML(text.t(`status.${s}`))}${after ? ` · ${escapeHTML(after)}` : ""}</span>`;
}

/** Votes for a report from the page itself, where its project takes them; a report that takes none has no button. */
function voteButton(r: LandingReport, text: Text, primary = true): string {
  if (!r.votable) return "";
  return `<button type="button" class="button lp-vote${primary ? " primary" : ""}${r.voted ? " voted" : ""}" data-lp-vote="${escapeAttr(r.public_id)}"
    aria-pressed="${r.voted === true}">${icons.chevron(16)}<span class="label">${escapeHTML(text.t(r.voted ? "item.voted" : "item.vote"))}</span></button>`;
}
const voteCount = (r: LandingReport, text: Text) => `<span class="lp-num" data-lp-count="${escapeAttr(r.public_id)}">${escapeHTML(text.number(r.votes))}</span>`;

/** What a design knows of the whole list its rows are the first of. */
export interface Whole {
  tally?: LandingTally;
  /** The state the visitor left the design with, or empty for all of them. */
  state: string;
  /** What the list is called, which is what its panel is called too. */
  name: string;
}
const NONE: LandingTally = { new: 0, planned: 0, in_progress: 0, done: 0 };
/** How many the design is showing the first of: all, or the ones in the state chosen. */
const reach = (w: Whole, shown: number): number => (!w.tally ? shown : w.state ? w.tally[w.state as StateKey] : totalOf(w.tally));
const strip = (m: LandingModule, w: Whole, text: Text): string =>
  w.tally ? stateStrip(m.id, w.tally, w.state, m.open_only ? STATES.slice(0, 3) : STATES, text) : "";
const whole = (m: LandingModule, w: Whole) => ({ id: m.id, title: w.name, mark: "list" as const, state: w.state });
/** The line that opens the list, unless the operator left it out. */
const wayToAll = (m: LandingModule, w: Whole, shown: number, text: Text): string =>
  m.hide_more ? "" : seeAll(whole(m, w), shown, reach(w, shown), text, true);

/** Where the page sends somebody to write a report, already drawn as the attributes of a link. */
export type ReportLink = { attrs: string; label: string } | null;

/** One of the two reasons to come: what it is, the way in, and what others have already said behind it. */
export function door(m: LandingModule, rows: LandingReport[], to: ReportLink, w: Whole, text: Text): string {
  const bug = m.type === "bug";
  const total = totalOf(w.tally ?? NONE);
  const name = text.t(bug ? "overview.bugs" : "overview.ideas");
  const ask = { id: m.id, title: name, mark: bug ? ("bug" as const) : ("idea" as const) };
  const icon = bug ? icons.bug(34) : icons.idea(34);
  return `<div class="lp-door ${bug ? "door-bug" : "door-idea"}">
    ${
      total
        ? `<button type="button" class="lp-door-mark" aria-label="${escapeAttr(`${name}: ${text.number(total)}`)}"${sheetAttrs(ask)}>${icon}${bubble(total, "", text, "large")}</button>`
        : `<span class="lp-door-mark" aria-hidden="true">${icon}</span>`
    }
    ${m.hide_name ? "" : `<h2>${escapeHTML((m.name ?? "").trim() || text.t(bug ? "landing.doorBug" : "landing.doorIdea"))}</h2>`}
    <p>${escapeHTML((m.about ?? "").trim() || text.t(bug ? "landing.doorBugLine" : "landing.doorIdeaLine"))}</p>
    ${to ? `<a class="button primary" ${to.attrs}>${escapeHTML(to.label)}</a>` : ""}
    ${
      rows.length
        ? `<ul>${rows.map((r) => `<li><a href="${href(r)}"><span class="lp-door-title">${escapeHTML(r.title)}</span>${stateMark(r.status, text)}</a></li>`).join("")}</ul>`
        : ""
    }
  </div>${m.hide_more ? "" : seeAll(ask, rows.length, total, text, true)}`;
}

/** The three most voted on their steps, and the rest ranked under them. */
export function podium(m: LandingModule, rows: LandingReport[], w: Whole, text: Text): string {
  const most = Math.max(1, rows[0]?.votes ?? 1);
  const project = (r: LandingReport) => (m.hide_project ? "" : `<span class="lp-sub">${escapeHTML(r.board)}</span>`);
  const steps = rows.slice(0, 3).map(
    (r, i) => `<li class="lp-step step-${i + 1}">
      <div class="lp-step-card">
        ${voteCount(r, text)}<span class="lp-sub">${escapeHTML(text.t("roadmap.votes"))}</span>
        <a class="lp-step-title" href="${href(r)}">${escapeHTML(r.title)}</a>
        ${stateMark(r.status, text)}
        <span class="lp-foot-line">${project(r)}${talkMark(r, text)}</span>
        ${voteButton(r, text, i === 0)}
      </div>
      <div class="lp-step-base" aria-hidden="true"><span class="lp-num">${escapeHTML(text.number(i + 1))}</span></div>
    </li>`,
  );
  const rest = rows.slice(3).map(
    (r, i) => `<li><a href="${href(r)}">
      <span class="lp-rank-n">${escapeHTML(text.number(i + 4))}</span>
      <span class="lp-rank-title"><b>${escapeHTML(r.title)}</b> <span class="lp-foot-line">${project(r)}${stateMark(r.status, text)}</span></span>
      <svg class="lp-track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="${((r.votes / most) * 100).toFixed(1)}" height="8"/></svg>
      <span class="lp-rank-votes">${escapeHTML(text.number(r.votes))}</span></a></li>`,
  );
  return `${strip(m, w, text)}<div class="lp-podium"><ol class="lp-steps">${steps.join("")}</ol>${rest.length ? `<ol class="lp-rank" start="4">${rest.join("")}</ol>` : ""}</div>${wayToAll(m, w, rows.length, text)}`;
}

const ANSWERS: Record<StateKey, string> = {
  new: "landing.answerNew",
  planned: "landing.answerPlanned",
  in_progress: "landing.answerInProgress",
  done: "landing.answerDone",
};

/** Each report as what somebody said and what the project answered, which is the state it is in. */
export function chat(m: LandingModule, rows: LandingReport[], w: Whole, text: Text): string {
  const more = wayToAll(m, w, rows.length, text);
  return `${strip(m, w, text)}<ul class="lp-chat">${rows
    .map((r) => {
      const at = m.date !== "hide" && day(r) ? text.shortDate(day(r)!) : "";
      const answer = r.status === "declined" ? "landing.answerDeclined" : ANSWERS[stateOf(r)];
      const foot = [m.hide_project ? "" : r.board, r.votes ? votes(r.votes, text) : ""].filter(Boolean).join(" · ");
      return `<li>
        <a class="lp-said" href="${href(r)}"><b>${escapeHTML(r.title)}</b>${r.excerpt ? `<span class="lp-said-words">${escapeHTML(r.excerpt)}</span>` : ""}${
          foot || r.comment_count ? `<span class="lp-sub">${escapeHTML(foot)} ${talkMark(r, text)}</span>` : ""
        }</a>
        <p class="lp-answer k-${stateOf(r)}"><b>${escapeHTML(text.t(answer))}</b>${stateMark(r.status, text, at)}</p>
      </li>`;
    })
    .join("")}</ul>${more ? `<div class="lp-typing"><span aria-hidden="true"><i></i><i></i><i></i></span>${more}</div>` : ""}`;
}

/** Where each card of a deck lies when one of them is in front: 0 in front, up to two on each side, the rest away. */
export function deckPlace(card: number, front: number, count: number): string {
  let d = (card - front + count) % count;
  if (d > count / 2) d -= count;
  return Math.abs(d) > 2 ? "x" : String(d);
}

/** One idea at a time, passed like cards. */
export function deck(m: LandingModule, rows: LandingReport[], w: Whole, text: Text): string {
  return `${strip(m, w, text)}<div class="lp-deck" data-deck="0">
    <ul class="lp-deck-cards">${rows
      .map(
        (r, i) => `<li class="lp-card-one" data-place="${deckPlace(i, 0, rows.length)}"${i ? " inert" : ""}>
          <span class="lp-card-top">${stateMark(r.status, text)}<span class="lp-sub">${m.hide_project ? "" : escapeHTML(r.board)} ${talkMark(r, text)}</span></span>
          <a class="lp-card-say" href="${href(r)}">${escapeHTML(r.title)}</a>
          ${r.excerpt ? `<p>${escapeHTML(r.excerpt)}</p>` : ""}
          <span class="lp-card-foot"><span>${voteCount(r, text)} <span class="lp-sub">${escapeHTML(text.t("roadmap.votes"))}</span></span>${voteButton(r, text)}</span>
        </li>`,
      )
      .join("")}</ul>
    ${
      rows.length > 1
        ? `<div class="lp-turn">
            <button type="button" class="lp-turn-go back" data-deck-go="-1" aria-label="${escapeAttr(text.t("landing.previous"))}">${icons.chevron(20)}</button>
            <span class="lp-place" aria-live="polite">${rows
              .map((_, i) => `<span${i ? " hidden" : ""}>${text.markup("landing.place", { n: `<b>${escapeHTML(text.number(i + 1))}</b>`, total: escapeHTML(text.number(rows.length)) })}</span>`)
              .join("")}</span>
            <button type="button" class="lp-turn-go" data-deck-go="1" aria-label="${escapeAttr(text.t("landing.next"))}">${icons.chevron(20)}</button>
          </div>`
        : ""
    }
  </div>${wayToAll(m, w, rows.length, text)}`;
}

/** What each colour is, for the designs whose shapes are tinted by it. */
const stateKeys = (text: Text): string => `<p class="lp-keys">${STATES.map((s) => stateMark(s, text)).join("")}</p>`;

/** The room each place of the cloud has, from the middle outwards: no bubble grows into its neighbour. */
const BUBBLE_ROOM = [268, 226, 208, 186, 172, 150, 150];

/** Each idea as large as the votes it has. The area is what grows with them, so twice the votes is twice the bubble. */
export function bubbles(m: LandingModule, rows: LandingReport[], w: Whole, text: Text): string {
  const shown = rows.slice(0, BUBBLE_ROOM.length);
  const most = Math.max(1, ...shown.map((r) => r.votes));
  const left = reach(w, shown.length) - shown.length;
  return `${strip(m, w, text) || stateKeys(text)}<ul class="lp-bubbles">${shown
    .map((r, i) => {
      const size = Math.round(Math.min(BUBBLE_ROOM[i]!, Math.max(124, BUBBLE_ROOM[0]! * Math.sqrt(r.votes / most))) / 4) * 4;
      setRule(`bubble-${size}`, `.lp-bubble.bz-${size} { --z: ${size}px; --zz: ${size}; }`);
      return `<li class="lp-bubble bz-${size} k-${stateOf(r)}"><a href="${href(r)}">
        <span class="lp-num">${escapeHTML(text.number(r.votes))}</span><b>${escapeHTML(r.title)}</b>${m.hide_project ? "" : `<span class="lp-sub">${escapeHTML(r.board)}</span>`}
        <span class="visually-hidden">${escapeHTML(text.t(`status.${r.status || "new"}`))}</span></a></li>`;
    })
    .join("")}${
    left > 0 && !m.hide_more
      ? `<li class="lp-bubble-more"><button type="button"${sheetAttrs(whole(m, w))}><b>+${escapeHTML(text.number(left))}</b><span>${escapeHTML(text.t("landing.more"))}</span></button></li>`
      : ""
  }</ul>`;
}

/** A wall with notes pinned to it, and a gap for the next one. */
export function notes(m: LandingModule, all: LandingReport[], to: ReportLink, w: Whole, text: Text): string {
  // The pile of the rest takes a place too: it takes the last note's when it would hang alone under a full row.
  const piled = all.length > 0 && !m.hide_more && reach(w, all.length) > all.length;
  const rows = piled && all.length > 4 && (all.length + (to ? 2 : 1)) % 4 === 1 ? all.slice(0, -1) : all;
  const pinned = rows.map(
    (r) => `<li class="lp-note k-${stateOf(r)}"><a href="${href(r)}">${stateMark(r.status, text)}<b>${escapeHTML(r.title)}</b>
      <span class="lp-note-foot">${m.hide_project ? "" : `<span class="lp-sub">${escapeHTML(r.board)}</span>`}<span class="lp-sub">${
        r.kind === "idea" ? escapeHTML(votes(r.votes, text)) : ""
      } ${talkMark(r, text)}</span></span></a></li>`,
  );
  if (to) {
    pinned.splice(
      Math.min(5, pinned.length),
      0,
      `<li class="lp-note lp-note-new"><a ${to.attrs}><span class="lp-note-add" aria-hidden="true">${icons.add(20)}</span><b>${escapeHTML(
        text.t("landing.yourNote"),
      )}</b><span class="lp-sub">${escapeHTML(text.t("landing.noAccount"))}</span></a></li>`,
    );
  }
  if (piled) {
    const left = reach(w, all.length) - rows.length;
    pinned.push(
      `<li class="lp-pile"><button type="button"${sheetAttrs(whole(m, w))}><span class="lp-num">+${escapeHTML(text.number(left))}</span><b>${escapeHTML(text.t("landing.more"))}</b></button></li>`,
    );
  }
  return `${rows.length ? strip(m, w, text) : ""}<ul class="lp-notes">${pinned.join("")}</ul>`;
}

/** The road every report takes, from open to done, with what is at each stop now. */
export function path(id: string, columns: LandingRoadmap, tally: LandingTally | undefined, text: Text): string {
  const stops: Array<[keyof LandingRoadmap, StateKey, string]> = [
    ["open", "new", text.t("status.new")],
    ["planned", "planned", text.t("roadmap.planned")],
    ["in_progress", "in_progress", text.t("roadmap.in_progress")],
    ["done", "done", text.t("roadmap.done")],
  ];
  const line = `lp-road-${escapeAttr(id)}`;
  return `<div class="lp-path">
    <svg class="lp-road" viewBox="0 0 1000 300" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <defs><linearGradient id="${line}"><stop offset=".1" class="k-new"/><stop offset=".38" class="k-planned"/><stop offset=".63" class="k-in_progress"/><stop offset=".9" class="k-done"/></linearGradient></defs>
      <path d="M-40 140C20 72 70 72 122 72S290 164 372 164S540 90 628 90S790 176 878 176S980 120 1040 60" stroke="url(#${line})" stroke-width="5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-dasharray="1 12"/>
    </svg>
    <ol>${stops
      .map(
        ([key, state, name]) => {
          const rows = columns[key] ?? [];
          const n = tally?.[state] ?? rows.length;
          const ask = { id, state };
          return `<li class="lp-stop k-${state}${n > rows.length ? " has-more" : ""}">
          ${
            n
              ? `<button type="button" class="lp-stop-mark" aria-label="${escapeAttr(`${name}: ${text.number(n)}`)}"${sheetAttrs(ask)}>${stateIcon(state, 24)}${bubble(n, "", text)}</button>`
              : `<span class="lp-stop-mark" aria-hidden="true">${stateIcon(state, 24)}</span>`
          }<h3>${escapeHTML(name)}</h3>
          ${
            rows
              .map(
                (r) => `<a class="lp-stop-card" href="${href(r)}"><b>${escapeHTML(r.title)}</b><span class="lp-sub">${escapeHTML(
                  [r.board, r.votes ? votes(r.votes, text) : ""].filter(Boolean).join(" · "),
                )} ${talkMark(r, text)}</span></a>`,
              )
              .join("") || `<p class="lp-stop-none">${escapeHTML(text.t("landing.stopEmpty"))}</p>`
          }
          ${seeAll(ask, rows.length, n, text)}
        </li>`;
        },
      )
      .join("")}</ol>
  </div>`;
}

/**
 * A colour for each project: from its address, so it keeps the one it has when another is added, and moved on to the
 * next free one when two would wear the same on one page.
 */
export function hues(rows: LandingBoard[]): number[] {
  const taken = new Set<number>();
  return rows.map((b) => {
    let h = 0;
    for (const c of `${b.org}/${b.slug}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    let hue = h % 8;
    for (let i = 0; i < 8 && taken.has(hue); i++) hue = (hue + 1) % 8;
    taken.add(hue);
    return hue;
  });
}
const boardHref = (b: LandingBoard) => `/${escapeAttr(b.org)}/${escapeAttr(b.slug)}`;
const said = (b: LandingBoard) => (b.accepts_bugs ? (b.total_bugs ?? 0) : 0) + (b.accepts_ideas ? (b.total_ideas ?? 0) : 0);
/** What a project has open and what it has done, or that nobody has told it anything yet. */
function boardLine(b: LandingBoard, text: Text): string {
  const s = b.standing;
  if (!s || !said(b)) return said(b) ? reportsSaid(b, text) : text.t("landing.noneYet");
  return [
    `${text.t("landing.countOpen")}: ${text.number(openOf(s))}`,
    ...(s.done ? [`${text.t("landing.countDone")}: ${text.number(s.done)}`] : []),
  ]
    // Where it does not fit it breaks between the two, and not between a name and its number.
    .map((part) => part.replaceAll(" ", "\u00a0"))
    .join(" · ");
}
/** A project's mark with what it has open on its corner. */
const boardMark = (b: LandingBoard, text: Text, small = true) =>
  `<span class="lp-marked">${markOf(b.name, b.icon, "lp-mark")}${bubble(b.standing ? openOf(b.standing) : 0, text.t("landing.countOpen"), text, small ? "small" : "")}</span>`;
const reportsSaid = (b: LandingBoard, text: Text) => text.t("landing.reportsCount", { n: text.number(said(b)) });

/** The projects around the middle of the page, each on its ring. */
export function orbit(rows: LandingBoard[], text: Text): string {
  const hue = hues(rows);
  return `<svg class="lp-rings" viewBox="0 0 1240 720" preserveAspectRatio="none" aria-hidden="true">${(
    [[330, 190], [450, 262], [585, 335], [740, 420]] as const
  )
    .map(([rx, ry], i) => `<ellipse class="ring-${i + 1}" cx="620" cy="360" rx="${rx}" ry="${ry}" vector-effect="non-scaling-stroke"/>`)
    .join("")}</svg>
    <ul class="lp-planets">${rows
      .slice(0, 8)
      .map(
        (b, i) => `<li><a class="hue-${hue[i]}" href="${boardHref(b)}">${boardMark(b, text)}<span><b>${escapeHTML(b.name)}</b><span class="lp-sub">${escapeHTML(
          boardLine(b, text),
        )}</span></span></a></li>`,
      )
      .join("")}</ul>`;
}

/** A project as a cover: its mark in its colour, its name and how much it has been told. */
export function covers(rows: LandingBoard[], bar: (s: LandingStanding) => string, text: Text): string {
  const hue = hues(rows);
  return `<ul class="lp-covers">${rows
    .map(
      (b, i) => `<li><a class="hue-${hue[i]}" href="${boardHref(b)}">${boardMark(b, text)}<b>${escapeHTML(b.name)}</b><span class="lp-sub">${escapeHTML(
        boardLine(b, text),
      )}</span>${b.standing && openOf(b.standing) + b.standing.done ? bar(b.standing) : ""}</a></li>`,
    )
    .join("")}</ul>`;
}

/** A chapter for each project: its colour, how far along it is, and what is most asked of it. */
export function chapters(id: string, rows: LandingBoard[], bar: (s: LandingStanding) => string, text: Text): string {
  const hue = hues(rows);
  return `<div class="lp-chapters">${rows
    .map((b, i) => {
      const board = `${b.org}/${b.slug}`;
      const top = b.top ?? [];
      const state = (k: StateKey) => {
        const n = b.standing?.[k] ?? 0;
        const name = text.t(`status.${k}`);
        return `<li class="k-${k}"><button type="button" aria-label="${escapeAttr(`${name}: ${text.number(n)}`)}"${n ? "" : " disabled"}${sheetAttrs({ id, board, title: b.name, mark: "projects", state: k })}>${stateRound(
          k, n, text, true,
        )}<span>${escapeHTML(name)}</span></button></li>`;
      };
      return `<section class="lp-chapter hue-${hue[i]}">
        <div>
          ${boardMark(b, text, false)}
          <h2>${escapeHTML(b.name)}</h2>
          <p class="lp-chapter-line">${escapeHTML(reportsSaid(b, text))}</p>
          ${b.standing ? `${bar(b.standing)}<ul class="lp-chapter-states">${STATES.map(state).join("")}</ul>` : ""}
          <p class="lp-chapter-acts"><a class="button primary" href="${boardHref(b)}/new">${escapeHTML(text.t("board.report"))}</a><a class="button" href="${boardHref(b)}">${escapeHTML(
            text.t("landing.seeBoard"),
          )}</a></p>
        </div>
        <div class="lp-chapter-top"><ul>${top
          .map(
            (r) => `<li><a href="${href(r)}"><span class="lp-votes">${escapeHTML(text.number(r.votes))}</span><b>${escapeHTML(r.title)}</b>${stateMark(r.status, text)}</a></li>`,
          )
          .join("")}</ul>${top.length ? seeAll({ id, board, title: b.name, mark: "projects" }, top.length, said(b), text) : ""}</div>
      </section>`;
    })
    .join("")}</div>`;
}

/** The curve through a year of numbers, level at each month so it never dips below what happened. */
function curve(values: number[], top: number): string {
  const x = (i: number) => 50 + i * 100;
  const y = (v: number) => 316 - (v / top) * 286;
  return values
    .map((v, i) => (i ? `C${x(i) - 50} ${y(values[i - 1]!).toFixed(1)} ${x(i) - 50} ${y(v).toFixed(1)} ${x(i)} ${y(v).toFixed(1)}` : `M0 ${y(v).toFixed(1)}H${x(0)}`))
    .join("")
    .concat("H1200");
}

/** A year: what came in and what was resolved, month by month. Each month answers to the pointer and to the keyboard. */
export function pulse(id: string, counts: LandingCounts, row: (r: LandingReport) => string, text: Text): string {
  const months = counts.months ?? [];
  const received = months.map((x) => x.received);
  const resolved = months.map((x) => x.resolved);
  const top = Math.max(1, ...received, ...resolved);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const name = (key: string) => escapeHTML(text.t(key));
  const area = `lp-pulse-${escapeAttr(id)}`;
  const figure = (n: number, label: string) => `<div><span class="lp-num">${escapeHTML(text.number(n))}</span><span class="lp-sub">${name(label)}</span></div>`;
  return `<div class="lp-pulse">
    <p class="lp-pulse-keys"><span class="is-in">${name("landing.countReceived")}</span><span class="is-out">${name("landing.countDone")}</span></p>
    <div class="lp-pulse-plot">
      <svg viewBox="0 0 1200 330" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="${area}" x2="0" y2="1"><stop class="from"/><stop offset="1" class="to"/></linearGradient></defs>
        <path d="${curve(received, top)}V330H0Z" fill="url(#${area})"/>
        <path class="is-in" d="${curve(received, top)}" fill="none" vector-effect="non-scaling-stroke"/>
        <path class="is-out" d="${curve(resolved, top)}" fill="none" vector-effect="non-scaling-stroke"/>
      </svg>
      <ul role="group" aria-label="${escapeAttr(text.t("landing.yearReceived"))}">${months
        .map(
          (x, i) => `<li tabindex="0" role="button" data-pulse="${escapeAttr(id)}" data-pulse-at="${i}" aria-pressed="${i === months.length - 1}"><span class="lp-pulse-tip"><b>${escapeHTML(text.month(x.at))}</b><span class="is-in">${name("landing.countReceived")}: <b>${escapeHTML(
            text.number(x.received),
          )}</b></span><span class="is-out">${name("landing.countDone")}: <b>${escapeHTML(text.number(x.resolved))}</b></span></span><span class="lp-pulse-month" aria-hidden="true">${escapeHTML(
            text.monthName(x.at),
          )}</span></li>`,
        )
        .join("")}</ul>
    </div>
    ${months.length ? monthPanel(id, months.at(-1)!, counts.month ?? { received: [], resolved: [] }, row, text) : ""}
    <div class="lp-pulse-figures">${figure(sum(received), "landing.yearReceived")}${figure(sum(resolved), "landing.yearResolved")}${figure(counts.open, "landing.countOpen")}</div>
    ${
      counts.standing && openOf(counts.standing)
        ? `<div class="lp-strip">${STATES.slice(0, 3)
            .map((k) => {
              const n = counts.standing![k];
              return `<button type="button" class="lp-pickst k-${k}"${n ? "" : " disabled"} aria-label="${escapeAttr(`${text.t(`status.${k}`)}: ${text.number(n)}`)}"${sheetAttrs({ id, state: k })}>${stateRound(k, n, text)}<span>${name(`status.${k}`)}</span></button>`;
            })
            .join("")}</div>`
        : ""
    }
  </div>`;
}

/** The first and the last moment of a month of the year, which is cut in UTC as its numbers are. */
export function monthSpan(at: number): { from: number; to: number } {
  const d = new Date(at * 1000);
  const start = (by: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1) / 1000;
  return { from: start(0), to: start(1) };
}

/** What is in the month chosen: the first of what came in and of what was resolved, and the way to the rest. */
export function monthPanel(
  id: string,
  at: { at: number; received: number; resolved: number },
  rows: { received: LandingReport[]; resolved: LandingReport[] },
  row: (r: LandingReport) => string,
  text: Text,
): string {
  const month = text.month(at.at);
  const column = (what: "received" | "resolved", key: string) => {
    const n = at[what];
    const name = text.t(key);
    return `<div><h4>${escapeHTML(name)}${bubble(n, "", text, `small flat ${what === "resolved" ? "k-done" : "is-in"}`)}</h4>${
      n ? `<ul class="lp-rows">${rows[what].map(row).join("")}</ul>` : `<p class="hint">${escapeHTML(text.t("landing.stopEmpty"))}</p>`
    }${seeAll({ id, title: `${name} · ${month}`, mark: what, what, ...monthSpan(at.at) }, rows[what].length, n, text)}</div>`;
  };
  return `<section class="lp-month" data-pulse-month="${escapeAttr(id)}" aria-live="polite"><h3>${escapeHTML(month)}</h3><div>${column("received", "landing.countReceived")}${column(
    "resolved",
    "landing.countDone",
  )}</div></section>`;
}

/** How many projects a state names before it says how many more there are. */
const SHARES = 5;
const RING: StateKey[] = ["done", "in_progress", "planned", "new"];

/** All of it in one ring: a stretch for each state, and what is in the one chosen. */
export function ring(id: string, counts: LandingCounts, row: (r: LandingReport) => string, text: Text): string {
  const s = counts.standing!;
  const total = RING.reduce((n, k) => n + s[k], 0) || 1;
  const on = RING.find((k) => s[k] > 0) ?? "done";
  const around = 2 * Math.PI * 180;
  let at = 0;
  const arcs = RING.map((k) => {
    const length = (s[k] / total) * around;
    const arc = s[k]
      ? `<circle class="k-${k}${k === on ? " on" : ""}" data-ring="${k}" cx="220" cy="220" r="180" stroke-dasharray="${Math.max(2, length - 5).toFixed(1)} ${around.toFixed(1)}" stroke-dashoffset="${(-at).toFixed(1)}"/>`
      : "";
    at += length;
    return arc;
  }).join("");
  const pick = (k: StateKey) => `<button type="button" class="lp-pick k-${k}" data-ring="${k}" aria-pressed="${k === on}"${s[k] ? "" : " disabled"}>${stateRound(k, s[k], text)}${stateMark(k, text)}<span class="visually-hidden">${escapeHTML(text.number(s[k]))}</span></button>`;
  // Which projects a state comes from, the ones with the most first.
  const shares = (k: StateKey) => {
    const per = (counts.by_project ?? []).filter((p) => p.standing[k] > 0).sort((a, b) => b.standing[k] - a.standing[k]);
    if (per.length < 2) return "";
    return `<p class="lp-shares">${per
      .slice(0, SHARES)
      .map((p) => `<span>${escapeHTML(p.name)} <b>${escapeHTML(text.number(p.standing[k]))}</b></span>`)
      .join("")}${per.length > SHARES ? `<span>+${escapeHTML(text.number(per.length - SHARES))}</span>` : ""}</p>`;
  };
  return `<div class="lp-ring">
    <div class="lp-ring-top">
      <div class="lp-ring-side">${pick("new")}${pick("planned")}</div>
      <div class="lp-ring-round"><svg viewBox="0 0 440 440" aria-hidden="true">${arcs}</svg>
        ${RING.map((k) => `<p data-ring-of="${k}"${k === on ? "" : " hidden"}><span class="lp-num">${escapeHTML(text.number(s[k]))}</span><span class="lp-sub">${escapeHTML(
          text.t("landing.ofTotal", { total: text.number(total) }),
        )}</span></p>`).join("")}
      </div>
      <div class="lp-ring-side">${pick("in_progress")}${pick("done")}</div>
    </div>
    ${RING.map((k) => {
      const rows = counts.lists?.[k] ?? [];
      return `<div class="lp-ring-list" data-ring-of="${k}"${k === on ? "" : " hidden"}><h3>${stateMark(k, text)}</h3>${
        rows.length ? `${shares(k)}<ul class="lp-rows">${rows.map(row).join("")}</ul>${seeAll({ id, state: k }, rows.length, s[k], text)}` : `<p class="hint">${escapeHTML(text.t("landing.stopEmpty"))}</p>`
      }</div>`;
    }).join("")}
  </div>`;
}

/** How many things a day shows before it says how many more there are. */
const DAY_ROOM = 3;

/** What a visitor has taken out of a month: what came in, or what was done. */
export type MonthOff = { new?: boolean; done?: boolean };

/**
 * A month, each day with what came in and what was done on it, by the visitor's own clock. On a phone it is the days
 * something happened, one under another.
 */
export function calendar(m: Pick<LandingModule, "id" | "events">, data: LandingMonth, text: Text, now = new Date(), off: MonthOff = {}): string {
  const [year, month] = data.month.split("-").map(Number) as [number, number];
  const days = new Date(year, month, 0).getDate();
  const first = text.weekStart();
  const lead = (new Date(year, month - 1, 1).getDay() - (first % 7) + 7) % 7;
  const by = new Map<number, LandingMonth["events"]>();
  const count = { new: 0, done: 0 };
  for (const e of data.events) {
    const at = new Date(e.at * 1000);
    if (at.getFullYear() !== year || at.getMonth() !== month - 1) continue;
    const what = e.done ? "done" : "new";
    count[what]++;
    if (off[what]) continue;
    by.set(at.getDate(), [...(by.get(at.getDate()) ?? []), e]);
  }
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const current = data.month === key(now);
  const move = (by: number) => key(new Date(year, month - 1 + by, 1));
  const turn = (by: number, label: string, on: boolean) =>
    `<button type="button" class="lp-turn-go${by < 0 ? " back" : ""}" data-month="${move(by)}" data-month-of="${escapeAttr(m.id)}" aria-label="${escapeAttr(text.t(label))}"${on ? "" : " disabled"}>${icons.chevron(20)}</button>`;
  // 7 January 2024 was a Sunday: the week's names, starting on the day this language starts it.
  const week = Array.from({ length: 7 }, (_, i) => `<span>${escapeHTML(text.weekday(Date.UTC(2024, 0, 7 + ((first + i) % 7), 12) / 1000))}</span>`).join("");
  const blank = (n: number) => '<li class="off" aria-hidden="true"></li>'.repeat(n);
  const cells = Array.from({ length: days }, (_, i) => {
    const n = i + 1;
    const events = by.get(n) ?? [];
    const when = current && n === now.getDate() ? "now" : current && n > now.getDate() ? "later" : "";
    const number = `<span class="lp-day">${escapeHTML(text.number(n))}</span>`;
    // One received and done the same day is two things on the sheet and one report in the list.
    const reports = new Set(events.map((e) => e.public_id)).size;
    const start = (at: number) => new Date(year, month - 1, at).getTime() / 1000;
    const what = off.new ? ("resolved" as const) : off.done ? ("received" as const) : undefined;
    const open = sheetAttrs({ id: m.id, title: text.date(start(n) + 43200), mark: "day", from: start(n), to: start(n + 1), what });
    return `<li class="${[events.length ? "" : "off", when].filter(Boolean).join(" ")}">${events.length > 1 ? `<button type="button" class="lp-day-open"${open}>${number}${bubble(reports, text.t("overview.reports"), text, "small flat")}</button>` : number}${events
      .slice(0, DAY_ROOM)
      .map((e) => `<a class="lp-event k-${e.done ? "done" : "new"}" href="${href(e)}" title="${escapeAttr(e.board ? `${e.title} · ${e.board}` : e.title)}">${escapeHTML(e.title)}</a>`)
      .join("")}${events.length > DAY_ROOM ? `<button type="button" class="lp-day-more"${open}>+${escapeHTML(text.number(events.length - DAY_ROOM))} ${escapeHTML(text.t("landing.more"))}</button>` : ""}</li>`;
  }).join("");
  const pick = (state: "new" | "done", key: string) => {
    const name = text.t(key);
    return `<button type="button" class="lp-pickst k-${state}" data-month-show="${state}" data-month-show-of="${escapeAttr(m.id)}" aria-pressed="${!off[state]}" aria-label="${escapeAttr(`${name}: ${text.number(count[state])}`)}">${stateRound(state, count[state], text)}<span>${escapeHTML(name)}</span></button>`;
  };
  const mark = (state: string, name: string) => `<span class="lp-st k-${state}">${escapeHTML(text.t(name))}</span>`;
  return `<div class="lp-calendar" data-calendar="${escapeAttr(m.id)}">
    <div class="lp-turn">${turn(-1, "landing.previousMonth", !!data.first && data.month > data.first)}
      <h3 aria-live="polite">${escapeHTML(text.month(Date.UTC(year, month - 1, 15) / 1000))}</h3>
      ${turn(1, "landing.nextMonth", data.month < key(now))}</div>
    ${
      m.events
        ? `<p class="lp-keys">${m.events === "done" ? mark("done", "landing.countDone") : mark("new", "landing.countReceived")}</p>`
        : `<div class="lp-strip" role="group" aria-label="${escapeAttr(text.t("board.filters"))}">${pick("new", "landing.countReceived")}${pick("done", "landing.countDone")}</div>`
    }
    <div class="lp-sheet"><div class="lp-week" aria-hidden="true">${week}</div>
      <ol class="lp-days">${blank(lead)}${cells}${blank((7 - ((lead + days) % 7)) % 7)}</ol>
      ${by.size ? "" : `<p class="lp-quiet">${escapeHTML(text.t("landing.quietMonth"))}</p>`}</div>
  </div>`;
}

/** Where a report starts: what it is about, which of the two kinds it is, and the project it is for when there are several. */
export function composer(id: string, boards: LandingBoard[], text: Text): string {
  const kind = (value: "bug" | "idea", icon: string, on: boolean) =>
    `<label class="lp-kind"><input type="radio" name="kind-${escapeAttr(id)}" value="${value}"${on ? " checked" : ""} /><span>${icon}${escapeHTML(text.t(`kind.${value}`))}</span></label>`;
  const org = new Set(boards.map((b) => b.org)).size > 1;
  return `<form class="lp-composer" data-composer>
    <input type="text" name="title" maxlength="200" autocomplete="off" placeholder="${escapeAttr(text.t("landing.composerPlaceholder"))}" aria-label="${escapeAttr(text.t("form.title"))}" />
    <div class="lp-composer-foot">
      <span class="lp-kinds" role="radiogroup" aria-label="${escapeAttr(text.t("overview.colType"))}">${kind("bug", icons.bug(15), false)}${kind("idea", icons.idea(15), true)}</span>
      ${
        boards.length > 1
          ? `<select name="board" aria-label="${escapeAttr(text.t("landing.scope"))}">${boards
              .map((b) => `<option value="${escapeAttr(`${b.org}/${b.slug}`)}">${escapeHTML(org ? `${b.org_name} / ${b.name}` : b.name)}</option>`)
              .join("")}</select>`
          : `<input type="hidden" name="board" value="${escapeAttr(boards[0] ? `${boards[0].org}/${boards[0].slug}` : "")}" />`
      }
      <button type="submit" class="button primary"${boards.length ? "" : " disabled"}>${escapeHTML(text.t("wizard.continue"))}</button>
    </div>
  </form>`;
}
