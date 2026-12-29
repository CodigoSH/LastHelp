/**
 * The mark as pieces that can move, and the small board of tiles drawn behind it. The mark is the one of
 * public/logo.svg, shape by shape: a test compares them. Pure: markup only. The content policy allows no style
 * attribute, so what differs from tile to tile travels as data and is applied by paintTiles.
 */
export type PieceState = "off" | "now" | "on";

/** The two facets of the bubble and the chevron inside it. */
export const PIECE_PATHS = [
  "M13 5h38a8 8 0 0 1 8 8v26a8 8 0 0 1-8 8H29.6L16 59V47h-3a8 8 0 0 1-8-8V13a8 8 0 0 1 8-8Z",
  "M32 5h19a8 8 0 0 1 8 8v26a8 8 0 0 1-8 8H32Z",
  "m20.5 31.5 11-11 11 11",
] as const;

export const markHtml = (): string => `<svg class="um-mark__svg" viewBox="0 0 64 64" aria-hidden="true">
  ${PIECE_PATHS.map((d, i) => `<path class="um-piece um-piece--${i}" d="${d}"/>`).join("")}
  <circle class="um-mark__spot" cx="52" cy="46" r="9"/>
</svg>`;

/** Each tile's own values, put where the stylesheet reads them. Setting a property on the element is allowed. */
export function paintTiles(root: ParentNode): void {
  root.querySelectorAll<SVGElement>(".um-tiles rect").forEach((el) => {
    for (const key of ["a", "b", "r", "d"]) el.style.setProperty(`--${key}`, el.getAttribute(`data-${key}`) ?? "0");
  });
}

/** Where the tiles gather: a centre, how far they reach, the room left for the mark, and where words begin. */
export interface Focus {
    x: number;
    y: number;
    reach: number;
    hole: number;
    /** How far under the centre the tiles go before they fade away. */
    below?: number;
    /** How far past the centre, towards the text, before they fade away. */
    after?: number;
}

const SIZE = 25;
const PITCH = 32;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** How present a tile is for a focus, 0 to 1. */
export function presence(cx: number, cy: number, f: Focus): number {
    const dx = cx - f.x;
    const dy = cy - f.y;
    const far = Math.hypot(dx, dy);
    return clamp(1 - far / f.reach) ** 0.8 * clamp((far - f.hole) / 30)
        * (f.below === undefined ? 1 : clamp(1 - (dy - f.below) / 34))
        * (f.after === undefined ? 1 : clamp(1 - (dx - f.after) / 110));
}

/** The part of the tiles that light up where there is something new but nothing advancing. */
const SOME = 0.45;

/** The same scatter every time, so two drawings of the board are the same board. */
const scatter = (i: number, j: number) => Math.abs(Math.sin(i * 127.1 + j * 311.7) * 43758.5) % 1;

/**
 * The tiles around two places of the mark: --a is how present each one is for the first, --b for the second, --r the
 * order in which it lights up and --d its distance to the second, which times the wave at the end. Coordinates start
 * at the point the stylesheet puts the drawing on.
 */
export function tilesHtml(first: Focus, second: Focus): string {
    const left = Math.min(first.x - first.reach, second.x - second.reach);
    const top = Math.min(first.y - first.reach, second.y - second.reach);
    const right = Math.max(first.x + first.reach, second.x + second.reach);
    const bottom = Math.max(first.y + first.reach, second.y + second.reach);
    let out = '';
    for (let i = Math.floor(left / PITCH); i * PITCH < right; i++) {
        for (let j = Math.floor(top / PITCH); j * PITCH < bottom; j++) {
            const x = i * PITCH + (PITCH - SIZE) / 2;
            const y = j * PITCH + (PITCH - SIZE) / 2;
            const a = presence(x + SIZE / 2, y + SIZE / 2, first);
            const b = presence(x + SIZE / 2, y + SIZE / 2, second);
            if (a < 0.02 && b < 0.02) continue;
            const far = Math.round(Math.hypot(x + SIZE / 2 - second.x, y + SIZE / 2 - second.y));
            const order = scatter(i, j);
            out += `<rect${order < SOME ? ' class="um-some"' : ''} x="${x}" y="${y}" width="${SIZE}" height="${SIZE}" rx="7" data-a="${a.toFixed(2)}" data-b="${b.toFixed(2)}" data-r="${order.toFixed(2)}" data-d="${far}"/>`;
        }
    }
    return `<svg class="um-tiles" width="1" height="1" aria-hidden="true">${out}</svg>`;
}
