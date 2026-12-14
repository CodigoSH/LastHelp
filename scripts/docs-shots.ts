/**
 * The screenshots in docs/, generated.
 *
 * Never taken by hand: a hand-taken screenshot is one nobody can reproduce when
 * the interface changes, so the documentation quietly ends up showing a version
 * that no longer exists. This seeds an instance, drives a real browser and
 * writes the files.
 *
 * English, dark theme, house accent — the same three every time, so two runs
 * differ only where the interface did.
 *
 * A tick in this script's output means a file was written. It does not mean the
 * image is right: look at them.
 */
const PORT = Number(process.env.PORT ?? 8099);
const CDP = Number(process.env.CDP ?? 9222);
const OUT = process.env.OUT ?? "docs/images";
// The two images the repository itself shows. Generated like the rest: a mark
// somebody exported by hand once is a mark nobody can reproduce when it changes.
const ASSETS = process.env.ASSETS ?? "assets";
const BASE = `http://127.0.0.1:${PORT}`;

const WIDTH = 1280;
const HEIGHT = 860;

async function target(url: string) {
  const res = await fetch(`http://127.0.0.1:${CDP}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  return (await res.json()) as { id: string; webSocketDebuggerUrl: string };
}

function open(url: string) {
  return new Promise<{ send: (m: string, p?: unknown) => Promise<any>; close: () => void }>((resolve, reject) => {
    const ws = new WebSocket(url);
    let next = 1;
    const pending = new Map<number, (v: any) => void>();
    ws.onerror = reject;
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)!(msg.result);
        pending.delete(msg.id);
      }
    };
    ws.onopen = () =>
      resolve({
        send: (method, params) =>
          new Promise((ok) => {
            const id = next++;
            pending.set(id, ok);
            ws.send(JSON.stringify({ id, method, params }));
          }),
        close: () => ws.close(),
      });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await Bun.$`mkdir -p ${OUT}`.quiet();
await Bun.$`mkdir -p ${ASSETS}`.quiet();

const page = await open((await target("about:blank")).webSocketDebuggerUrl);
await page.send("Page.enable");
await page.send("Runtime.enable");
await page.send("Emulation.setDeviceMetricsOverride", {
  width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false,
});
// The same three conditions every run: dark, English, house accent.
await page.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-color-scheme", value: "dark" }],
});

const evaluate = async (expression: string) => {
  const result = await page.send("Runtime.evaluate", {
    expression: `(async () => { ${expression} })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "failed");
  return result?.result?.value;
};

const go = async (path: string, base = BASE) => {
  await page.send("Page.navigate", { url: base + path });
  await sleep(1200);
  // English, whatever the browser asked for, so the images are comparable.
  await evaluate(`localStorage.setItem("lasthelp_lang", "en")`);
  await page.send("Page.reload");
  await sleep(1400);
};

const shoot = async (name: string, whole = false) => {
  // Clipped to the content rather than to the viewport. A screenshot that is
  // two thirds empty background says nothing about the interface and makes
  // every image in the documentation look like a mistake.
  // A screen that is the whole window — Review, which scrolls inside itself —
  // has no content height to clip to, and is photographed as the window.
  const height = whole ? HEIGHT : await evaluate(`
    const main = document.querySelector("main");
    // The panel scrolls inside its content column, so its height is that
    // column's content rather than the box it is drawn in.
    const column = document.querySelector(".admin-main");
    const bottom = Math.max(
      main ? main.getBoundingClientRect().bottom + window.scrollY : 0,
      column ? column.getBoundingClientRect().top + column.scrollHeight : 0,
    );
    return Math.min(Math.max(Math.ceil(bottom) + 24, 320), 2000);
  `);

  // The window is made as tall as the picture first. Capturing beyond a
  // window of the usual height drew the panel's sidebar — which is exactly as
  // tall as the window and stays put — stopping halfway down the image, a
  // fault of the photograph that read as a fault of the product.
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH, height: Math.max(HEIGHT, Number(height)), deviceScaleFactor: 2, mobile: false,
  });
  await sleep(200);
  const shot = await page.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: WIDTH, height: Number(height), scale: 2 },
  });
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false,
  });
  await Bun.write(`${OUT}/${name}.png`, Buffer.from(shot.data, "base64"));
  console.log(`  wrote ${OUT}/${name}.png (${WIDTH}x${height})`);
};

// The wizard, before anything is claimed. It has to be first: the moment the
// instance has an administrator this screen cannot be reached again.
await go("/setup");
await shoot("setup");

