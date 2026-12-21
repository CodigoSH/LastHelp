/**
 * What each theme and each design looks like, as a drawing of its shape. No words in any of them: the editor is used
 * in every language the product speaks, and a drawing says the same in all of them.
 *
 * Every shape wears a class and takes its colour from the stylesheet, so a drawing follows the accent and the dark
 * theme like the page it stands for.
 */
import type { LandingKind, LandingSettings } from "./landing";

/** a: the accent · s: a card · l: a title · m: a line of text · n p w d: the four states · f: a faint fill. */
type Ink = "a" | "s" | "l" | "m" | "n" | "p" | "w" | "d" | "f";

const r = (x: number, y: number, w: number, h: number, ink: Ink, round = Math.min(w, h) / 2) =>
  `<rect class="i-${ink}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}"/>`;
const c = (x: number, y: number, radius: number, ink: Ink) => `<circle class="i-${ink}" cx="${x}" cy="${y}" r="${radius}"/>`;
const line = (d: string, ink: Ink, width = 2, more = "") => `<path class="o-${ink}" d="${d}" stroke-width="${width}"${more}/>`;
/** A card: a sheet with a mark, a title and a line, as far as it has room for them. */
const card = (x: number, y: number, w: number, h: number, ink: Ink = "m") =>
  r(x, y, w, h, "s", 3) + r(x + 4, y + 4, Math.min(w - 8, 14), 3, ink) + (h > 16 ? r(x + 4, y + 10, w - 12, 2.5, "m") : "");
/** A title with the line under it, in the middle. */
const title = (x: number, y: number, w: number) => r(x - w / 2, y, w, 6, "l") + r(x - w * 0.35, y + 10, w * 0.7, 3, "m");
const find = (x: number, y: number, w: number) => r(x - w / 2, y, w, 8, "s", 4) + c(x - w / 2 + 6, y + 4, 1.8, "m");
const rows = (x: number, y: number, w: number, n: number, step = 7) =>
  Array.from({ length: n }, (_, i) => r(x, y + i * step, w * (i % 2 ? 0.75 : 0.95), 2.5, "m")).join("");
/** A stretch of a ring, from one share of it to another. */
const arc = (x: number, y: number, radius: number, from: number, to: number, ink: Ink, width: number) => {
  const at = (t: number) => `${(x + radius * Math.sin(2 * Math.PI * t)).toFixed(1)} ${(y - radius * Math.cos(2 * Math.PI * t)).toFixed(1)}`;
  return line(`M${at(from)}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`, ink, width);
};
const tilted = (deg: number, x: number, y: number, body: string) => `<g transform="rotate(${deg} ${x} ${y})">${body}</g>`;
const svg = (w: number, h: number, body: string) =>
  `<svg class="lpe-draw" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">${body}</svg>`;

type Theme = Exclude<NonNullable<LandingSettings["look"]>, "">;

