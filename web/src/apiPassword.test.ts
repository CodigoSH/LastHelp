import { afterAll, expect, test } from "bun:test";
import { api, askingOnce, setPasswordAsker } from "./api";

const realFetch = globalThis.fetch;
const realDocument = (globalThis as { document?: unknown }).document;
(globalThis as { document?: unknown }).document = { cookie: "" };
afterAll(() => {
  globalThis.fetch = realFetch;
  (globalThis as { document?: unknown }).document = realDocument;
  setPasswordAsker(() => Promise.resolve(null));
});

/** A server that takes a write only with the password "right". */
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  const given = (init.headers as Record<string, string>)["X-Password"];
  if (given === "right") return new Response("{}", { status: 200 });
  const error = given ? "error.password_wrong" : "error.password_required";
  return new Response(JSON.stringify({ error }), { status: 403 });
}) as typeof fetch;

test("one action made of several writes asks for the password once", async () => {
  const asked: boolean[] = [];
  setPasswordAsker(async (wrong) => {
    asked.push(wrong);
    return asked.length === 1 ? "mistyped" : "right";
  });
  await askingOnce(async () => {
    await api.post("/a");
    await api.post("/b");
  });
  expect(asked).toEqual([false, true]);

  // And it is not kept for the next one.
  await api.post("/c");
  expect(asked).toEqual([false, true, false]);
});
