import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The accent is any colour an operator picks, and it is written with as well as drawn with. theme.css moves its
 * lightness for the words; this reads the limits from the sheet and works out what is left to read.
 */
const theme = readFileSync(join(import.meta.dir, "../styles/theme.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type Rgb = [number, number, number];
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

function withLightness(rgb: Rgb, move: (l: number) => number, cap: number): Rgb {
  const [r, g, b] = rgb.map(linear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = move(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(a, bb);
  const k = c > cap ? cap / c : 1;
  const [A, B] = [a * k, bb * k];
  const l3 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m3 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ].map((v) => gamma(Math.min(1, Math.max(0, v)))) as Rgb;
}

const luminance = (c: Rgb) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** A colour's own wash at 12%: a chosen row, a tag, a pill. */
const wash = (colour: Rgb, under: Rgb) => colour.map((v, i) => v * 0.12 + under[i]! * 0.88) as Rgb;

/** The value written for a token, light first and dark second. */
const hex = (name: string) => {
  const light = theme.match(new RegExp(`\\s--${name}: (#[0-9a-f]{6})`))?.[1];
  const dark = theme.match(new RegExp(`\\s--dark-${name}: (#[0-9a-f]{6})`))?.[1];
  // A fill the dark theme does not change keeps the light one.
  return [parse(light!), parse(dark ?? light!)] as [Rgb, Rgb];
};
const limit = (token: string) => {
  const m = theme.match(new RegExp(`--${token}: oklch\\(from var\\(--accent\\) (min|max)\\(l, ([\\d.]+)\\) min\\(c, ([\\d.]+)\\) h\\)`))!;
  const at = Number(m[2]);
  return (accent: Rgb) => withLightness(accent, (l) => (m[1] === "min" ? Math.min(l, at) : Math.max(l, at)), Number(m[3]));
};

/** The six offered in Personalization, and any colour typed by hand. */
const accents = ["#e8520e", "#228be6", "#4c6ef5", "#15aabf", "#12b886", "#fa5252", "#be4bdb"];
for (const r of ["00", "80", "ff"]) for (const g of ["00", "80", "ff"]) for (const b of ["00", "80", "ff"]) accents.push(`#${r}${g}${b}`);

// The palest surface words lie on in each theme, and the darkest.
const lights = [parse("#ffffff"), parse("#eef0f4")];
const darks = [parse("#121212"), parse("#242424")];

describe("words that can be read", () => {
  test.each(accents)("the accent %s as words, on a card and on its own wash", (value) => {
    const accent = parse(value);
    for (const [word, surfaces] of [[limit("accent-text")(accent), lights], [limit("dark-accent-text")(accent), darks]] as const) {
      for (const under of surfaces) {
        expect(contrast(word, under)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(word, wash(accent, under))).toBeGreaterThanOrEqual(4.4);
      }
    }
  });

  test.each(accents)("white on a button filled with %s", (value) => {
    expect(contrast(parse("#ffffff"), limit("accent-fill")(parse(value)))).toBeGreaterThanOrEqual(4.5);
  });

  test("quiet text, on a card and on the page", () => {
    const [light, dark] = hex("text-dim");
    for (const under of lights) expect(contrast(light, under)).toBeGreaterThanOrEqual(4.5);
    for (const under of darks) expect(contrast(dark, under)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(["danger", "warning", "success"])("%s as words, on a card and on its own wash", (name) => {
    const [lightWord, darkWord] = hex(`${name}-text`);
    const [light, dark] = hex(`${name}-color`);
    for (const [word, fill, surfaces] of [[lightWord, light, lights], [darkWord, dark, darks]] as const) {
      for (const under of surfaces) {
        expect(contrast(word, under)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(word, wash(fill, under))).toBeGreaterThanOrEqual(4.4);
      }
    }
  });
});
