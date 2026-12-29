import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseReleaseNotes } from "../services/releaseNotes";
import { PIECE_PATHS } from "./brandTiles";
import { piecesOf, stillRunning, updateDialogShell, updateModalBody, type StepStatus, type UpdateModalData, type UpdateView } from "./updateModal";

const notes = parseReleaseNotes(
  "**Restoring works**\n\nA beta.\n\n### Fixed\n- **Restore**: now <b>applied</b> [here](https://x.test)\n  - and kept\n\n### Added\n- One\n- Two\n![p](https://x.test/a.png)",
);
const text = new Proxy({}, { get: (_t, k) => String(k) }) as UpdateModalData["text"];
const data = (view: UpdateView, more: Partial<UpdateModalData> = {}): UpdateModalData => ({
  view, currentVersion: "v1", latestVersion: "v2", outside: false, command: false, notes, kindNames: {}, tab: 0,
  phrase: "phrase", count: "1 of 7", errorText: "why", safeText: "still", changelogUrl: "https://x.test", text, ...more,
});

describe("the notes of a release", () => {
  test("are read by kind, in one order, with the headline apart", () => {
    expect(notes.title).toBe("Restoring works");
    expect(notes.kinds.map((k) => [k.id, k.items.length])).toEqual([["added", 2], ["fixed", 1]]);
  });
  test("are words, never markup, links or pictures of another server", () => {
    const html = updateModalBody(data("notes", { tab: 1 }));
    expect(html).toContain("&lt;b&gt;applied&lt;/b&gt; here");
    expect(html).not.toContain("x.test/");
    expect(html).not.toContain("<a ");
  });
});

describe("the window", () => {
  test("offers no way out while the update runs", () => {
    expect(updateModalBody(data("run"))).not.toContain("data-um");
    expect(updateModalBody(data("new"))).toContain('data-um="install"');
  });
  test("updated from outside, gives the command instead of a button", () => {
    const html = updateModalBody(data("new", { outside: true, command: true }));
    expect(html).not.toContain('data-um="install"');
    expect(html).toContain("docker compose pull");
  });
  test("fills the mark as the steps advance", () => {
    const at = (n: number): StepStatus[] => Array.from({ length: 7 }, (_, i) => (i < n ? "ok" : i === n ? "running" : "pending"));
    expect(piecesOf("run", at(0))).toEqual(["now", "off", "off"]);
    expect(piecesOf("run", at(2))).toEqual(["on", "now", "off"]);
    expect(piecesOf("run", at(6))).toEqual(["on", "on", "now"]);
  });
  test("claims the old version still runs only while that is certain", () => {
    expect(stillRunning("pending", "pending")).toBe(true);
    expect(stillRunning("error", "pending")).toBe(true);
    expect(stillRunning("running", "pending")).toBe(false);
    expect(stillRunning("ok", "error")).toBe(false);
  });
  test("carries no style attribute, which the content policy would refuse", () => {
    for (const view of ["new", "notes", "run", "done", "err"] as const) expect(updateModalBody(data(view))).not.toContain("style=");
    expect(updateDialogShell()).not.toContain("style=");
  });
  test("draws the mark of the logo", () => {
    const logo = readFileSync(new URL("../../public/logo.svg", import.meta.url), "utf8");
    for (const d of PIECE_PATHS) expect(logo).toContain(`d="${d}"`);
  });
});