const THEMES: Record<Theme, () => string> = {
  doors: () =>
    title(80, 9, 56) +
    r(18, 34, 58, 62, "s", 7) + r(84, 34, 58, 62, "s", 7) + c(47, 47, 7, "a") + c(113, 47, 7, "w") +
    r(33, 59, 28, 4, "l") + r(99, 59, 28, 4, "l") + r(35, 68, 24, 7, "a") + r(101, 68, 24, 7, "a") +
    rows(25, 82, 44, 2) + rows(91, 82, 44, 2) + c(80, 40, 6, "a"),
  orbit: () =>
    ([[36, 24], [52, 35], [70, 48]] as const).map(([a, b]) => `<ellipse class="o-a faint" cx="80" cy="52" rx="${a}" ry="${b}"/>`).join("") +
    c(80, 36, 5, "a") + title(80, 46, 38) + find(80, 63, 40) +
    ([[20, 30, "w"], [140, 74, "a"], [140, 30, "d"], [20, 74, "p"], [54, 12, "a"], [106, 92, "w"]] as Array<[number, number, Ink]>)
      .map(([x, y, ink]) => r(x - 13, y - 6, 26, 12, "s", 6) + c(x - 7, y, 3.6, ink) + r(x - 1, y - 1.5, 10, 3, "m")).join(""),
  path: () =>
    title(80, 9, 60) +
    line("M8 52C24 36 40 60 56 60S88 40 100 44S128 62 152 42", "m", 2.4, ' stroke-dasharray="0.5 5"') +
    ([[26, 47, "n"], [62, 60, "p"], [98, 45, "w"], [134, 56, "d"]] as Array<[number, number, Ink]>)
      .map(([x, y, ink]) => c(x, y, 7, ink) + c(x, y, 4, "s") + r(x - 14, y + 13, 28, 12, "s", 3) + r(x - 10, y + 17, 18, 2.5, "m")).join(""),
  podium: () =>
    title(80, 7, 56) +
    r(20, 62, 36, 28, "f", 3) + r(60, 46, 40, 44, "a", 3) + r(104, 70, 36, 20, "f", 3) +
    r(24, 44, 28, 20, "s", 4) + r(64, 26, 32, 23, "s", 4) + r(108, 52, 28, 20, "s", 4) +
    r(32, 49, 12, 4, "l") + r(72, 31, 16, 5, "l") + r(116, 57, 12, 4, "l") + r(29, 57, 18, 2.5, "m") + r(69, 40, 22, 2.5, "m") + r(113, 65, 18, 2.5, "m") +
    r(16, 90, 128, 10, "s", 3) + r(24, 94, 50, 2.5, "m") + r(98, 94, 30, 2.5, "a"),
  chat: () =>
    title(80, 7, 44) + r(38, 26, 84, 18, "s", 6) + r(45, 32, 34, 3, "m") + r(98, 32, 18, 7, "a") +
    r(14, 52, 74, 16, "s", 6) + r(21, 57, 46, 3.4, "l") + r(21, 63, 30, 2, "m") +
    `<g class="soft">${r(90, 72, 56, 11, "d", 5)}</g>` + r(97, 76, 32, 3, "d") +
    r(14, 86, 62, 13, "s", 6) + r(21, 91, 38, 3.4, "l"),
  pulse: () =>
    title(80, 9, 58) +
    `<path class="i-a soft" d="M0 70C14 66 20 48 36 54S62 66 78 48S110 34 126 44S150 52 160 38V88H0Z"/>` +
    line("M0 70C14 66 20 48 36 54S62 66 78 48S110 34 126 44S150 52 160 38", "a", 2.2) +
    line("M0 82C16 80 24 66 42 66S72 58 90 58S122 50 138 54S154 48 160 50", "w", 2.2) +
    r(36, 80, 88, 17, "s", 4) + r(46, 85, 14, 4, "l") + r(73, 85, 14, 4, "l") + r(100, 85, 14, 4, "l") + r(46, 91, 12, 2, "m") + r(73, 91, 12, 2, "m") + r(100, 91, 12, 2, "m"),
  deck: () =>
    title(80, 7, 48) +
    `<g class="dim">${tilted(-9, 30, 60, r(12, 38, 44, 40, "s", 6))}${tilted(9, 130, 60, r(104, 38, 44, 40, "s", 6))}</g>` +
    tilted(-4, 52, 58, r(28, 34, 54, 46, "s", 6)) + tilted(4, 108, 58, r(78, 34, 54, 46, "s", 6)) +
    r(49, 29, 62, 54, "s", 7) + c(57, 38, 2.6, "p") + r(63, 36.5, 16, 3, "m") + r(56, 47, 46, 5, "l") + r(56, 55, 32, 5, "l") + r(56, 71, 10, 5, "l") + r(83, 69, 21, 8, "a") +
    c(70, 94, 1.8, "m") + r(76, 92.2, 10, 3.6, "a") + c(92, 94, 1.8, "m"),
  bubbles: () =>
    title(80, 5, 46) +
    ([[80, 60, 25, "a"], [43, 45, 17, "w"], [117, 47, 16, "d"], [118, 82, 13, "p"], [44, 82, 13, "n"], [16, 64, 11, "w"], [145, 64, 11, "d"]] as Array<[number, number, number, Ink]>)
      .map(([x, y, z, ink]) => `<g class="soft">${c(x, y, z, ink)}</g>` + r(x - z * 0.3, y - z * 0.35, z * 0.6, z * 0.22, "l") + r(x - z * 0.5, y + z * 0.1, z, 2.2, "m")).join(""),
  chapters: () =>
    ([[8, "a"], [55, "w"]] as Array<[number, Ink]>)
      .map(([y, ink], i) => {
        const text = i ? 96 : 20;
        const cards = i ? 18 : 78;
        return r(10, y, 140, 41, "s", 7) + `<g class="soft">${r(10, y, 140, 41, ink, 7)}</g>` + r(text, y + 7, 11, 11, ink, 3) + r(text, y + 22, 30, 5, "l") + r(text, y + 32, 40, 3, "d") +
          [0, 1, 2].map((n) => r(cards + (i ? 0 : n * 3), y + 6 + n * 10.5, 58, 8, "s", 3) + r(cards + 5 + (i ? 0 : n * 3), y + 8.8 + n * 10.5, 30, 2.5, "m")).join("");
      }).join(""),
  notes: () =>
    title(80, 6, 44) +
    ([[14, 32, "d", -4], [50, 35, "p", 3], [86, 31, "w", -2], [122, 34, "n", 4], [14, 68, "w", 3], [86, 69, "d", -3], [122, 67, "p", 2]] as Array<[number, number, Ink, number]>)
      .map(([x, y, ink, deg]) => tilted(deg, x + 14, y + 14, r(x, y, 28, 28, "s", 2) + `<g class="soft">${r(x, y, 28, 28, ink, 2)}</g>` + r(x + 5, y + 9, 18, 3, "l") + r(x + 5, y + 15, 13, 2.2, "m") + c(x + 14, y, 2.4, "a"))).join("") +
    `<rect class="o-a dash" x="50" y="69" width="28" height="27" rx="5"/>` + r(59, 81.3, 10, 2.4, "a") + r(62.8, 77.5, 2.4, 10, "a"),
  calendar: () =>
    title(80, 6, 50) + r(18, 28, 124, 70, "s", 6) +
    [0, 1, 2, 3].map((y) => line(`M18 ${37 + y * 15.2}H142`, "m", 0.6)).join("") + [1, 2, 3, 4, 5, 6].map((x) => line(`M${18 + x * 17.7} 37V98`, "m", 0.6)).join("") +
    ([[1, 0, "d"], [3, 0, "n"], [4, 1, "d"], [0, 1, "n"], [2, 2, "d"], [5, 2, "n"], [6, 1, "d"], [1, 3, "d"]] as Array<[number, number, Ink]>)
      .map(([x, y, ink]) => r(20.5 + x * 17.7, 45 + y * 15.2, 12.6, 4.6, ink, 1.6)).join("") + c(75.5 + 17.7, 41.4 + 30.4, 2.6, "a"),
  ring: () =>
    title(80, 5, 40) +
    arc(80, 63, 27, 0.01, 0.46, "d", 10) + arc(80, 63, 27, 0.49, 0.63, "w", 7) + arc(80, 63, 27, 0.66, 0.77, "p", 7) + arc(80, 63, 27, 0.8, 0.97, "n", 7) +
    r(70, 57, 20, 7, "l") + r(73, 67, 14, 2.6, "m") +
    ([[14, 40, "n"], [14, 66, "p"], [118, 40, "w"], [118, 66, "d"]] as Array<[number, number, Ink]>).map(([x, y, ink]) => r(x, y, 28, 20, "s", 4) + c(x + 6, y + 6, 2, ink) + r(x + 5, y + 11, 11, 4.6, "l")).join(""),
};

