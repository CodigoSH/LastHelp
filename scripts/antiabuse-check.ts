/**
 * The anti-abuse screen, walked as the administrator.
 *
 * A word is added from a form, kept once whatever its capitals and accents, edited
 * in its row and removed after asking; and a report that carries a listed word is
 * refused, and the screen says so beside the word and in the refusals by check.
 *
 * Its own pass, on `scripts/seed`, because every step here reloads the screen and
 * the main journey already sits near the per-address ceiling of requests a minute.
 * Run with `make drive-antiabuse`.
 */
import { BASE, connect, sleep } from "./drive-harness";

const PASSWORD = "una contraseña larga de verdad";

async function main() {
  const { page, evaluate, waitFor, goTo, check, close, consoleErrors, refusedByPolicy } = await connect();
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await page.send("Page.navigate", { url: BASE + "/" });
  await sleep(1200);

  // A stranger sends a report, before anybody is signed in.
  const send = (title: string) =>
    evaluate(`
      const base = "/api/orgs/acme/repos/atlas";
      const csrf = document.cookie.split("; ").find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1] ?? "";
      const form = await fetch(base + "/form", { credentials: "same-origin" }).then(r => r.json());
      await new Promise(r => setTimeout(r, 2800));
      const r = await fetch(base + "/items", { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ kind: "idea", token: form.token, website: "", email: "",
          title: ${JSON.stringify(title)}, body: "what happened for the word list check" }) });
      return r.status;
    `);

  await evaluate(`
    const csrf = () => document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/session", { method: "DELETE", headers: { "X-CSRF-Token": csrf() } });
    const r = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
      body: JSON.stringify({ username: "alex", password: ${JSON.stringify(PASSWORD)} }) });
    if (!r.ok) throw new Error("sign-in refused: " + r.status);
  `);
  await page.send("Page.navigate", { url: BASE + "/panel" });
  await waitFor(".admin-main");

  await goTo("/panel/antiabuse", "form.word-add");
  const palabras = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const rows = () => [...document.querySelectorAll(".settings-list.words .si-name")].map(e => e.textContent);
    const add = async (w) => {
      const f = document.querySelector("form.word-add");
      f.querySelector("#new-word").value = w;
      f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      await wait(() => rows().includes(w.trim()));
    };
    await add(" Casino ");
    await add("crypto");
    const added = rows();
    // The same word with other capitals and an accent is the same word.
    const f = document.querySelector("form.word-add");
    f.querySelector("#new-word").value = "CASIÑO";
    f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await new Promise(r => setTimeout(r, 900));
    const afterRepeat = rows();
    document.querySelector('[data-edit-word="crypto"]').click();
    const edit = document.querySelector("form.word-edit input");
    edit.value = "bitcoin";
    document.querySelector("form.word-edit").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await wait(() => rows().includes("bitcoin"));
    const afterEdit = rows();
    // Taking one off asks first, in the product's own dialog.
    document.querySelector('[data-remove-word="bitcoin"]').click();
    await new Promise(r => setTimeout(r, 300));
    const asked = !!document.querySelector("#confirm-dialog[open], #confirm-dialog");
    document.querySelector('#confirm-dialog [data-confirm="yes"]')?.click();
    await wait(() => !rows().includes("bitcoin"));
    return { added, afterRepeat, afterEdit, afterRemove: rows(), asked };
  `);
  check(
    "a word is added from a form, kept once whatever its capitals and accents, edited in its row and removed after asking",
    JSON.stringify(palabras.added) === '["Casino","crypto"]' && palabras.afterRepeat.length === 2 &&
      JSON.stringify(palabras.afterEdit) === '["Casino","bitcoin"]' && JSON.stringify(palabras.afterRemove) === '["Casino"]' &&
      palabras.asked === true,
    JSON.stringify(palabras),
  );

  // A report with the word is refused, and the screen counts it twice over: beside
  // the word, and in the refusals by check for that repository.
  const refused = await evaluate(`
    const csrf = () => document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/session", { method: "DELETE", headers: { "X-CSRF-Token": csrf() } });
    return true;
  `);
  void refused;
  const status = await send("great CASIÑO deals for you");
  check("a stranger's report with a listed word is refused", status === 400, String(status));

  await evaluate(`
    const csrf = () => document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    const r = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
      body: JSON.stringify({ username: "alex", password: ${JSON.stringify(PASSWORD)} }) });
    if (!r.ok) throw new Error("sign-in refused: " + r.status);
  `);
  await page.send("Page.navigate", { url: BASE + "/panel/antiabuse" });
  await waitFor("form.word-add");
  const word = await evaluate(`
    const row = [...document.querySelectorAll(".settings-list.words .settings-item")].find(r => r.dataset.word === "Casino");
    return row?.querySelector(".mono-tag")?.textContent ?? "";
  `);
  await goTo("/panel/antiabuse", "[data-layer-row]");
  const layer = await evaluate(`
    const row = [...document.querySelectorAll("[data-layer-row]")].find(r => r.textContent.includes("Atlas"));
    return row?.textContent.replace(/\\s+/g, " ").trim() ?? "";
  `);
  const counted = { word: word as string, layer: layer as string };
  check(
    "the screen counts it beside the word and in the refusals by check",
    /1$/.test(counted.word.trim()) && /Atlas/.test(counted.layer) && /1\s*$/.test(counted.layer),
    JSON.stringify(counted),
  );

  // A long list is paged and searched: ten to a page, the range said, the last
  // page shorter, a search that narrows and says when nothing matches.
  await evaluate(`
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    const words = Array.from({ length: 23 }, (_, i) => "word" + String(i).padStart(2, "0"));
    words.push("Casiño");
    await fetch("/api/antiabuse/words", { method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: JSON.stringify({ words }) });
  `);
  await page.send("Page.navigate", { url: BASE + "/panel/antiabuse" });
  await waitFor("form.word-add");
  const paged = await evaluate(`
    const names = () => [...document.querySelectorAll(".settings-list.words .si-name")].map(e => e.textContent);
    const out = { first: names().length, firstOfPrev: document.querySelector(".pager-prev")?.disabled };
    document.querySelector(".pager-next").click();
    out.second = names().length;
    document.querySelector(".pager-next").click();
    out.third = names().length; out.lastNext = document.querySelector(".pager-next").disabled;
    const q = document.querySelector(".word-search input");
    q.value = "CASINO"; q.dispatchEvent(new Event("input", { bubbles: true }));
    out.found = names(); out.pagerGone = !document.querySelector(".pager");
    q.value = "nothing-like-this"; q.dispatchEvent(new Event("input", { bubbles: true }));
    out.empty = document.querySelectorAll(".settings-list.words").length === 0 && document.querySelector(".word-results").textContent.includes("nothing-like-this");
    return out;
  `);
  check(
    "a long list is shown ten to a page, searched without caring for capitals or accents, and says when nothing matches",
    paged.first === 10 && paged.firstOfPrev === true && paged.second === 10 && paged.third === 4 && paged.lastNext === true &&
      JSON.stringify(paged.found) === '["Casiño"]' && paged.pagerGone === true && paged.empty === true,
    JSON.stringify(paged),
  );

  // The search is where every list has it, first and the width of the list it narrows, in the
  // house's search box.
  const box = await evaluate(`
    const b = document.querySelector(".word-search").getBoundingClientRect();
    const rows = document.querySelector(".word-add").getBoundingClientRect();
    return { width: Math.round(b.width), card: Math.round(rows.width), same: Math.abs(b.width - rows.width) <= 1,
      house: getComputedStyle(document.querySelector(".word-search")).borderRadius };
  `);
  check(
    "the search is the width of the list it narrows, in the house's search box",
    box.same === true && box.house === "8px",
    JSON.stringify(box),
  );

  // Ctrl+K goes to the search box, from the page and from another plain field.
  const ctrlK = async () => {
    for (const type of ["rawKeyDown", "keyUp"]) {
      await page.send("Input.dispatchKeyEvent", { type, modifiers: 2, key: "k", code: "KeyK", windowsVirtualKeyCode: 75 });
    }
    await sleep(150);
  };
  await evaluate(`document.activeElement?.blur()`);
  await ctrlK();
  const fromPage = await evaluate(`return document.activeElement?.closest(".word-search") !== null && document.activeElement?.type === "search"`);
  await evaluate(`document.querySelector("#new-word").focus()`);
  await ctrlK();
  const fromField = await evaluate(`return document.activeElement?.type === "search"`);
  check("Ctrl+K takes the focus to the search box, from the page and from another plain field", fromPage === true && fromField === true, JSON.stringify({ fromPage, fromField }));

  // The same card as every other screen of the panel, not a wider one.
  const widthOf = async (path: string, marker: string) => {
    await goTo(path, marker);
    return evaluate(`return Math.round(document.querySelector(".set-box").getBoundingClientRect().width)`);
  };
  const reference = await widthOf("/panel/personalization", "form.instance-settings");
  const anti = await widthOf("/panel/antiabuse", "form.word-add");
  const notif = await widthOf("/panel/notifications", "form.channel");
  check("the anti-abuse and notifications cards are as wide as the rest of the panel's", anti === reference && notif === reference, JSON.stringify({ reference, anti, notif }));

  // A message is read for the same words, sent or rewritten; and a rewrite that is
  // refused leaves its form open with what was typed, to change and send again.
  // Signed out, because the team sees its own controls there and not the reporter's.
  await evaluate(`
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/session", { method: "DELETE", headers: { "X-CSRF-Token": csrf } });
  `);
  const mine = await evaluate(`
    const base = "/api/orgs/acme/repos/atlas";
    const csrf = document.cookie.split("; ").find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1] ?? "";
    const post = (path, body) => fetch(path, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: JSON.stringify(body) });
    const form = await fetch(base + "/form").then(r => r.json());
    await new Promise(r => setTimeout(r, 2800));
    const sent = await post(base + "/items", { kind: "idea", token: form.token, website: "", email: "",
      title: "a report to talk about", body: "with a message under it" }).then(r => r.json());
    const messages = "/api/items/" + sent.public_id + "/comments";
    const refused = (await post(messages, { body: "a casino for you", token: sent.follow_token })).status;
    const taken = (await post(messages, { body: "one more detail", token: sent.follow_token })).status;
    return { path: "/i/" + sent.public_id + "?k=" + sent.follow_token, refused, taken };
  `);
  await page.send("Page.navigate", { url: BASE + mine.path });
  await waitFor("[data-edit-own-comment]");
  const rewrite = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const save = (words) => {
      const f = document.querySelector("form.comment-edit");
      f.querySelector("textarea").value = words;
      f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    };
    document.querySelector("[data-edit-own-comment]").click();
    save("one more CASINO detail");
    await new Promise(r => setTimeout(r, 1200));
    const kept = document.querySelector("form.comment-edit textarea")?.value ?? "";
    if (kept) save("one more detail, corrected");
    const saved = await wait(() => !document.querySelector("form.comment-edit") && document.querySelector(".comment .what")?.textContent);
    return { kept, saved };
  `);
  check(
    "a message with a listed word is refused, and a refused rewrite keeps what was typed until it is put right",
    mine.refused === 400 && mine.taken === 202 && rewrite.kept === "one more CASINO detail" &&
      rewrite.saved === "one more detail, corrected",
    JSON.stringify({ refused: mine.refused, taken: mine.taken, rewrite }),
  );

  await evaluate(`
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    const r = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ username: "alex", password: ${JSON.stringify(PASSWORD)} }) });
    if (!r.ok) throw new Error("sign-in refused: " + r.status);
  `);
  await page.send("Page.navigate", { url: BASE + "/panel/antiabuse" });
  await waitFor("form.word-add");
  await evaluate(`
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/antiabuse/words", { method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: JSON.stringify({ words: [] }) });
  `);
  // The server's channel keeps its token as dots: saving the dots keeps it, writing
  // over them replaces it, and emptying the field removes it. Here and not in the main
  // journey, which already sits near the per-address ceiling.
  // A window that is not in front gets no focus events, and selecting on focus is what is asked about.
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await goTo("/panel/notifications", "form.channel");
  const secret = await evaluate(`
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
    const submit = async (token) => {
      const f = document.querySelector("form.channel");
      f.querySelector("#chan-kind").value = "ntfy"; f.querySelector("#chan-kind").dispatchEvent(new Event("change"));
      f.querySelector("#chan-url").value = "https://ntfy.example/secret-check";
      if (token !== null) f.querySelector("#chan-token").value = token;
      f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      // The first is saved from under the list, whose row leads to its page; saving there comes back.
      const row = await wait(() => document.querySelector("[data-channel-row]") && !document.querySelector("form.channel[data-id]") && document.querySelector("[data-channel-row]"));
      await new Promise(r => setTimeout(r, 300));
      (document.querySelector("[data-channel-row]") ?? row).click();
      await wait(() => document.querySelector("form.channel[data-id]"));
      return fetch("/api/notifications").then(r => r.json());
    };
    const saved = (list) => list.channels[0]?.has_token === true;
    const out = {};
    out.set = saved(await submit("tk_first"));
    const mask = document.querySelector("#chan-token")?.value;
    out.mask = mask;
    out.focusSelects = (() => { const t = document.querySelector("#chan-token"); t.focus(); return t.selectionStart === 0 && t.selectionEnd === t.value.length; })();
    out.keptByDots = saved(await submit(null));
    out.replaced = saved(await submit("tk_second"));
    out.removed = saved(await submit(""));
    out.maskAfterRemoval = document.querySelector("#chan-token")?.value ?? "";
    const csrf = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("lasthelp_csrf="))?.split("=")[1];
    await fetch("/api/notifications/channels/" + document.querySelector("form.channel").dataset.id, { method: "DELETE", headers: { "X-CSRF-Token": csrf } });
    return out;
  `);
  check(
    "a saved token is dots that keep it, writing over them replaces it, and emptying the field removes it",
    secret.set === true && secret.mask === "••••••••" && secret.focusSelects === true && secret.keptByDots === true &&
      secret.replaced === true && secret.removed === false && secret.maskAfterRemoval === "",
    JSON.stringify(secret),
  );

  check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
  check("and the content policy refused nothing", refusedByPolicy.length === 0, refusedByPolicy.slice(0, 3).join(" | "));
  await close();
}

await main();

export {};
