/**
 * The reports screen, walked against an installation with history.
 *
 * The main journey starts from an empty installation — it has to, the setup is
 * part of it — so the reports screen only ever meets the handful of reports
 * that journey writes on its way. This one starts from `scripts/seed`: six
 * months of reports in every state, their votes and conversations, and some
 * still waiting, across two repositories and three kinds of account.
 *
 * Run with `make drive-reports`, which seeds a scratch database, starts the
 * server on it and a headless Chrome, and tears both down.
 *
 * What only content shows, and this is here to watch:
 *   - the door lands on the queue when something waits, and the counts agree;
 *   - holding an arrow key walks the list without the server refusing it;
 *   - the archive finds a report among many, by words and by filter;
 *   - the report is worked on in the pane: status, reply, deleting a comment
 *     and deleting the report, each asked in the product's own dialog;
 *   - each account sees the reports it may, and the controls it may use.
 */
import { BASE, connect, sleep } from "./drive-harness";

const PASSWORD = "una contraseña larga de verdad";
const SHOTS = process.env.SHOTS ?? "";

async function main() {
  const { page, evaluate, waitFor, goTo, check, key, close, consoleErrors, refusedByPolicy, requests } = await connect();

  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await sleep(700);

  const signIn = async (username: string) => {
    let status = 0;
    for (let i = 0; i < 6; i++) {
      status = await evaluate(`
      const csrf = () => document.cookie.split(";").map(c => c.trim())
        .find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
      await fetch("/api/session", { method: "DELETE", headers: { "X-CSRF-Token": csrf() } });
      const r = await fetch("/api/session", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
        body: JSON.stringify({ username: ${JSON.stringify(username)}, password: ${JSON.stringify(PASSWORD)} }) });
      return r.status;
    `);
      // The walk is quicker than a person, and the server takes 240 requests a
      // minute from one address: it waits for the next minute rather than fail.
      if (status !== 429) break;
      await sleep(15_000);
    }
    if (status >= 400) throw new Error(`sign-in refused for ${username}: ${status}`);
    await page.send("Page.navigate", { url: BASE + "/panel" });
    await waitFor(".admin-main").catch(async () => {
      await sleep(30_000); // the same limit, met by the page instead
      await page.send("Page.navigate", { url: BASE + "/panel" });
      await waitFor(".admin-main");
    });
  };

  const shoot = async (name: string) => {
    if (!SHOTS) return;
    const shot = await page.send("Page.captureScreenshot", { format: "png" });
    await Bun.write(`${SHOTS}/${name}.png`, Buffer.from(shot.data, "base64"));
  };

  // The dialog every deletion asks through, answered yes.
  const confirmYes = `
    await new Promise(r => setTimeout(r, 300));
    document.querySelector('#confirm-dialog [data-confirm="yes"]')?.click();
  `;

  const waiting = () =>
    evaluate(`
      const me = await fetch("/api/me").then(r => r.json());
      return (me.pending?.reports ?? 0) + (me.pending?.messages ?? 0);
    `);

  await signIn("alex");

  // The door is there for the administrator too, who holds no membership and
  // may triage every board: it used to hang off memberships alone.
  const door0 = await evaluate(`return !!document.querySelector("body > nav [data-review]")`);
  check("the administrator has the Reports icon in the bar", door0 === true, String(door0));

  // The red dot on the panel's icon when an update waits: 8px of red in a 2px
  // ring, 12px in all, 4px from the
  // icon's top and end. Drawn here into the real icon, because whether an
  // update exists is up to the release server, not to this pass.
  const dot = await evaluate(`
    const toggle = document.querySelector("body > nav [data-panel-toggle]");
    const d = document.createElement("span");
    d.className = "notification-dot";
    toggle.append(d);
    const b = d.getBoundingClientRect(), t = toggle.getBoundingClientRect();
    const cs = getComputedStyle(d);
    const out = { size: [Math.round(b.width), Math.round(b.height)], border: cs.borderTopWidth,
                  top: Math.round(b.top - t.top), end: Math.round(t.right - b.right) };
    d.remove();
    return out;
  `);
  check(
    "the update dot on the panel icon is 12px, a 2px ring, 4px in",
    JSON.stringify(dot.size) === "[12,12]" && dot.border === "2px" && dot.top === 4 && dot.end === 4,
    JSON.stringify(dot),
  );

  // 1. The door. Seven things wait — five reports and two messages — and
  //    opening Reports lands on them, with the tab saying the bar's number.
  await goTo("/review", ".rev-list");
  const door = await evaluate(`
    return {
      mode: document.querySelector(".rev-modes .tab.on")?.dataset.mode ?? "",
      rows: document.querySelectorAll("[data-pick]").length,
      chip: Number(document.querySelector('[data-mode="pending"] .count-chip')?.textContent ?? -1),
    };
  `);
  const expected = await waiting();
  check(
    "with work waiting, Reports opens on it, and the list, the tab and the bar agree",
    door.mode === "pending" && expected === 7 && door.rows === expected && door.chip === expected,
    JSON.stringify({ ...door, bar: expected }),
  );
  await shoot("1-pending");

  // 1b. The overview says the same seven, and what "see more" opens holds
  //     seven lines. The seeded installation has messages waiting as well as
  //     reports, which is what a list built from only one of the two cannot
  //     fake: the reports alone are five.
  await goTo("/panel", ".ov-kpis");
  const overview = await evaluate(`
    const tile = Number(document.querySelector('[data-ov="pending"] .ov-kpi-v')?.textContent ?? -1);
    document.querySelector('[data-ov="pending"][data-ov-open]').click();
    for (let i = 0; i < 40 && !document.querySelector("#ov-modal")?.open; i++) await new Promise(r => setTimeout(r, 100));
    const dialog = document.querySelector("#ov-modal");
    const out = {
      tile,
      count: Number(dialog?.querySelector("[data-ov-count]")?.textContent ?? -1),
      rows: dialog?.querySelectorAll(".ov-tbl .ov-tr:not(.head)").length ?? 0,
      comments: dialog?.querySelectorAll(".ov-td.name").length ?? 0,
    };
    dialog?.close();
    return out;
  `);
  check(
    "the overview's pending figure, the dialog's count and its lines are the same seven",
    overview.tile === expected && overview.count === expected && overview.rows === expected,
    JSON.stringify({ ...overview, bar: expected }),
  );
  // The tile is a button for the keyboard as well: focused, Enter opens its
  // detail and Escape closes it. A real key through the protocol, because a
  // dispatched event does not press a button.
  await evaluate(`document.querySelector('[data-ov="unanswered"]').focus(); return true;`);
  await key("Enter", "Enter", 13);
  await sleep(1500);
  const pressed = await evaluate(`
    const dialog = document.querySelector("#ov-modal");
    return { open: !!dialog?.open, title: dialog?.querySelector("#ov-modal-title")?.textContent?.trim() ?? "" };
  `);
  await key("Escape", "Escape", 27);
  await sleep(400);
  const closedAgain = await evaluate(`return !document.querySelector("#ov-modal")?.open;`);
  check(
    "a tile of the overview opens its detail with Enter and Escape closes it",
    pressed.open === true && pressed.title.length > 0 && closedAgain === true,
    JSON.stringify({ ...pressed, closedAgain }),
  );
  // Back on the list: what follows walks it, and a check that leaves the walk
  // on another screen breaks the next one rather than its own.
  await goTo("/review", ".rev-list");

  // 2. Holding an arrow key. Each row read in the pane is three requests, and
  //    the server refuses one address past 240 a minute; walking the list
  //    must only ask for the row it stops on.
  // Four presses in a few milliseconds, as a held key repeats: past three
  // reports and onto the last one. Only that one may be asked for — one
  // request, which carries what this account may do to it — and none passed
  // over.
  const from = requests.length;
  for (let i = 0; i < 4; i++) await key("ArrowDown", "ArrowDown", 40);
  await sleep(1200);
  const stoppedOn = await evaluate(`return document.querySelector(".rev-row.on")?.dataset.pick ?? ""`);
  const sent = requests.slice(from).map((r) => r.url.replace(BASE, "")).filter((u) => u.startsWith("/api/items/"));
  const walk = {
    stoppedOn,
    kind: await evaluate(`return document.querySelector(".rev-row.on")?.dataset.what ?? ""`),
    pane: await evaluate(`return (document.querySelector(".rev-detail .detail-words h1")?.textContent ?? "").trim()`),
    sent,
  };
  check(
    "holding an arrow key walks the list and asks the server only for the report it stops on",
    walk.kind === "report" && walk.pane !== "" &&
      JSON.stringify(sent) === JSON.stringify([`/api/items/${stoppedOn}`]),
    JSON.stringify(walk),
  );


  // 3. The archive: everything, found among many.
  await goTo("/review?mode=all", ".rev-row");
  // 53 reports in all: a page of 50, and the rest behind "Show more".
  const archive = await evaluate(`
    const rows = () => document.querySelectorAll('[data-what="report"]').length;
    const first = rows();
    document.querySelector(".rev-list [data-more]")?.click();
    for (let i = 0; i < 40 && rows() === first; i++) await new Promise(r => setTimeout(r, 100));
    return { first, all: rows() };
  `);
  check("the archive holds every report, whatever became of it, a page at a time",
    archive.first === 50 && archive.all === 53, JSON.stringify(archive));

  await evaluate(`
    const box = document.querySelector("[data-q]");
    box.value = "accents";
    box.dispatchEvent(new Event("input", { bubbles: true }));
  `);
  const found = await evaluate(`
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 100));
      if (new URLSearchParams(location.search).get("q") === "accents" &&
          document.querySelectorAll('[data-what="report"]').length === 1) break;
    }
    return [...document.querySelectorAll('[data-what="report"] .rev-t')].map(t => t.textContent.trim());
  `);
  check("searching the archive finds the one report among many", JSON.stringify(found) === '["Search ignores accents"]', JSON.stringify(found));

  // 4. Worked on in the pane: its status, a reply, and deleting that reply.
  await waitFor(".rev-detail #status-select");
  const before = await evaluate(`
    const pane = document.querySelector(".rev-detail");
    return {
      id: document.querySelector(".rev-row.on")?.dataset.pick ?? "",
      status: pane.querySelector("#status-select")?.value ?? "",
      thread: pane.querySelectorAll(".comments .comment").length,
      teamSaid: (pane.querySelector(".comments")?.textContent ?? "").includes("Working on accent-insensitive search"),
    };
  `);
  check(
    "and the pane is the report as the team works on it: its status and its conversation",
    before.status === "confirmed" && before.thread === 1 && before.teamSaid === true,
    JSON.stringify(before),
  );
  await shoot("2-archive-pane");

  const reply = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    await wait(() => document.querySelector(".rev-detail form.team-reply textarea"));
    const f = document.querySelector(".rev-detail form.team-reply");
    f.querySelector("textarea").value = "Released in 1.4.3.";
    f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await wait(() => document.querySelectorAll(".rev-detail .comments .comment").length === 2);
    return { thread: document.querySelectorAll(".rev-detail .comments .comment").length,
             bins: document.querySelectorAll(".rev-detail [data-delete-comment]").length };
  `);
  check("a reply written in the pane joins the conversation there", reply.thread === 2 && reply.bins === 2, JSON.stringify(reply));

  // The same reply rewritten where it stands: the pencil beside the bin,
  // Cancel leaving the words as they were, Save reaching the server. Both
  // tools are asked whether they can be pressed, not only whether they exist.
  const rewritten = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const last = () => [...document.querySelectorAll(".rev-detail .comments .comment")].pop();
    last()?.scrollIntoView({ block: "center" });
    await new Promise(r => setTimeout(r, 200));
    const pressable = (sel) => { const b = last()?.querySelector(sel); const r = b?.getBoundingClientRect();
      return !!r && r.width > 0 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(sel) === b; };
    const tools = { pencil: pressable("[data-edit-comment]"), bin: pressable("[data-delete-comment]") };
    // Without a pencil there is nothing to drive: said, rather than thrown.
    if (!last()?.querySelector("[data-edit-comment]")) return { tools };
    last().querySelector("[data-edit-comment]").click();
    await wait(() => last()?.querySelector("form.comment-edit textarea"));
    const prefilled = last().querySelector("form.comment-edit textarea").value;
    last().querySelector("[data-comment-cancel]").click();
    const cancelled = !last().querySelector("form.comment-edit") && last().querySelector(".what").hidden === false
      && last().querySelector(".what").textContent === "Released in 1.4.3.";
    last().querySelector("[data-edit-comment]").click();
    await wait(() => last()?.querySelector("form.comment-edit textarea"));
    const form = last().querySelector("form.comment-edit");
    form.querySelector("textarea").value = "Released in 1.4.4.";
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await wait(() => last()?.querySelector(".what")?.textContent === "Released in 1.4.4." && !last()?.querySelector("form.comment-edit"));
    const server = await fetch("/api/items/" + id).then(r => r.json());
    return { tools, prefilled, cancelled, shown: last()?.querySelector(".what")?.textContent,
             server: (server.comments ?? []).map(c => c.body).pop() };
  `);
  check(
    "a reply is rewritten where it stands, beside the bin, and the server keeps the new words",
    rewritten.tools.pencil && rewritten.tools.bin && rewritten.prefilled === "Released in 1.4.3." &&
      rewritten.cancelled === true && rewritten.shown === "Released in 1.4.4." && rewritten.server === "Released in 1.4.4.",
    JSON.stringify(rewritten),
  );
  await shoot("comment-edited");

  const unsaid = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const bins = [...document.querySelectorAll(".rev-detail [data-delete-comment]")];
    bins[bins.length - 1].click();
    ${confirmYes}
    for (let i = 0; i < 40 && document.querySelectorAll(".rev-detail .comments .comment").length !== 1; i++)
      await new Promise(r => setTimeout(r, 100));
    const server = await fetch("/api/items/" + id).then(r => r.json());
    return { thread: document.querySelectorAll(".rev-detail .comments .comment").length,
             server: (server.comments ?? []).length,
             gone: !(server.comments ?? []).some(c => c.body === "Released in 1.4.4.") };
  `);
  check(
    "and deleting it, asked in the product's dialog, takes it off the pane and the server",
    unsaid.thread === 1 && unsaid.server === 1 && unsaid.gone === true,
    JSON.stringify(unsaid),
  );

  // The team's own: a note and who is responsible. Written and pressed as a
  // person does, and then looked for in what the public is served.
  const noted = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const pane = () => document.querySelector(".rev-detail");
    const shown = (el) => !!el && el.getClientRects().length > 0;
    const button = () => [...pane().querySelectorAll("form.team-reply [type=submit] span")].filter(shown).map(s => s.textContent).join("");
    const area = () => pane().querySelector("form.team-reply textarea");
    const count = pane().querySelector(".card-top .count-chip, .count-chip")?.textContent;
    const asReply = { button: button(), placeholder: area().placeholder, tray: shown(pane().querySelector(".tray")), edge: getComputedStyle(area().form).borderTopColor };
    area().value = "Check the index before promising a date.";
    pane().querySelector('[data-write="note"]').click();
    await new Promise(r => setTimeout(r, 500)); // the field's own transition
    const asNote = { button: button(), placeholder: area().placeholder, tray: shown(pane().querySelector(".tray")), edge: getComputedStyle(area().form).borderTopColor, kept: area().value };
    pane().querySelector("form.team-reply").requestSubmit();
    await wait(() => pane().querySelector(".comment-note"));
    const server = await fetch("/api/items/" + id).then(r => r.json());
    const visitor = await fetch("/api/items/" + id, { credentials: "omit" }).then(r => r.text());
    const said = await fetch("/locales/" + document.documentElement.lang + ".json").then(r => r.json());
    return { teamOnly: said["item.teamOnly"], asReply, asNote, words: pane().querySelector(".comment-note .what")?.textContent, badge: pane().querySelector(".note-badge")?.textContent.trim(),
             tools: pane().querySelectorAll("[data-edit-note], [data-delete-note]").length,
             still: pane().querySelector("form.team-reply")?.classList.contains("noting"),
             comments: server.comments.length, count, countAfter: pane().querySelector(".card-top .count-chip, .count-chip")?.textContent,
             leaked: visitor.includes("Check the index") || !visitor.includes(id) };
  `);
  check(
    "a note is written in its own color, keeps what was typed, and stays out of the comments and of what a visitor is served",
    noted.asReply.button !== noted.asNote.button && noted.asReply.placeholder !== noted.asNote.placeholder && noted.asNote.tray === false &&
      noted.asReply.edge !== noted.asNote.edge && noted.asNote.kept === "Check the index before promising a date." &&
      noted.words === "Check the index before promising a date." && noted.badge === noted.teamOnly && noted.tools === 2 && noted.still === true &&
      noted.comments === 1 && noted.count === noted.countAfter && noted.leaked === false,
    JSON.stringify(noted),
  );
  await shoot("2b-note");

  const given = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const row = () => document.querySelector('[data-pick="' + CSS.escape(id) + '"] .rev-by');
    const trigger = () => document.querySelector("#assignee-select-trigger");
    // The list closes when the page moves, so the scroll is over before it opens.
    trigger().scrollIntoView({ block: "center" });
    await new Promise(r => setTimeout(r, 600));
    const choose = async (want) => {
      trigger().click();
      await wait(() => document.querySelector(".sel-list.open"));
      const options = [...document.querySelectorAll(".sel-list .sel-option")];
      if (!options.length) return ["the list did not open"];
      const said = options.map(o => o.textContent.trim());
      options.find(o => o.textContent.trim().startsWith(want)).click();
      return said;
    };
    const none = row()?.textContent ?? "";
    const said = await choose("ana");
    await wait(() => row()?.textContent === "ana");
    const ana = row()?.textContent;
    await wait(() => trigger()?.textContent.trim() === "ana");
    await choose("alex");
    await wait(() => row()?.classList.contains("me"));
    const me = row()?.textContent;
    const visitor = await fetch("/api/items/" + id, { credentials: "omit" }).then(r => r.text());
    const words = await fetch("/locales/" + document.documentElement.lang + ".json").then(r => r.json());
    return { you: words["item.you"], nobody: words["item.unassigned"], none, said, ana, me, trigger: trigger()?.textContent.trim(), leaked: visitor.includes("assignee") };
  `);
  check(
    "the assignee is chosen among who works on the project, and the row says who, or You",
    given.none === "" && given.said.join() === `${given.nobody},alex ${given.you},ana,olga` && given.ana === "ana" && given.me === given.you &&
      given.trigger === "alex" && given.leaked === false,
    JSON.stringify(given),
  );
  await shoot("2c-assignee");

  await goTo("/review?mode=all", ".rev-row");
  const own = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top)]; };
    const controls = [...document.querySelectorAll(".rev-filter .fb > *")].map(box);
    const search = box(document.querySelector(".rev-filter .search-box"));
    document.querySelector("[data-rmine]").click();
    await wait(() => new URLSearchParams(location.search).get("assignee") === "me" && document.querySelectorAll('[data-what="report"]').length === 1);
    const rows = [...document.querySelectorAll('[data-what="report"]')].map(r => r.dataset.pick);
    const on = document.querySelector("[data-rmine]").getAttribute("aria-checked");
    const results = document.querySelector(".fb-results").textContent;
    return { controls, search, rows, on, results };
  `);
  check(
    "Mine leaves only one's own, counted, and the controls fill the width of the search box",
    own.rows.length === 1 && own.rows[0] === before.id && own.on === "true" && /\b1\D*$/.test(own.results) &&
      own.controls.length === 5 && Math.min(...own.controls.map((c: number[]) => c[0]!)) === own.search[0] &&
      Math.max(...own.controls.map((c: number[]) => c[1]!)) === own.search[1] &&
      own.controls[2]![0] === own.search[0] && own.controls[2]![1] === own.search[1] && own.controls[3]![2] === own.controls[4]![2],
    JSON.stringify(own),
  );
  await waitFor(".rev-detail #status-select");

  // Its author takes the note back, and gives the report up.
  const takenBack = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    document.querySelector(".rev-detail [data-delete-note]").click();
    ${confirmYes}
    await wait(() => !document.querySelector(".rev-detail .comment-note"));
    const pick = document.querySelector("#assignee-select");
    pick.value = "0";
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(() => !document.querySelector(".rev-row.on .rev-by"));
    return { notes: document.querySelectorAll(".rev-detail .comment-note").length, by: document.querySelectorAll(".rev-row.on .rev-by").length };
  `);
  check("and both are taken back from the pane", takenBack.notes === 0 && takenBack.by === 0, JSON.stringify(takenBack));

  // Answering it is the last thing done to it here: the conversation closes with
  // the status — for the team 48 hours later —, so the reply and the edits come first.
  const statusChange = await evaluate(`
    const id = ${JSON.stringify(before.id)};
    const pick = document.querySelector(".rev-detail #status-select");
    pick.value = "closed";
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      const s = await fetch("/api/items/" + id).then(r => r.json());
      if (s.status === "closed") break;
    }
    const after = await fetch("/api/items/" + id).then(r => r.json());
    return { server: after.status, stillChosen: document.querySelector(".rev-row.on")?.dataset.pick === id };
  `);
  check(
    "changing the status from the pane reaches the server, and the row stays chosen",
    statusChange.server === "closed" && statusChange.stillChosen === true,
    JSON.stringify(statusChange),
  );

  const closedPane = await evaluate(`
    const pane = document.querySelector(".rev-detail");
    return { form: !!pane.querySelector("form.team-reply"), said: (pane.textContent ?? "").length > 0,
             until: !!pane.querySelector(".comment-window"), thread: pane.querySelectorAll(".comments .comment").length };
  `);
  check(
    "an answered report keeps its conversation and, for the team, its reply box with the time it lasts until",
    closedPane.form === true && closedPane.until === true && closedPane.thread === 1,
    JSON.stringify(closedPane),
  );

  // A half-written edit survives choosing the same row again: drawing the
  // pane anew on every click threw away whatever was being typed in it.
  const kept = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    document.querySelector(".rev-detail [data-rewrite]").click();
    await wait(() => document.querySelector(".rev-detail form.rewrite"));
    document.querySelector(".rev-detail form.rewrite input[name=title]").value = "half written";
    document.querySelector(".rev-row.on").click();
    await new Promise(r => setTimeout(r, 800));
    const box = document.querySelector(".rev-detail form.rewrite input[name=title]");
    const typed = box?.value ?? "";
    document.querySelector(".rev-detail [data-rewrite-cancel]")?.click();
    return { typed };
  `);
  check("a half-written edit survives choosing the same row again", kept.typed === "half written", JSON.stringify(kept));

  // 5. A filter, and deleting a report from the pane.
  await goTo("/review?mode=all&moderation=rejected", ".rev-row");
  const rejected = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const rows = [...document.querySelectorAll('[data-what="report"]')];
    const id = rows[0]?.dataset.pick ?? "";
    const titles = rows.map(r => r.querySelector(".rev-t").textContent.trim());
    await wait(() => document.querySelector(".rev-detail [data-delete-item]"));
    document.querySelector(".rev-detail [data-delete-item]").click();
    ${confirmYes}
    await wait(() => !document.querySelector('[data-pick="' + id + '"]'));
    const server = await fetch("/api/items/" + id);
    return { titles, left: document.querySelectorAll('[data-what="report"]').length, status: server.status };
  `);
  check(
    "the moderation filter narrows the archive, and a report deleted from the pane leaves the list and the server",
    JSON.stringify(rejected.titles) === '["The page is broken"]' && rejected.left === 0 && rejected.status === 404,
    JSON.stringify(rejected),
  );

  // 6. Deciding what waits, from the pane and from the keyboard: the row goes,
  //    and the tab and the bar count one less each time.
  await goTo("/review?mode=pending", ".rev-row");
  const decided = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const first = document.querySelector('[data-what="report"]');
    first.click();
    await wait(() => document.querySelector(".rev-detail [data-moderate='published']"));
    const rows = document.querySelectorAll("[data-pick]").length;
    document.querySelector(".rev-detail [data-moderate='published']").click();
    await wait(() => document.querySelectorAll("[data-pick]").length === rows - 1);
    return { before: rows, after: document.querySelectorAll("[data-pick]").length };
  `);
  const afterOne = await waiting();
  check(
    "approving from the pane takes the row off, and the bar counts one less",
    decided.after === decided.before - 1 && afterOne === decided.after,
    JSON.stringify({ ...decided, bar: afterOne }),
  );

  await evaluate(`document.querySelector('[data-what="comment"]')?.click()`);
  await sleep(500);
  const beforeKey = await evaluate(`return document.querySelectorAll("[data-pick]").length`);
  await key("p", "KeyP", 80, "p");
  await sleep(1200);
  const afterKey = await evaluate(`return document.querySelectorAll("[data-pick]").length`);
  const barAfterKey = await waiting();
  check(
    "and a waiting message approved with P goes the same way",
    afterKey === beforeKey - 1 && barAfterKey === afterKey,
    JSON.stringify({ beforeKey, afterKey, bar: barAfterKey }),
  );

  // 7. The collaborator: Atlas and only Atlas, working on reports but not
  //    deleting them — that is the owners' and the administrator's.
  await signIn("ana");

  // From inside the panel the icon answers: the reports are the team's daily
  // work and the panel is where the team is. And the same icon takes them back.
  const fromPanel = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const pill = document.querySelector("body > nav [data-review]");
    const live = !!pill && !pill.classList.contains("cannot") && pill.getAttribute("aria-disabled") !== "true";
    pill?.click();
    await wait(() => location.pathname === "/review" && document.querySelector(".rev-list, .rev-empty"));
    const there = location.pathname;
    document.querySelector("body > nav [data-review]")?.click();
    await wait(() => location.pathname === "/panel");
    return { live, there, back: location.pathname };
  `);
  check(
    "from inside the panel the Reports icon answers, and takes the team back to the panel",
    fromPanel.live === true && fromPanel.there === "/review" && fromPanel.back === "/panel",
    JSON.stringify(fromPanel),
  );
  await goTo("/review?mode=all", ".rev-row");
  const ana = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const api = await fetch("/api/reports?limit=200").then(r => r.json());
    const boards = [...new Set((api.items ?? []).map(r => r.board?.repo))];
    // The first report with a conversation, so the tools on its messages
    // are counted against something rather than against nothing.
    const rows = [...document.querySelectorAll('[data-what="report"]')];
    let comments = 0;
    for (const row of rows.slice(0, 15)) {
      row.click();
      await wait(() => document.querySelector(".rev-detail [data-rewrite]"));
      await new Promise(r => setTimeout(r, 300));
      comments = document.querySelectorAll(".rev-detail .comments .comment").length;
      if (comments > 0) break;
    }
    return {
      boards,
      rows: rows.length,
      server: (api.items ?? []).length,
      edit: !!document.querySelector(".rev-detail [data-rewrite]"),
      status: !!document.querySelector(".rev-detail #status-select"),
      bin: !!document.querySelector(".rev-detail [data-delete-item]"),
      comments,
      commentBins: document.querySelectorAll(".rev-detail [data-delete-comment]").length,
      commentPencils: document.querySelectorAll(".rev-detail [data-edit-comment]").length,
    };
  `);
  check(
    "a collaborator's archive is their repository's reports, worked on in the pane",
    JSON.stringify(ana.boards) === '["atlas"]' && ana.rows === ana.server && ana.edit && ana.status,
    JSON.stringify(ana),
  );
  check(
    "without the report's bin, which is the owners' and the administrator's, but with the pencil and the bin on every message",
    ana.bin === false && ana.comments > 0 && ana.commentBins === ana.comments && ana.commentPencils === ana.comments,
    JSON.stringify(ana),
  );

  // 8. The owner: both repositories, and the bin.
  await signIn("olga");
  await goTo("/review?mode=all", ".rev-row");
  const olga = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const api = await fetch("/api/reports?limit=200").then(r => r.json());
    document.querySelector('[data-what="report"]').click();
    await wait(() => document.querySelector(".rev-detail [data-rewrite]"));
    return {
      boards: [...new Set((api.items ?? []).map(r => r.board?.repo))].sort(),
      bin: !!document.querySelector(".rev-detail [data-delete-item]"),
    };
  `);
  check(
    "an owner's archive is the whole organisation, with the bin",
    JSON.stringify(olga.boards) === '["atlas","orbit"]' && olga.bin === true,
    JSON.stringify(olga),
  );

  // An owner deletes the organisation's repositories, and does not end the
  // organisation: the bin on every repository row, none for the whole.
  await goTo("/panel/acme/settings", "form.org-settings");
  const orgBin = await evaluate(`return !!document.querySelector("[data-delete-org]")`);
  await goTo("/panel/acme", ".repositories");
  const owns = await evaluate(`return {
    repoBins: document.querySelectorAll("[data-delete-repo]").length,
    repos: document.querySelectorAll('a[href^="/panel/acme/repos/"]').length,
  }`);
  const ownsRepo = await evaluate(`return !!document.querySelector("[data-delete-repo], .settings-danger")`);
  check(
    "an owner may delete the organisation's repositories, and may not end the organisation",
    owns.repoBins === 2 && orgBin === false && ownsRepo === true,
    JSON.stringify({ owns, orgBin, ownsRepo }),
  );

  // 8b. A repository's icon, chosen in its settings: a real picture handed to
  //     the file input as somebody choosing one would, scaled down on the way,
  //     and then on the organisation's public page and the front page — and
  //     taken off again, back to the initials.
  await signIn("alex");
  await goTo("/panel/acme/repos/atlas/settings", "form.repo-settings");
  const chosen = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 300;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1e88e5"; ctx.fillRect(0, 0, 300, 300);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(90, 90, 120, 120);
    const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
    const input = document.querySelector("form.repo-settings [data-icon-file]");
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "atlas.png", { type: "image/png" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(() => document.querySelector(".icon-preview img"));
    const value = document.querySelector('form.repo-settings input[name="icon"]').value;
    const img = new Image(); img.src = value; await img.decode();
    return { preview: !!document.querySelector(".icon-preview img"), clear: !document.querySelector("[data-clear-icon]").hidden,
             side: Math.max(img.naturalWidth, img.naturalHeight), bytes: value.length, isImage: value.startsWith("data:image/") };
  `);
  check(
    "a repository's icon is chosen in its settings, scaled to 128px on the way",
    chosen.preview && chosen.clear && chosen.isImage && chosen.side === 128 && chosen.bytes <= 24 * 1024,
    JSON.stringify(chosen),
  );
  await evaluate(`document.querySelector("form.repo-settings").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }))`);
  await sleep(1200);
  await goTo("/acme", ".cards");
  const onOrg = await evaluate(`return [...document.querySelectorAll(".cards .card")].find(c => c.textContent.includes("Atlas"))?.querySelector(".card-mark img") ? true : false`);
  await goTo("/", ".lp");
  const onFront = await evaluate(`return [...document.querySelectorAll(".lp-covers a")].find(c => c.textContent.includes("Atlas"))?.querySelector(".lp-mark img") ? true : false`);
  check("and it is on the organisation's public page and on the front page", onOrg === true && onFront === true, JSON.stringify({ onOrg, onFront }));

  await goTo("/panel/acme/repos/atlas/settings", "form.repo-settings");
  await evaluate(`
    document.querySelector("[data-clear-icon]").click();
    document.querySelector("form.repo-settings").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);
  await sleep(1200);
  await goTo("/acme", ".cards");
  const back = await evaluate(`
    const card = [...document.querySelectorAll(".cards .card")].find(c => c.textContent.includes("Atlas"));
    return { img: !!card?.querySelector(".card-mark img"), initials: card?.querySelector(".card-mark")?.textContent?.trim() ?? "" };
  `);
  check("taken off, the repository shows its initials again", back.img === false && back.initials.length > 0, JSON.stringify(back));

  // 8c. The same for an organisation, from its settings: beside its name on
  //     its public page and in the panel's list — and taken off again.
  await goTo("/panel/acme/settings", "form.org-settings");
  const orgChosen = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#43a047"; ctx.fillRect(0, 0, 256, 256);
    const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
    const form = document.querySelector("form.org-settings");
    const input = form.querySelector("[data-icon-file]");
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "acme.png", { type: "image/png" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(() => form.querySelector(".icon-preview img"));
    const value = form.querySelector('input[name="icon"]').value;
    return { preview: !!form.querySelector(".icon-preview img"), isImage: value.startsWith("data:image/") };
  `);
  if (SHOTS) { await evaluate(`document.querySelector("form.org-settings").scrollIntoView({ block: "center" })`); await sleep(400); }
  await shoot("org-icon-settings");
  check("an organisation's icon is chosen in its settings", orgChosen.preview && orgChosen.isImage, JSON.stringify(orgChosen));
  await evaluate(`document.querySelector("form.org-settings").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }))`);
  await sleep(1200);
  await goTo("/acme", ".page-head");
  const orgHead = await evaluate(`
    const img = document.querySelector(".page-head .head-mark img");
    const box = img?.getBoundingClientRect();
    return { img: !!img, w: Math.round(box?.width ?? 0) };
  `);
  if (SHOTS) await sleep(900);
  await shoot("org-icon-public-page");
  await goTo("/panel/organizations", "[data-org]");
  if (SHOTS) await sleep(900);
  await shoot("org-icon-panel-list");
  const orgRow = await evaluate(`return !!document.querySelector('[data-org="acme"] .org-sheet-mark img')`);
  check(
    "and it is beside its name on its public page and in the panel's list",
    orgHead.img === true && orgHead.w > 40 && orgRow === true,
    JSON.stringify({ orgHead, orgRow }),
  );
  await goTo("/panel/acme/settings", "form.org-settings");
  await evaluate(`
    const form = document.querySelector("form.org-settings");
    form.querySelector("[data-clear-icon]").click();
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);
  await sleep(1200);
  await goTo("/acme", ".page-head");
  const orgBack = await evaluate(`return { mark: !!document.querySelector(".page-head .head-mark"), title: document.querySelector(".page-head h1")?.textContent?.trim() }`);
  check("taken off, the organisation's page is its name alone again", orgBack.mark === false && orgBack.title === "Acme", JSON.stringify(orgBack));

  // 9. The public page of a board: lanes, open first, each bounded and opening whole
  //    in a dialog, closed on request, all of it in the address. The numbers are the
  //    server's at this point of the walk — earlier steps closed one report and
  //    published another — and the open side has to run past one lane's rows, or
  //    the dialog would not be exercised.
  await goTo("/acme/atlas", ".bd-row, .bd-quiet, .bd-empty");
  const server = await evaluate(`
    // One request: the counts the page itself is built from, so the check asks as little of the server as the page does.
    const c = (await fetch("/api/orgs/acme/repos/atlas/items?limit=1&state=open").then(r => r.json())).counts;
    return { open: c.open, closed: c.closed, ideas: c.open_idea, bugs: c.open_bug };
  `);
  // A problem starts with how much it has been talked about: the number its own page counts.
  const talk = await evaluate(`
    // One report, one request: this journey already asks close to all a visitor may in a minute.
    const r = document.querySelector('[data-bd-lane="bug"] .bd-row');
    return {
      row: Number(r.querySelector(".score.talk .count")?.textContent.replace(/\\D/g, "") || -1),
      page: (await fetch("/api/items/" + r.getAttribute("href").slice(3)).then((x) => x.json())).comments.length,
      named: !!r.querySelector(".score.talk")?.getAttribute("aria-label"),
    };
  `);
  check(
    "a problem on the board starts with its comments, as many as its page has",
    talk.page > 0 && talk.row === talk.page && talk.named,
    JSON.stringify(talk),
  );
  const wait = `const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };`;
  const closedWords = await evaluate(`
    const words = await fetch("/locales/" + document.documentElement.lang + ".json").then(r => r.json());
    return ["status.done", "status.declined", "status.closed"].map(k => words[k]);
  `);
  const openSide = await evaluate(`
    ${wait}
    const tile = (s) => Number(document.querySelector('[data-tile="' + s + '"] .bd-tile-n')?.textContent.replace(/\D/g, "") ?? -1);
    const lane = (k) => document.querySelector('[data-bd-lane="' + k + '"]');
    const pill = (k) => Number(lane(k)?.querySelector(".bd-pill-n")?.textContent.replace(/\D/g, "") ?? -1);
    const rows = (k) => lane(k)?.querySelectorAll(".bd-row").length ?? -1;
    const before = { on: document.querySelector('[data-bd-state][aria-pressed="true"]')?.dataset.bdState, open: tile("open"), closed: tile("closed"),
                     ideas: pill("idea"), bugs: pill("bug"), ideaRows: rows("idea"), bugRows: rows("bug"),
                     more: !!lane("bug")?.querySelector("[data-bd-open]") };
    lane("bug").querySelector("[data-bd-open]")?.click();
    await wait(() => document.querySelector("#bd-modal")?.open && document.querySelectorAll("#bd-modal .item").length > 0);
    const first = document.querySelectorAll("#bd-modal .item").length;
    const loadMore = document.querySelector("[data-bd-load]");
    loadMore?.click();
    await wait(() => document.querySelectorAll("#bd-modal .item").length > first);
    return { ...before, dialogFirst: first, dialogAfter: document.querySelectorAll("#bd-modal .item").length,
             dialogCount: Number(document.querySelector("[data-bd-count]")?.textContent.replace(/\D/g, "") ?? -1),
             states: [...document.querySelectorAll("#bd-modal .item .status")].map(e => e.textContent.trim()) };
  `);
  check(
    "a board opens on what is open, as lanes that each hold their first rows, and says how much each has",
    server.open > 20 && openSide.on === "open" && openSide.open === server.open && openSide.closed === server.closed &&
      openSide.ideas === server.ideas && openSide.bugs === server.bugs && openSide.ideas + openSide.bugs === server.open &&
      openSide.ideaRows <= 6 && openSide.bugRows <= 6 && openSide.more === true,
    JSON.stringify({ server, ...openSide, states: openSide.states.length }),
  );
  check(
    "and show more opens the lane whole in a dialog, a page at a time, holding only what is open",
    openSide.dialogCount === server.bugs && openSide.dialogFirst > 0 && openSide.dialogFirst <= 12 &&
      openSide.dialogAfter > openSide.dialogFirst && openSide.dialogAfter <= server.bugs &&
      !openSide.states.some((w: string) => closedWords.includes(w)),
    JSON.stringify({ ...openSide, states: openSide.states.length }),
  );
  await evaluate(`document.querySelector("[data-bd-close]").click();`);

  const closedSide = await evaluate(`
    ${wait}
    document.querySelector('[data-bd-state="closed"]').click();
    await wait(() => document.querySelector('[data-bd-state="closed"][aria-pressed="true"]'));
    await wait(() => document.querySelector('[data-bd-lane="done"]'));
    const lanes = [...document.querySelectorAll("[data-bd-lane]")];
    return { address: location.search, lanes: lanes.map(l => l.dataset.bdLane),
             total: lanes.reduce((n, l) => n + Number(l.querySelector(".bd-pill-n").textContent.replace(/\D/g, "")), 0),
             states: [...document.querySelectorAll(".bd-row .status")].map(e => e.textContent.trim()) };
  `);
  check(
    "closed is one click away, in the address, as done and not done, and holds only what has an answer",
    closedSide.address.includes("state=closed") && closedSide.lanes.join() === "done,undone" && closedSide.total === server.closed &&
      closedSide.states.every((w: string) => closedWords.includes(w)),
    JSON.stringify({ ...closedSide, states: [...new Set(closedSide.states)] }),
  );

  await page.send("Page.reload");
  await waitFor(".bd-row, .bd-quiet, .bd-empty");
  const reloaded = await evaluate(`return { on: document.querySelector("[data-bd-state][aria-pressed='true']")?.dataset.bdState, lanes: document.querySelectorAll("[data-bd-lane]").length }`);
  check("and a reload lands on the same side", reloaded.on === "closed" && reloaded.lanes === 2, JSON.stringify(reloaded));

  const nothing = await evaluate(`
    ${wait}
    const words = await fetch("/locales/" + document.documentElement.lang + ".json").then(r => r.json());
    const box = document.querySelector("[data-bd-search]");
    box.value = "zzzz-nothing-says-this";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(() => new URLSearchParams(location.search).get("q") && document.querySelector(".bd-empty"));
    return { said: document.querySelector(".bd-empty")?.textContent ?? "", expected: words["review.nothingMatches"],
             chip: !!document.querySelector("[data-fb-undo='q']"), clear: !!document.querySelector("[data-fb-clear]") };
  `);
  check("a search that finds nothing says so, not that the board is empty, and can be undone", nothing.said.includes(nothing.expected) && nothing.chip && nothing.clear, JSON.stringify(nothing));

  await goTo("/acme/orbit", ".bd-row, .bd-quiet, .bd-empty");
  const nextBoard = await evaluate(`return { on: document.querySelector("[data-bd-state][aria-pressed='true']")?.dataset.bdState, q: document.querySelector("[data-bd-search]")?.value ?? "", address: location.search }`);
  check("another board starts afresh, not with the last one's filters", nextBoard.on === "open" && nextBoard.q === "" && nextBoard.address === "", JSON.stringify(nextBoard));

  // 11. Last, because it turns reports down. Marking one as spam asks the
  //     administrator for the word that gave it away: leaving the question leaves
  //     the report, the letters behind it decide nothing, and the word reaches the
  //     server's list. Rejecting asks nothing, and an owner is never asked.
  const enter = async (k: string, code: string, vk: number, text?: string) => {
    await page.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
  };
  const queue = () => evaluate(`return { rows: document.querySelectorAll("[data-pick]").length, dialog: !!document.querySelector("#spam-dialog[open]"), focus: document.activeElement?.id ?? "", word: document.querySelector("#spam-word")?.value ?? "" }`);
  await signIn("alex");
  // A form in a dialog that the server refuses keeps the dialog, with the
  // reason in it and what was typed still there.
  await goTo("/panel/acme", "[data-add-repo]");
  await evaluate(`document.querySelector("[data-add-repo]").click()`);
  await waitFor("#repo-modal[open]");
  await evaluate(`
    const form = document.querySelector("#repo-modal form");
    for (const [name, value] of [["name", "Atlas again"], ["slug", "atlas"]]) {
      const input = form.querySelector('[name="' + name + '"]');
      input.value = value; input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    form.querySelector('[type="submit"]').click();
  `);
  await sleep(1500);
  const refused = await evaluate(`
    const d = document.querySelector("#repo-modal"), line = d?.querySelector(".form-error");
    return { open: !!d?.open, error: line && !line.hidden ? line.textContent : "", name: d?.querySelector('[name="name"]')?.value ?? "" };
  `);
  check("a refused new project keeps its dialog and says why", refused.open && refused.error !== "" && refused.name === "Atlas again", JSON.stringify(refused));
  await goTo("/review?mode=pending", ".rev-row");
  await evaluate(`document.querySelector('[data-what="report"]').click()`);
  await waitFor(".rev-detail [data-moderate='spam']");
  // A note half written is still there, and still a note, after the report is
  // given to somebody.
  const note = await evaluate(`
    const wait = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise(r => setTimeout(r, 100)); };
    document.querySelector('.rev-detail [data-write="note"]').click();
    document.querySelector("#team-reply-body").value = "half a note";
    const select = document.querySelector(".rev-detail #assignee-select");
    const old = document.querySelector("#team-reply-body");
    select.value = select.options[1].value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(() => !old.isConnected && document.querySelector("#team-reply-body"));
    await new Promise(r => setTimeout(r, 300));
    const box = document.querySelector("#team-reply-body");
    const got = { redrawn: !old.isConnected, text: box.value, noting: box.form.classList.contains("noting") };
    box.value = "";
    return got;
  `);
  check("giving a report to somebody keeps the note being written, as a note", note.redrawn && note.text === "half a note" && note.noting, JSON.stringify(note));
  await sleep(300);
  const antes = await queue();
  await enter("s", "KeyS", 83, "s");
  await sleep(400);
  const preguntado = await queue();
  await evaluate(`document.querySelector("#spam-dialog header [data-close]").focus()`);
  await enter("r", "KeyR", 82, "r");
  await sleep(400);
  const detras = await queue();
  await enter("Escape", "Escape", 27);
  await sleep(400);
  const dejado = await queue();
  check(
    "S asks for the word with the cursor in it, no letter decides behind the question, and leaving it leaves the report",
    preguntado.dialog && preguntado.focus === "spam-word" && preguntado.word === "" && detras.dialog && detras.rows === antes.rows && !dejado.dialog && dejado.rows === antes.rows,
    JSON.stringify({ antes, preguntado, detras, dejado }),
  );
  await evaluate(`document.querySelector(".rev-detail [data-moderate='spam']").click()`);
  await waitFor("#spam-dialog[open]");
  await evaluate(`document.querySelector("#spam-word").value = "Zzgiveaway"`);
  await enter("Enter", "Enter", 13, "\r");
  const palabra = await evaluate(`
    for (let i = 0; i < 50 && document.querySelectorAll("[data-pick]").length === ${antes.rows}; i++) await new Promise(r => setTimeout(r, 100));
    const listed = await fetch("/api/antiabuse").then(r => r.json());
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/antiabuse/words", { method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: JSON.stringify({ words: [] }) });
    return { rows: document.querySelectorAll("[data-pick]").length, dialog: !!document.querySelector("#spam-dialog"), listed: listed.words.map(w => w.word) };
  `);
  check(
    "Enter marks it as spam and the word is on the server's list",
    palabra.rows === antes.rows - 1 && !palabra.dialog && JSON.stringify(palabra.listed) === '["Zzgiveaway"]',
    JSON.stringify(palabra),
  );
  const rechazado = await evaluate(`
    document.querySelector('[data-what="report"]')?.click();
    for (let i = 0; i < 50 && !document.querySelector(".rev-detail [data-moderate='rejected']"); i++) await new Promise(r => setTimeout(r, 100));
    const n = document.querySelectorAll("[data-pick]").length;
    const button = document.querySelector(".rev-detail [data-moderate='rejected']");
    if (!button) return { some: false };
    button.click();
    let asked = false;
    for (let i = 0; i < 50 && document.querySelectorAll("[data-pick]").length === n; i++) { asked ||= !!document.querySelector("#spam-dialog"); await new Promise(r => setTimeout(r, 100)); }
    return { some: true, asked, gone: document.querySelectorAll("[data-pick]").length === n - 1 };
  `);
  check("rejecting asks nothing", rechazado.some && !rechazado.asked && rechazado.gone, JSON.stringify(rechazado));
  await signIn("olga");
  await goTo("/review?mode=all&moderation=rejected", ".rev-row, .rev-empty, .empty");
  const sinPregunta = await evaluate(`
    document.querySelector('[data-what="report"]')?.click();
    for (let i = 0; i < 50 && !document.querySelector(".rev-detail [data-moderate='spam']"); i++) await new Promise(r => setTimeout(r, 100));
    const id = document.querySelector(".rev-row.on")?.dataset.pick;
    document.querySelector(".rev-detail [data-moderate='spam']")?.click();
    let asked = false, state = "";
    for (let i = 0; i < 30 && state !== "spam"; i++) {
      asked ||= !!document.querySelector("#spam-dialog");
      state = (await fetch("/api/items/" + id).then(r => r.json())).moderation;
      await new Promise(r => setTimeout(r, 100));
    }
    return { id, asked, state };
  `);
  check("an owner, whose list it is not, marks as spam without being asked", !sinPregunta.asked && sinPregunta.state === "spam", JSON.stringify(sinPregunta));

  // The walk has spent the requests one address has in a minute: a new one starts here.
  await sleep(61_000);
  // The search is reached with Ctrl+K and not with "/", and the legend under the
  // list says so.
  await signIn("alex");
  await goTo("/review?mode=all", ".rev-row");
  const buscar = await evaluate(`
    document.activeElement?.blur();
    const foot = document.querySelector(".rev-foot")?.textContent ?? "";
    return { foot };
  `);
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "/", code: "Slash", windowsVirtualKeyCode: 191, text: "/" });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "/", code: "Slash", windowsVirtualKeyCode: 191 });
  await sleep(150);
  const afterSlash = await evaluate(`return document.activeElement?.type === "search"`);
  for (const type of ["rawKeyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", { type, modifiers: 2, key: "k", code: "KeyK", windowsVirtualKeyCode: 75 });
  }
  await sleep(150);
  const afterCtrlK = await evaluate(`return document.activeElement?.type === "search" && !!document.activeElement.closest(".search-box")`);
  check(
    "Ctrl+K reaches the search of the reports screen, \"/\" no longer does, and the legend teaches Ctrl K",
    afterCtrlK === true && afterSlash === false && /Ctrl|⌘/.test(buscar.foot) && !buscar.foot.includes("/"),
    JSON.stringify({ afterCtrlK, afterSlash, foot: buscar.foot.replace(/\s+/g, " ").trim() }),
  );

  // What the team closed stays where people look, and says what it decided: the
  // closed tab shows a "no" apart from a delivered one (a dashed edge and a hollow
  // dot, not only a colour), and the suggestions under a new title carry the same
  // chip with the line that says a closed report takes no more votes.
  // The review pane's walk above spends most of the server's per-address allowance, so
  // this waits for some of it back: a page that is refused reads as a failure of what
  // it shows, which it is not.
  await sleep(45_000);
  await goTo("/acme/atlas?state=closed", ".bd-row, .bd-quiet, .bd-empty, .rev-row");
  const cerrados = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    await wait(() => document.querySelector(".status-declined"));
    // What was done is longer than a lane shows, so it is read whole in its dialog.
    document.querySelector('[data-bd-open="done"]')?.click();
    await wait(() => document.querySelectorAll("#bd-modal .item").length > 0);
    const look = (sel) => { const e = document.querySelector(sel); if (!e) return null; const c = getComputedStyle(e); return { border: c.borderTopStyle, color: c.color, text: e.textContent.trim() }; };
    const seen = { declined: look(".status-declined"), fixed: look("#bd-modal .status-closed"), shipped: look("#bd-modal .status-done") };
    document.querySelector("[data-bd-close]")?.click();
    return seen;
  `);
  check(
    "a closed report the team declined is kept in the closed tab, drawn apart from a delivered one",
    cerrados.declined?.border === "dashed" &&
      cerrados.shipped?.border === "solid" && cerrados.fixed?.border === "solid" &&
      cerrados.fixed?.color === cerrados.shipped?.color && cerrados.declined?.color !== cerrados.shipped?.color,
    JSON.stringify(cerrados),
  );
  // And the closed tab can be narrowed to what was done or what was not, the numbers
  // on the switches being what the list then holds, in the address and cleared by
  // choosing All.
  const resultado = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const count = (v) => Number(document.querySelector('.fb-opt[data-fb-group="outcome"][data-fb-value="' + v + '"] b')?.textContent.replace(/\D/g, "") ?? "-1");
    const rows = () => document.querySelectorAll(".bd-row").length;
    const pressed = (v) => document.querySelector('.fb-opt[data-fb-group="outcome"][data-fb-value="' + v + '"]')?.getAttribute("aria-checked");
    const out = { done: count("done"), undone: count("undone") };
    // The choice is made the way a person makes it: open the menu, press the option.
    const choose = (v) => { document.querySelector('.fb-btn[data-fb-toggle]').click(); document.querySelector('.fb-opt[data-fb-group="outcome"][data-fb-value="' + v + '"]').click(); };
    choose("undone");
    await wait(() => pressed("undone") === "true");
    await wait(() => document.querySelectorAll("[data-bd-lane]").length === 1);
    out.undoneLane = document.querySelectorAll("[data-bd-lane]").length;
    out.undoneTotal = Number(document.querySelector("[data-bd-lane] .bd-pill-n").textContent.replace(/\D/g, ""));
    out.onlyNo = [...document.querySelectorAll(".bd-row .status")].every(e => e.classList.contains("status-declined"));
    out.address = location.search;
    choose("");
    await wait(() => pressed("undone") === "false");
    await wait(() => document.querySelectorAll("[data-bd-lane]").length === 2);
    out.bothAgain = document.querySelectorAll("[data-bd-lane]").length;
    out.cleared = !location.search.includes("outcome");
    return out;
  `);
  check(
    "the closed tab narrows to what was done or not done, the counts are what the list holds, and All clears it",
    resultado.undone > 0 && resultado.done > 0 && resultado.undoneLane === 1 && resultado.undoneTotal === resultado.undone && resultado.onlyNo === true &&
      resultado.address.includes("outcome=undone") && resultado.bothAgain === 2 && resultado.cleared === true,
    JSON.stringify(resultado),
  );
  // Open and closed on the archive: what a switch says is what pressing it draws,
  // and the rows are the ones the server counts as that side.
  // The pass up to here is close to the server's 240 requests a minute, and this
  // part asks for a few dozen more; a minute's wait is cheaper than a second pass.
  // The walk has spent the requests one address has in a minute: a new one starts here.
  await sleep(61_000);
  await goTo("/review?mode=all", ".rev-row");
  const sides = await evaluate(`
    const wait = async (test) => { for (let i = 0; i < 60 && !test(); i++) await new Promise(r => setTimeout(r, 100)); };
    const chip = (sel) => Number(document.querySelector(sel + " .count-chip, " + sel + " .fb-opt-n")?.textContent.replace(/\\D/g, "") ?? NaN);
    const ids = async () => {
      for (let i = 0; i < 5; i++) {
        const more = document.querySelector(".rev-list [data-more]");
        if (!more) break;
        more.click();
        await new Promise(r => setTimeout(r, 500));
      }
      return [...document.querySelectorAll('[data-what="report"]')].map(r => r.dataset.pick).sort();
    };
    // The screen being left is still in the document while the next one loads, so it
    // is marked first and the wait is for the mark to go and rows to be there.
    const press = async (sel) => {
      document.getElementById("app").firstElementChild.setAttribute("data-leaving", "1");
      // An option of the menu is pressed the way a person does it: the menu is opened first.
      if (sel.includes(".fb-opt")) document.querySelector(".rev-filter [data-fb-filters]")?.click();
      document.querySelector(sel)?.click();
      // The filters menu is staged: what is chosen in it is applied together, with its button.
      if (sel.includes(".fb-opt")) document.querySelector(".rev-filter [data-fb-apply]")?.click();
      await wait(() => !document.querySelector("[data-leaving]") && document.querySelector(".rev-row, .rev-empty"));
      await new Promise(r => setTimeout(r, 300));
    };
    const fromServer = async (query) => {
      const resp = await fetch("/api/reports?limit=200&" + query);
      const r = await resp.json();
      if (!r.items) return ["HTTP " + resp.status + " " + JSON.stringify(r)];
      return r.items.map(i => i.public_id).sort();
    };
    const out = {};
    out.everyChip = chip('[data-rstate=""]');
    for (const [name, sel, mark, query] of [
      ["open", '[data-rstate="open"]', "state=open", "state=open"],
      ["closed", '[data-rstate="closed"]', "state=closed", "state=closed"],
    ]) {
      const n = chip(sel);
      await press(sel);
      const rows = await ids();
      const theirs = await fromServer(query);
      out[name] = { chip: n, rows: rows.length, same: JSON.stringify(rows) === JSON.stringify(theirs), server: theirs.length > 3 ? theirs.length : theirs, address: location.search };
    }
    // Under closed: the two outcomes, each as many as it draws.
    for (const [name, sel, query] of [
      ["done", '.fb-opt[data-fb-group="outcome"][data-fb-value="done"]', "state=closed&outcome=done"],
      ["undone", '.fb-opt[data-fb-group="outcome"][data-fb-value="undone"]', "state=closed&outcome=undone"],
    ]) {
      const n = chip(sel);
      await press(sel);
      const rows = await ids();
      const theirs = await fromServer(query);
      out[name] = { chip: n, rows: rows.length, same: JSON.stringify(rows) === JSON.stringify(theirs), server: theirs.length > 3 ? theirs.length : theirs, address: location.search };
    }
    out.outcomeIsOn = document.querySelector('.fb-opt[data-fb-group="outcome"][data-fb-value="undone"]')?.getAttribute("aria-checked");
    // Choosing All shows both closed sides again.
    await press('.fb-opt[data-fb-group="outcome"][data-fb-value=""]');
    out.bothAgain = (await ids()).length === out.closed.rows && !location.search.includes("outcome");
    // Leaving the closed side takes the outcome row with it; "All" takes the filter off.
    await press('[data-rstate="open"]');
    out.outcomesGone = document.querySelector('.fb-opt[data-fb-group="outcome"]') === null;
    await press('[data-rstate=""]');
    out.everyRows = (await ids()).length;
    return out;
  `);
  check(
    "open and closed on the archive: each switch says what it draws, the rows are the server's, and the outcomes sit under closed",
    sides.open?.chip > 0 && sides.closed?.chip > 0 &&
      sides.open.chip === sides.open.rows && sides.closed.chip === sides.closed.rows &&
      sides.open.same === true && sides.closed.same === true &&
      sides.done.chip === sides.done.rows && sides.undone.chip === sides.undone.rows &&
      sides.done.same === true && sides.undone.same === true &&
      sides.done.chip + sides.undone.chip === sides.closed.chip &&
      sides.outcomeIsOn === "true" && sides.bothAgain === true && sides.outcomesGone === true &&
      sides.everyRows === sides.everyChip,
    JSON.stringify(sides),
  );
  // What the screen says about how many is what it draws. "No team reply" is read as what is still open,
  // so the tab that is on, the count and the rows have to agree on that side, as the numbers once did not.
  const unansweredView = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 60 && !f(); i++) await new Promise(r => setTimeout(r, 100)); };
    document.getElementById("app").firstElementChild.setAttribute("data-leaving", "1");
    document.querySelector("[data-rreply]").click();
    await wait(() => !document.querySelector("[data-leaving]") && document.querySelector(".rev-row, .rev-empty"));
    await new Promise(r => setTimeout(r, 300));
    for (let i = 0; i < 6; i++) { const more = document.querySelector(".rev-list [data-more]"); if (!more) break; more.click(); await new Promise(r => setTimeout(r, 500)); }
    const said = Number((document.querySelector(".fb-results")?.textContent ?? "").replace(/\\D/g, ""));
    const rows = document.querySelectorAll('[data-what="report"]').length;
    const tab = document.querySelector(".rev-sides .tab.on")?.getAttribute("data-rstate");
    const live = document.querySelector(".fb-results")?.getAttribute("aria-live");
    // Put it back: the toggle off again.
    document.getElementById("app").firstElementChild.setAttribute("data-leaving", "1");
    document.querySelector("[data-rreply]").click();
    await wait(() => !document.querySelector("[data-leaving]") && document.querySelector(".rev-row, .rev-empty"));
    return { said, rows, tab, live, pressed: document.querySelector("[data-rreply]")?.getAttribute("aria-checked") };
  `);
  check(
    "the count says how many the list holds, on the side the rows are really of, and is announced",
    unansweredView.said === unansweredView.rows && unansweredView.said > 0 && unansweredView.tab === "open" &&
      unansweredView.live === "polite" && unansweredView.pressed === "false",
    JSON.stringify(unansweredView),
  );
  await shoot("review-sides");
  await goTo("/review?mode=all&state=closed&outcome=done", ".rev-row");
  await shoot("review-closed");
  // English proves nothing about fit: the longest word of the twenty catalogues goes
  // into each segment, and none may be cut short. The words are put back after.
  const fit = await evaluate(`
    const langs = "ar bn de el en es fa fr hi id it ja ko nl pl pt ru tr ur zh".split(" ");
    const dicts = await Promise.all(langs.map(l => fetch("/locales/" + l + ".json").then(r => r.json())));
    const longest = (key) => dicts.map(d => d[key] ?? "").sort((a, b) => b.length - a.length)[0];
    const wanted = { "": "board.all", open: "board.open", closed: "board.closed" };
    const cut = [];
    const kept = [];
    for (const [value, key] of Object.entries(wanted)) {
      const btn = document.querySelector('[data-rstate="' + value + '"]');
      const name = btn?.querySelector(".rev-side-name");
      if (!name) { cut.push("missing " + value); continue; }
      kept.push([name, name.textContent]);
      name.textContent = longest(key);
      if (name.scrollWidth > name.clientWidth) cut.push(value + ":" + name.textContent);
    }
    for (const [name, text] of kept) name.textContent = text;
    return { cut, langs: dicts.length };
  `);
  check("the open and closed segments hold the longest word of every language without cutting it", fit.cut.length === 0 && fit.langs === 20, JSON.stringify(fit));

  // A repository's heading folds its reports away, the arrow keys skip them, the
  // count stays what it was, and the choice is still there on the next visit.
  await goTo("/review?mode=all", ".rev-row");
  const fold = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const heads = [...document.querySelectorAll("button.rev-group[data-fold]")];
    const first = heads[0];
    const rowsOf = (h) => [...h.nextElementSibling.querySelectorAll('[data-what="report"]')];
    const shown = (el) => el.getBoundingClientRect().height > 0;
    const before = rowsOf(first).length;
    const chip = first.querySelector(".count-chip").textContent.trim();
    const visibleBefore = rowsOf(first).filter(shown).length;
    first.click();
    const folded = {
      expanded: first.getAttribute("aria-expanded"),
      visible: rowsOf(first).filter(shown).length,
      chipSame: first.querySelector(".count-chip").textContent.trim() === chip,
      stored: localStorage.getItem("lasthelp.review.folded"),
    };
    // From the first row left showing, stepping up would enter the folded repository above: it never does.
    document.querySelector('[data-what="report"]:not(.rev-fold[hidden] *)')?.click();
    for (let i = 0; i < 2; i++) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    await new Promise(r => setTimeout(r, 400));
    const on = document.querySelector(".rev-row.on");
    folded.landedInside = !!on?.closest(".rev-fold[hidden]");
    // Redrawn (a further page, or coming back): still folded. Then opened again.
    await fetch("/api/me");
    location.reload();
    return { heads: heads.length, before, visibleBefore, ...folded };
  `);
  await waitFor("button.rev-group[data-fold]");
  const afterReload = await evaluate(`
    const first = document.querySelector("button.rev-group[data-fold]");
    const was = { expanded: first.getAttribute("aria-expanded"), visible: [...first.nextElementSibling.querySelectorAll('[data-what="report"]')].filter(e => e.getBoundingClientRect().height > 0).length };
    first.click();
    const open = [...first.nextElementSibling.querySelectorAll('[data-what="report"]')].filter(e => e.getBoundingClientRect().height > 0).length;
    return { ...was, reopened: open, stored: localStorage.getItem("lasthelp.review.folded") };
  `);
  check(
    "a repository's heading folds its reports: hidden but counted, skipped by the arrows, kept on reload, and opened again",
    fold.heads >= 1 && fold.before > 0 && fold.visibleBefore === fold.before &&
      fold.expanded === "false" && fold.visible === 0 && fold.chipSame === true && fold.landedInside === false &&
      afterReload.expanded === "false" && afterReload.visible === 0 && afterReload.reopened === fold.before && afterReload.stored === "[]",
    JSON.stringify({ fold, afterReload }),
  );

  // The picture beside a name: a stranger and a teammate with none get their own
  // defaults, never initials, and a teammate's own picture is the one that loads —
  // under the page's policy, from its address, as a real image.
  await signIn("alex");
  await evaluate(`
    const c = document.createElement("canvas"); c.width = 96; c.height = 96; const g = c.getContext("2d");
    g.fillStyle = "#2563eb"; g.fillRect(0, 0, 96, 96); g.fillStyle = "#fff"; g.beginPath(); g.arc(48, 40, 18, 0, 7); g.fill(); g.fillRect(24, 64, 48, 32);
    const csrf = () => document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/me/avatar", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() }, body: JSON.stringify({ avatar: c.toDataURL("image/png") }) });
  `);
  const target = await evaluate(`
    const list = await fetch("/api/reports?limit=60").then(r => r.json());
    for (const it of list.items) {
      const d = await fetch("/api/items/" + it.public_id).then(r => r.json());
      if (d.comments.some(c => c.author === "visitor") && d.commentable !== false) return it.public_id;
    }
    return "";
  `);
  const replyAs = (who: string) => evaluate(`
    const csrf = () => document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    const r = await fetch("/api/items/${target}/reply", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() }, body: JSON.stringify({ body: "A reply from ${who}." }) });
    return r.status;
  `);
  const firstReply = await replyAs("alex");
  await signIn("ana");
  const secondReply = await replyAs("ana");
  await signIn("alex");
  const circlesOf = `
    return [...document.querySelectorAll(".comments .avatar")].map(a => ({
      kind: a.classList.contains("is-guest") ? "guest" : a.classList.contains("is-team") ? "team" : "?",
      img: !!a.querySelector("img"), loaded: a.querySelector("img")?.naturalWidth ?? 0,
      src: a.querySelector("img")?.getAttribute("src") ?? "", figure: !!a.querySelector(".avatar-fig"), bg: getComputedStyle(a).backgroundColor, ink: getComputedStyle(a).color,
      letters: a.textContent.trim(),
    }));
  `;
  const readCircles = async (path: string) => {
    await goTo(path, ".comments .avatar");
    await evaluate(`for (let i = 0; i < 50 && ![...document.querySelectorAll(".comments .avatar img")].every(i => i.complete); i++) await new Promise(r => setTimeout(r, 100)); return 1`);
    return evaluate(circlesOf);
  };
  const shown = { public: await readCircles(`/i/${target}`), pane: await readCircles(`/review?mode=all&at=${target}`) };
  const wellDrawn = (rows: any[]) =>
    rows.length >= 4 &&
    rows.every((r) => r.letters === "") &&
    rows.filter((r) => r.kind === "guest").every((r) => !r.img && r.figure) &&
    rows.filter((r) => r.kind === "team" && !r.img).every((r) => r.figure) &&
    rows.some((r) => r.kind === "guest") &&
    rows.some((r) => r.kind === "team" && !r.img) &&
    rows.some((r) => r.kind === "team" && r.img && r.src.startsWith("/avatars/") && r.loaded > 0) &&
    // The same figure worn the other way round: the team's circle is the colour the
    // stranger's figure is drawn in, and it is not the stranger's circle.
    (() => {
      const guest = rows.find((r) => r.kind === "guest")!;
      const team = rows.find((r) => r.kind === "team" && !r.img)!;
      return team.bg === guest.ink && team.bg !== guest.bg && team.ink !== team.bg;
    })();
  check(
    "beside a reply: strangers and teammates with no picture get their own default, never initials, and a teammate's own picture loads",
    firstReply === 201 && secondReply === 201 && wellDrawn(shown.public) && wellDrawn(shown.pane),
    JSON.stringify({ firstReply, secondReply, shown }),
  );
  // The address tells nobody who has an account: an account with no reply is not served.
  const hidden = await evaluate(`
    const out = {};
    for (const id of [0, 99999]) out[id] = (await fetch("/avatars/" + id)).status;
    return out;
  `);
  check("a picture address answers only for somebody whose name is on a page", hidden[0] === 404 && hidden[99999] === 404, JSON.stringify(hidden));

  await goTo("/acme/atlas/new", "input[name=title]");
  const parecidos = await evaluate(`
    const t = document.querySelector("input[name=title]");
    t.value = "Keyboard shortcuts";
    t.dispatchEvent(new Event("input", { bubbles: true }));
    for (let i = 0; i < 50 && document.querySelector(".similar")?.hidden !== false; i++) await new Promise(r => setTimeout(r, 100));
    const box = document.querySelector(".similar");
    return { shown: box?.hidden === false, chip: box?.querySelector(".status-declined")?.className ?? "", help: box?.querySelector(".hint")?.textContent ?? "" };
  `);
  check(
    "a declined report suggested under a new title says it was declined and that a closed one takes no votes",
    parecidos.shown === true && parecidos.chip.includes("status-declined") && parecidos.help.length > 80,
    JSON.stringify(parecidos),
  );

  // How old a report is: the last month and what is older than a month are the two halves of the archive, so what the
  // screen says for each, and what the server holds, have to add up to everything.
  await goTo("/review?mode=all&age=older", ".rev-row, .rev-empty");
  const porEdad = await evaluate(`
    const said = () => Number((document.querySelector(".fb-results")?.textContent ?? "").replace(/\\D/g, ""));
    const held = async (q) => (await (await fetch("/api/reports?limit=200" + q)).json()).items.length;
    const older = said();
    const out = { older, serverOlder: await held("&age=older"), month: await held("&age=month"), all: await held(""), refused: (await fetch("/api/reports?age=yesterday")).status };
    return out;
  `);
  check(
    "the archive is narrowed by how old a report is, the screen says what the server holds, and the two halves add up",
    porEdad.older === porEdad.serverOlder && porEdad.older + porEdad.month === porEdad.all && porEdad.refused === 400,
    JSON.stringify(porEdad),
  );

  // Deciding many at once: "Select" opens a mode where a row is ticked and not opened, turning down asks once more, and
  // publishing two leaves the queue and the tab two lighter, with the reports published on the server.
  await goTo("/review?mode=pending", ".rev-row");
  const enBloque = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 80 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const waiting = () => document.querySelectorAll("[data-pending]").length;
    const tab = () => Number((document.querySelector(".rev-modes .tab.on .count-chip")?.textContent ?? "").replace(/\\D/g, ""));
    const before = { rows: waiting(), tab: tab() };
    document.querySelector("[data-bulk-toggle]").click();
    const open = document.querySelector("[data-pick].on")?.dataset.pick;
    const rows = [...document.querySelectorAll("[data-pending]")].slice(0, 2);
    const ids = rows.map(r => r.dataset.pick);
    rows.forEach(r => r.click());
    const ticked = document.querySelectorAll(".rev-row.picked").length;
    const said = Number((document.querySelector("[data-bulk-n]")?.textContent ?? "").replace(/\\D/g, ""));
    const stillOpen = document.querySelector("[data-pick].on")?.dataset.pick === open;
    const reject = document.querySelector('[data-bulk-do="rejected"]');
    const first = reject.textContent;
    reject.click();
    const asked = reject.textContent !== first && waiting() === before.rows;
    document.querySelector("[data-bulk-cancel]").click();
    const left = !document.querySelector("[data-list]").classList.contains("selecting") && document.querySelectorAll(".rev-row.picked").length === 0;
    // And again, to publish them.
    document.querySelector("[data-bulk-toggle]").click();
    [...document.querySelectorAll("[data-pending]")].filter(r => ids.includes(r.dataset.pick)).forEach(r => r.click());
    document.querySelector('[data-bulk-do="published"]').click();
    await wait(() => waiting() === before.rows - 2);
    const after = { rows: waiting(), tab: tab() };
    const states = [];
    for (const id of ids) states.push((await (await fetch("/api/items/" + id)).json()).moderation);
    return { before, after, ticked, said, stillOpen, asked, left, states };
  `);
  check(
    "many reports are decided at once: ticked and not opened, turning down asks again, and publishing two takes them out of the queue",
    enBloque.ticked === 2 && enBloque.said === 2 && enBloque.stillOpen === true && enBloque.asked === true && enBloque.left === true &&
      enBloque.after.rows === enBloque.before.rows - 2 && enBloque.after.tab === enBloque.before.tab - 2 &&
      enBloque.states.length === 2 && enBloque.states.every((m: string) => m === "published"),
    JSON.stringify(enBloque),
  );

  check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
  check("and the content policy refused nothing", refusedByPolicy.length === 0, refusedByPolicy.slice(0, 3).join(" | "));
  await close();
}

await main();

export {};