/** A theme, drawn. */
export function themeDrawing(id: string): string {
  return svg(160, 104, THEMES[id as Theme]?.() ?? "");
}

const W = 72;
const H = 44;
const grid = (across: number, down: number, draw: (x: number, y: number, w: number, h: number, i: number) => string) => {
  const w = (W - 8 - (across - 1) * 3) / across;
  const h = (H - 8 - (down - 1) * 3) / down;
  return Array.from({ length: across * down }, (_, i) => draw(4 + (i % across) * (w + 3), 4 + Math.floor(i / across) * (h + 3), w, h, i)).join("");
};
const listed = (lead: (y: number, i: number) => string) => [0, 1, 2, 3].map((i) => lead(5 + i * 9.5, i) + r(17, 6.5 + i * 9.5, i % 2 ? 30 : 42, 3, "m")).join("");
const STATES: Ink[] = ["d", "w", "p", "n"];
const bar = (x: number, y: number, w: number, h: number) =>
  ([[0, 0.5, "d"], [0.52, 0.2, "w"], [0.74, 0.12, "p"], [0.88, 0.12, "n"]] as Array<[number, number, Ink]>).map(([at, share, ink]) => r(x + at * w, y, share * w, h, ink, 1)).join("");

const DESIGNS: Partial<Record<LandingKind, Record<string, () => string>>> = {
  heading: {
    "": () => c(36, 9, 4, "a") + r(22, 17, 28, 4, "l") + r(25, 24, 22, 2.4, "m") + r(18, 31, 36, 7, "s", 3.5),
    display: () => r(11, 9, 50, 7, "l") + r(18, 19, 36, 7, "l") + r(23, 32, 26, 3, "m"),
    composer: () => r(20, 5, 32, 5, "l") + r(10, 15, 52, 22, "s", 5) + r(15, 20, 26, 3, "m") + r(15, 29, 9, 4, "f") + r(26, 29, 9, 4, "a") + r(47, 28, 11, 6, "a"),
    banner: () => `<g class="soft">${r(4, 6, 64, 32, "a", 6)}</g>` + r(20, 14, 32, 5, "l") + r(25, 23, 22, 2.6, "m") + r(28, 29, 16, 5, "a"),
    split: () => c(9, 22, 4, "a") + r(17, 16, 20, 5, "l") + r(17, 25, 16, 2.6, "m") + r(43, 18, 25, 8, "s", 4),
    masthead: () => r(6, 6, 60, 11, "l", 2) + r(4, 23, 64, 1, "l") + r(6, 28, 14, 2.6, "m") + r(40, 28, 11, 2.6, "m") + r(54, 28, 11, 2.6, "m") + r(4, 35, 64, 1, "l"),
  },
  boards: {
    "": () => grid(2, 3, (x, y, w, h) => r(x, y, w, h, "s", 2.5) + r(x + 3, y + h / 2 - 2.5, 5, 5, "a", 1.5) + r(x + 11, y + h / 2 - 1.2, w - 16, 2.4, "m")),
    covers: () => grid(3, 1, (x, y, w, h, i) => r(x, y + 3, w, h - 6, "s", 3) + `<g class="soft">${r(x, y + 3, w, h - 6, (["a", "w", "d"] as const)[i]!, 3)}</g>` + r(x + 3, y + 7, 7, 7, (["a", "w", "d"] as const)[i]!, 2) + r(x + 3, y + 19, w - 7, 3, "l") + r(x + 3, y + 25, w - 10, 2, "m")),
    orbit: () => `<ellipse class="o-a faint" cx="36" cy="22" rx="18" ry="11"/><ellipse class="o-a faint" cx="36" cy="22" rx="29" ry="18"/>` + r(27, 19.5, 18, 5, "l") + c(11, 13, 4, "w") + c(61, 31, 4, "a") + c(60, 12, 4, "d") + c(13, 33, 4, "p"),
    chapters: () => [0, 1].map((i) => r(4, 4 + i * 19, 64, 16.5, "s", 3) + `<g class="soft">${r(4, 4 + i * 19, 64, 16.5, i ? "w" : "a", 3)}</g>` + r(i ? 44 : 8, 8 + i * 19, 14, 3.4, "l") + r(i ? 44 : 8, 14 + i * 19, 20, 2.4, "d") + r(i ? 8 : 38, 7 + i * 19, 26, 4, "s", 1.5) + r(i ? 8 : 38, 13 + i * 19, 26, 4, "s", 1.5)).join(""),
    tiles: () => grid(4, 2, (x, y, w, h) => r(x, y, w, h, "s", 2.5) + r(x + 3, y + 3, 5, 5, "a", 1.5) + r(x + 3, y + 11, w - 6, 2, "m")),
    chips: () => ([[4, 8, 20], [27, 8, 26], [4, 19, 28], [35, 19, 18], [4, 30, 16], [23, 30, 24]] as const).map(([x, y, w]) => r(x, y, w, 7.5, "s") + c(x + 4, y + 3.75, 2, "a") + r(x + 8, y + 2.7, w - 12, 2, "m")).join(""),
    filter: () => r(4, 6, 15, 7, "l") + r(22, 6, 17, 7, "s") + r(42, 6, 14, 7, "s") + rows(4, 20, 60, 3, 7),
    progress: () => [0, 1, 2].map((i) => r(4, 4 + i * 12.6, 64, 10.4, "s", 2.5) + r(7, 7.8 + i * 12.6, 13, 2.8, "l") + bar(25, 7.8 + i * 12.6, 39, 2.8)).join(""),
  },
  reports: {
    "": () => listed((y) => r(4, y, 9, 6, "f", 1.8)),
    door: () => r(14, 3, 44, 38, "s", 5) + `<g class="soft">${r(14, 3, 44, 16, "a", 5)}</g>` + c(36, 11, 4.5, "a") + r(25, 19, 22, 3.4, "l") + r(27, 25, 18, 5, "a") + r(19, 34, 34, 2, "m"),
    podium: () => r(6, 23, 18, 17, "f", 2) + r(26, 13, 20, 27, "a", 2) + r(48, 28, 18, 12, "f", 2) + r(9, 16, 12, 9, "s", 2) + r(29, 5, 14, 11, "s", 2) + r(51, 21, 12, 9, "s", 2),
    chat: () => r(4, 4, 42, 10, "s", 4) + r(9, 7.6, 26, 2.6, "l") + `<g class="soft">${r(32, 17, 36, 8, "d", 4)}</g>` + r(37, 19.8, 20, 2.4, "d") + r(4, 29, 36, 10, "s", 4) + r(9, 32.6, 20, 2.6, "l"),
    deck: () => tilted(-8, 20, 22, r(6, 9, 28, 26, "s", 4)) + tilted(8, 52, 22, r(38, 9, 28, 26, "s", 4)) + r(18, 5, 36, 33, "s", 5) + r(23, 11, 26, 3.6, "l") + r(23, 17, 18, 3.6, "l") + r(37, 29, 13, 5, "a"),
    bubbles: () => ([[36, 23, 15, "a"], [13, 15, 9, "w"], [59, 15, 9, "d"], [61, 34, 6.5, "p"], [12, 34, 6.5, "n"]] as Array<[number, number, number, Ink]>).map(([x, y, z, ink]) => `<g class="soft">${c(x, y, z, ink)}</g>` + r(x - z / 2, y - 1.2, z, 2.4, "l")).join(""),
    notes: () => ([[7, 7, "d", -5], [28, 9, "p", 3], [49, 6, "w", -3], [17, 26, "n", 4], [40, 26, "a", -4]] as Array<[number, number, Ink, number]>).map(([x, y, ink, deg]) => tilted(deg, x + 8, y + 7, r(x, y, 16, 14, "s", 1.5) + `<g class="soft">${r(x, y, 16, 14, ink, 1.5)}</g>` + r(x + 3, y + 5, 10, 2, "l") + c(x + 8, y, 1.5, "a"))).join(""),
    ranked: () => listed((y, i) => r(5, y, 7 - i, 6, "a", 1)),
    cards: () => grid(3, 2, (x, y, w, h) => card(x, y, w, h, "l")),
    timeline: () => r(8, 6, 1.6, 33, "f") + [0, 1, 2].map((i) => c(8.8, 9 + i * 13, 3, "a") + r(17, 6 + i * 13, 34, 3, "l") + r(17, 11.5 + i * 13, 22, 2, "m")).join(""),
    table: () => r(4, 4, 64, 36, "s", 3) + [0, 1, 2, 3].map((i) => r(8, 8 + i * 8.6, 6, 3, "l") + r(18, 8 + i * 8.6, 26, 3, "m") + r(48, 8 + i * 8.6, 9, 3, STATES[i]!) + r(60, 8 + i * 8.6, 5, 3, "m")).join(""),
    featured: () => r(4, 5, 50, 6, "l") + r(4, 14, 34, 6, "l") + rows(4, 25, 60, 2, 5) + r(4, 36, 14, 4, "a"),
    headlines: () => [0, 1, 2].map((i) => r(4, 5 + i * 13, i % 2 ? 40 : 54, 4, "l") + r(4, 13.5 + i * 13, 64, 0.8, "m")).join(""),
    axis: () => r(35.2, 4, 1.6, 36, "f") + [0, 1, 2, 3].map((i) => c(36, 8 + i * 9.3, 2.2, "d") + r(i % 2 ? 42 : 6, 4.5 + i * 9.3, 24, 7.5, "s", 2) + r(i % 2 ? 45 : 9, 7.2 + i * 9.3, 15, 2, "m")).join(""),
    months: () => [0, 1].map((m) => r(4, 7 + m * 19, 13, 4, "l") + r(24, 6 + m * 19, 1.6, 14, "f") + [0, 1].map((i) => c(24.8, 9 + m * 19 + i * 8, 2, "d") + r(31, 6 + m * 19 + i * 8, 36, 6, "s", 2)).join("")).join(""),
  },
  roadmap: {
    "": () => [0, 1, 2].map((i) => c(7, 8 + i * 13, 2.4, STATES[i]!) + r(13, 6.4 + i * 13, 16, 3.2, "l") + r(13, 12.5 + i * 13, 46, 2.2, "m")).join(""),
    path: () => line("M2 19C8 11 14 15 20 19S32 27 38 19S52 11 58 17S68 21 71 13", "m", 1.6, ' stroke-dasharray="0.5 3.4"') + ([[10, 14, "n"], [28, 22, "p"], [46, 14, "w"], [63, 19, "d"]] as Array<[number, number, Ink]>).map(([x, y, ink]) => c(x, y, 4.5, ink) + c(x, y, 2.4, "s") + r(x - 6.5, y + 8.5, 13, 8, "s", 2) + r(x - 4, y + 11.4, 8, 2, "m")).join(""),
    board: () => grid(4, 1, (x, y, w, h, i) => `<g class="soft">${r(x, y, w, h, STATES[3 - i]!, 2.5)}</g>` + r(x + 2, y + 4, w - 4, 8, "s", 1.5) + r(x + 2, y + 14, w - 4, 8, "s", 1.5) + (i % 2 ? "" : r(x + 2, y + 24, w - 4, 8, "s", 1.5))),
  },
  statistics: {
    "": () => grid(3, 1, (x, _y, w) => r(x + 2, 14, w - 6, 9, "l", 2) + r(x + 2, 27, w - 9, 2.6, "m")),
    ring: () => arc(36, 22, 14, 0.01, 0.45, "d", 6.5) + arc(36, 22, 14, 0.5, 0.65, "w", 4.5) + arc(36, 22, 14, 0.7, 0.78, "p", 4.5) + arc(36, 22, 14, 0.83, 0.96, "n", 4.5) + r(31, 19.5, 10, 5, "l") + r(4, 10, 11, 9, "s", 2) + r(4, 25, 11, 9, "s", 2) + r(57, 10, 11, 9, "s", 2) + r(57, 25, 11, 9, "s", 2),
    pulse: () => `<path class="i-a soft" d="M2 28C10 26 14 14 22 18S34 24 42 14S58 8 70 14V40H2Z"/>` + line("M2 28C10 26 14 14 22 18S34 24 42 14S58 8 70 14", "a", 1.8) + line("M2 35C12 34 16 26 26 26S42 24 50 22S62 20 70 22", "w", 1.8),
    tiles: () => grid(3, 1, (x, _y, w) => r(x, 9, w, 26, "s", 3) + r(x + 4, 15, w - 10, 7, "l", 2) + r(x + 4, 27, w - 10, 2.6, "m")),
    inline: () => [0, 1, 2].map((i) => r(6 + i * 22, 15, 10, 7, "l", 2) + r(6 + i * 22, 26, 13, 2.6, "m") + (i ? r(1 + i * 22, 12, 0.9, 20, "m") : "")).join(""),
    progress: () => bar(4, 15, 64, 8) + STATES.map((ink, i) => c(7 + i * 16, 31, 1.9, ink) + r(11 + i * 16, 29.8, 8, 2.4, "m")).join(""),
  },
  links: {
    "": () => r(4, 17, 19, 9, "a") + r(27, 20, 17, 3, "l") + r(49, 20, 17, 3, "l"),
    cards: () => grid(3, 1, (x, _y, w) => r(x, 7, w, 30, "s", 3) + c(x + w / 2, 15, 3.4, "a") + r(x + 4, 23, w - 8, 3, "l") + r(x + 5, 29, w - 10, 2, "m")),
    menu: () => [0, 1, 2, 3].map((i) => c(9, 8 + i * 9.4, 2, "a") + r(15, 6.6 + i * 9.4, i % 2 ? 24 : 32, 2.8, "l")).join(""),
    callout: () => `<g class="soft">${r(4, 10, 64, 24, "a", 5)}</g>` + r(10, 17, 24, 4, "l") + r(10, 24, 16, 2.6, "m") + r(44, 17.5, 18, 9, "a"),
  },
};

/** The designs a kind of module can be drawn in, the usual one first. */
export function designsOf(kind: LandingKind): string[] {
  return Object.keys(DESIGNS[kind] ?? {});
}

/** One of them, drawn. */
export function designDrawing(kind: LandingKind, variant: string): string {
  return svg(W, H, DESIGNS[kind]?.[variant]?.() ?? "");
}