// --- seed, through the API, so the images show a repository with something in it
await go("/");
const seeded = await evaluate(`
  const csrf = () => document.cookie.split(";").map(c => c.trim())
    .find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
  const post = (path, body) => fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
    body: JSON.stringify(body),
  }).then(r => r.status);

  // Refused silently for a while: this said "email", which the API stopped
  // taking. Nothing checked the answer, so setup failed, everything after it
  // ran with no session, and the images were of an unclaimed instance — with a
  // tick printed for each one.
  const claimed = await post("/api/setup", { username: "alex", password: "a good long passphrase" });
  if (claimed !== 201) throw new Error("could not claim the instance: HTTP " + claimed);

  await post("/api/instance", { name: "Acme", logo: "", accent: "" });
  await post("/api/organizations", { slug: "acme", name: "Acme", forge: "forgejo" });
  await post("/api/orgs/acme/repositories", {
    slug: "atlas", name: "Atlas", accepts_bugs: true, accepts_ideas: true,
  });

  const submit = async (kind, title, body, fields = {}) => {
    const form = await fetch("/api/orgs/acme/repos/atlas/form").then(r => r.json());
    // The form token refuses anything faster than a person types.
    await new Promise(r => setTimeout(r, 2200));
    const res = await fetch("/api/orgs/acme/repos/atlas/items", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
      body: JSON.stringify({ kind, title, body, fields, token: form.token }),
    });
    return (await res.json()).public_id;
  };

  const ids = [];
  ids.push(await submit("idea", "Dark mode for the dashboard", "The white is bright at night."));
  ids.push(await submit("idea", "Export the reports to CSV", "For a monthly report."));
  // Last, so it is the one left waiting: the picture of the queue is there to
  // show what a triage decision looks like, and a bug with its version and its
  // steps is the decision. An idea with one sentence shows nothing.
  ids.push(
    await submit("bug", "Crashes when importing a folder", "It closes with no message.", {
      // The two the form asks a bug, so the pictures of the queue and of a
      // report show what a usable one looks like rather than a bare sentence.
      version: "1.4.2",
      steps: "1. Open a board\\n2. Import a folder of photos\\n3. It closes",
    }),
  );

  // All but the last, so the queue screenshot has something in it. Publishing
  // everything left that page showing "nothing waiting" — a picture of the
  // triage screen with no triage on it, which is the one thing that page is
  // there to show.
  for (const id of ids.slice(0, -1)) {
    await post("/api/items/" + id + "/moderation", { state: "published" });
  }
  await post("/api/items/" + ids[0] + "/status", { status: "planned" });
  await post("/api/items/" + ids[1] + "/status", { status: "in_progress" });
  await post("/api/items/" + ids[0] + "/votes", {});
  return ids;
`);
if (!Array.isArray(seeded) || seeded.length !== 3) {
  console.error("seeding failed:", seeded);
  process.exit(1);
}

await go(`/i/${seeded[0]}`);
await shoot("item");

// About, with the update inside it: they are one screen now.
await go("/panel/about");
await shoot("about");

await go("/panel/organizations");
await shoot("organizations");

// The three a stranger sees, taken as a stranger sees them: signed out, with
// the bar offering the way in rather than the way to the panel. Taken with a
// session, the front page of the product was documented wearing an
// administrator's navigation, which nobody outside the team ever gets.
await evaluate(`
  const csrf = () => document.cookie.split(";").map(c => c.trim())
    .find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
  await fetch("/api/session", { method: "DELETE", headers: { "X-CSRF-Token": csrf() } });
`);

await go("/acme");
await shoot("organization");

await go("/acme/atlas/new");
await shoot("report");

// By the name localhost: a browser offers passkeys on a name or on https and never on a bare address,
// and the key beside Sign in is part of what the page looks like.
await go("/sign-in", `http://localhost:${PORT}`);
await shoot("sign-in");

// --- the screens that need an installation in use ---------------------------

// By the name localhost, so the session of the first instance and this one's do
// not share a cookie jar: cookies take no notice of the port.
const RICH = `http://localhost:${process.env.RICH_PORT ?? 8098}`;

await go("/", RICH);
await shoot("landing");

const signed = await evaluate(`
  const csrf = document.cookie.split(";").map(c => c.trim())
    .find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
  const res = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify({ username: "alex", password: "una contraseña larga de verdad" }),
  });
  return res.status;
`);
if (Number(signed) !== 200) throw new Error("could not sign in to the seeded instance: HTTP " + signed);

await go("/acme/atlas", RICH);
await shoot("board");

await go("/acme/atlas/roadmap", RICH);
await shoot("roadmap");

// Review: every project in one list, the report beside it.
await go("/review", RICH);
await shoot("queue", true);

await go("/panel", RICH);
await shoot("panel");

// --- what the repository itself shows ---------------------------------------

// The mark, rasterised on a transparent ground for the places that will not
// render an SVG.
//
// The file's own text is put into the page rather than pointed at over HTTP: a
// data: document cannot fetch from another origin, and the first version of
// this wrote a 320px picture of a broken-image icon — with a tick beside it
// saying the file had been written, which is exactly what a tick means and no
// more.
const svg = await Bun.file("web/public/logo.svg").text();
await page.send("Emulation.setDeviceMetricsOverride", {
  width: 320, height: 320, deviceScaleFactor: 2, mobile: false,
});
await page.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
await page.send("Page.navigate", {
  url: "data:text/html," + encodeURIComponent(
    `<body style="margin:0"><div style="width:320px;height:320px">${svg}</div></body>`),
});
await sleep(900);
const drawn = await evaluate(`
  const box = document.querySelector("svg")?.getBoundingClientRect();
  return box ? Math.round(box.width) : 0;
`);
if (Number(drawn) < 300) throw new Error("the mark did not render: " + drawn + "px");
const mark = await page.send("Page.captureScreenshot", {
  format: "png", clip: { x: 0, y: 0, width: 320, height: 320, scale: 1 },
});
await Bun.write(`${ASSETS}/logo.png`, Buffer.from(mark.data, "base64"));
console.log(`  wrote ${ASSETS}/logo.png (320x320)`);
await page.send("Emulation.setDefaultBackgroundColorOverride");

// The picture at the top of the README and the project page is composed by
// scripts/docs-mockup.ts, from an installation with months of history.

page.close();
console.log("\nlook at the images. A tick above says a file was written, nothing more.");
export {};
