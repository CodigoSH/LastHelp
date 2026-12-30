/**
 * The one place that talks to the server.
 *
 * Every write carries the CSRF token the server put in a readable cookie. That
 * cookie proves nothing on its own — the session cookie is what carries
 * authority — but only a page on this origin can read it and echo it back,
 * which is what a form hosted somewhere else cannot do.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** A translation key, never a sentence: the server does not know what
     *  language the reader chose, and a message composed there would be the one
     *  string on the screen that stayed English. */
    readonly key: string,
    /** Seconds until it is worth asking again, when the server says. */
    readonly retryAfter = 0,
  ) {
    super(key);
  }
}

export function csrfToken(): string {
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "lasthelp_csrf") return rest.join("=");
  }
  return "";
}

let account: () => number | undefined = () => undefined;

/** Where the client reads which account the page was drawn for. */
export function setAccountSource(source: () => number | undefined): void {
  account = source;
}

/** Asks for the password of whoever is signed in; null when they close the question. */
type Asker = (wrong: boolean) => Promise<string | null>;

let ask: Asker = () => Promise.resolve(null);

export function setPasswordAsker(asker: Asker): void {
  ask = asker;
}

/** The password typed during an action of several writes, forgotten when it ends. */
let action: { password: string | null } | null = null;

/** Runs one action made of several writes, asking for the password once for all of them. */
export async function askingOnce<T>(run: () => Promise<T>): Promise<T> {
  action = { password: null };
  try {
    return await run();
  } finally {
    action = null;
  }
}

const passwordHeader = (password: string): Record<string, string> => ({ "X-Password": encodeURIComponent(password) });

/**
 * Sends a request again with the password, as long as the server asks for one.
 * Closing the question ends it with the error that asked.
 */
async function withPassword(
  send: (headers: Record<string, string>) => Promise<Response>,
  // A large body is asked about before it goes: a server that refuses it
  // without reading it may reach the browser as a broken connection.
  first = false,
): Promise<Response> {
  const cancelled = () => new Response(JSON.stringify({ error: "error.password_required" }), { status: 403 });
  const headers = async (wrong: boolean) => {
    const password = (!wrong && action?.password) || (await ask(wrong));
    if (action) action.password = password;
    return password === null ? null : passwordHeader(password);
  };
  let typed = false;
  let extra: Record<string, string> = {};
  if (first) {
    const given = await headers(false);
    if (!given) return cancelled();
    extra = given;
    typed = true;
  }
  let response = await send(extra);
  while (response.status === 403) {
    const key = await response
      .clone()
      .json()
      .then((body: { error?: string }) => body.error)
      .catch(() => undefined);
    if (key !== "error.password_required" && !(typed && key === "error.password_wrong")) return response;
    const given = await headers(typed);
    if (!given) return cancelled();
    typed = true;
    response = await send(given);
  }
  return response;
}

/** What every write carries: the CSRF token, and the account the page was drawn for. */
export function writeHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "X-CSRF-Token": csrfToken() };
  const id = account();
  if (id !== undefined) headers["X-Account"] = String(id);
  return headers;
}

async function request<T>(method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = { ...extra };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && method !== "HEAD") Object.assign(headers, writeHeaders());

  const res = await withPassword((password) =>
    fetch(path, {
      method,
      headers: { ...headers, ...password },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Same-origin only. The portal never talks to anywhere else, which is the
      // promise the security page makes.
      credentials: "same-origin",
    }),
  );

  if (res.status === 204) return undefined as T;

  const text = await res.text();

  // Parsed defensively rather than assumed. A refusal that arrives as anything
  // but JSON used to throw a SyntaxError here, which is not an ApiError, so
  // the screen fell back to "something went wrong here" — the message for a
  // failure with no known cause — and hid the one the server had sent.
  //
  // The middleware answers JSON now. This stays because a proxy in front of
  // this server answers with whatever it likes, and a gateway's HTML error
  // page should not read as an internal fault of ours.
  let payload: Record<string, unknown> = {};
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // A bare key is what the middleware used to send, and what something in
      // front of us might still forward.
      if (/^error\.[a-z_]+$/.test(text.trim())) payload = { error: text.trim() };
    }
  }

  if (!res.ok) {
    const key = typeof payload.error === "string" ? payload.error : "error.internal";
    // Another tab signed in as somebody else: draw the page again for them.
    if (key === "error.other_account") window.location.reload();
    throw new ApiError(res.status, key, Number(res.headers.get("Retry-After")) || 0);
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>("PATCH", path, body, headers),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  /** A multipart upload. Not JSON, so it does not go through request(). */
  upload: async <T>(path: string, form: FormData, own?: string): Promise<T> => {
    const send = (password: Record<string, string>) =>
      fetch(path, { method: "POST", headers: { ...writeHeaders(), ...password }, body: form });
    // Typed into the page already, or asked for in the window.
    const response = own === undefined ? await withPassword(send, true) : await send(passwordHeader(own));
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, body.error ?? "error.internal");
    return body as T;
  },
  /** A file the server writes, asked for with a POST, with the name it gives it. */
  download: async (path: string, body?: unknown, own?: string): Promise<{ blob: Blob; name: string }> => {
    const send = (password: Record<string, string>) =>
      fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...writeHeaders(), ...password },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "same-origin",
      });
    const response = own === undefined ? await withPassword(send) : await send(passwordHeader(own));
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new ApiError(response.status, body.error ?? "error.internal");
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
    return { blob: await response.blob(), name: name ?? "backup" };
  },
  /**
   * The bytes of one file, as the body.
   *
   * Not multipart: the server wants one picture and nothing else, and a
   * multipart envelope around a single value is a parser and a boundary and a
   * field name to agree on for no gain.
   */
  postBytes: async <T>(path: string, blob: Blob): Promise<T> => {
    const response = await fetch(path, {
      method: "POST",
      headers: { ...writeHeaders(), "Content-Type": blob.type },
      body: blob,
      credentials: "same-origin",
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, body.error ?? "error.internal");
    return body as T;
  },
  del: <T>(path: string, headers?: Record<string, string>) => request<T>("DELETE", path, undefined, headers),
};

// --- what the server answers -------------------------------------------------

export interface Status {
  needs_setup: boolean;
  /** Whether any account has a passkey to offer at the entrance. */
  passkeys?: boolean;
}

export interface Me {
  id: number;
  username?: string;
  /** The language this account reads in, or empty when it has not chosen. */
  language?: string;
  avatar?: string;
  admin: boolean;
  /**
   * What is waiting for this account, already narrowed to the boards it may
   * open. Counted by the server for that reason: the page has no way to know
   * which boards those are, and a number it worked out itself would be a second
   * opinion on a permission.
   */
  pending?: { reports: number; messages: number };
  memberships: Array<{
    scope: string;
    role: string;
    /** The slug of the organisation, and of the repository when it is one. */
    organization?: string;
    repository?: string;
    name?: string;
  }>;
}

export interface OrganizationSummary {
  slug: string;
  name: string;
  /** A data URL, or absent for the initials of the name. */
  icon?: string;
  /** Present when a single organisation is fetched. */
  forge?: string;
  /** Only for somebody who may manage this organisation. */
  webhook_path?: string;
}

/** One of a project's own questions on its report form. */
export interface Question {
  key: string;
  /** The team's words, shown as they wrote them. */
  label: string;
  type: "short" | "long" | "choice" | "date";
  required: boolean;
  options: string[];
  /** Which reports it is asked of: "bug", "idea" or "both". */
  for: "bug" | "idea" | "both";
}

export interface RepositorySummary {
  slug: string;
  name: string;
  accepts_bugs: boolean;
  accepts_ideas: boolean;
  /** The project's own questions, in the order they are asked. */
  fields?: Question[];
  /** Whether reporters and the team may attach pictures. */
  accepts_images?: boolean;
  /** Which of the problem form's two questions this project asks. */
  asks_version?: boolean;
  asks_steps?: boolean;
  /** Whether visitors vote on its ideas and read its roadmap. Absent means yes. */
  votes?: boolean;
  roadmap_public?: boolean;
  /** A data URL, or absent for the initials of the name. */
  icon?: string;
  /** Whether a mail relay exists. Without one the form does not ask for an
   *  address, rather than collecting one nothing can use. */
  can_notify: boolean;
  /** Present when a single board is fetched. The page shows the organisation's
   *  name, and the address is not its name. */
  organization?: OrganizationSummary;
}

export interface ItemSummary {
  public_id: string;
  kind: "bug" | "idea";
  title: string;
  status: string;
  votes: number;
  voted: boolean;
  /** How many published messages it has. Only on the public lists. */
  comment_count?: number;
  /** False once the team has answered an idea: the count stays, the button goes.
   *  Absent means votable, which is what the team's own views carry. */
  votable?: boolean;
  /** False once the team has answered: the thread stays and the form goes.
   *  Absent means open. */
  commentable?: boolean;
  /** When an answered report stops taking words from this reader, in seconds; absent when it is not answered or is shut to them. */
  comment_until?: number;
  /** The day it was reported. It never moves. */
  created_at: number;
  /** When its status last changed: the day it was reported until it does. */
  status_changed_at?: number;
  /** When it ended — delivered or turned down. Only on the roadmap's finished lanes. */
  closed_at?: number;
}

/** One answer to one question of the report form, with the label it was asked
 *  under: a form reworded later must not reword what somebody already sent. */
export interface ReportField {
  key: string;
  label: string;
  value: string;
}

export interface ItemDetail extends ItemSummary {
  body: string;
  mine: boolean;
  /** Where it was reported, so a link somebody was sent says what it is about
   *  and leads back to the board rather than nowhere. */
  repository?: { slug: string; name: string; accepts_images?: boolean; votes?: boolean; organization?: { slug: string; name: string } };
  /** Whether it is on the board yet. Only the reporter is ever here before it
   *  is, and only they are told so. */
  moderation?: string;
  /** The answers to the questions this kind was asked, in the order asked. */
  fields?: ReportField[];
  merged_into?: string;
  /** Every change of status and the day it happened, the first first. */
  history?: Array<{ from: string; to: string; at: number }>;
  issue?: { number: number; url: string };
  comments: Array<{
    id?: number;
    author: string;
    name: string;
    avatar?: string;
    body: string;
    created_at: number;
    /** Its reporter reading their own message, and whether it is still theirs to change. */
    own?: boolean;
    editable?: boolean;
  }>;
  /** What its reporter wrote that is not on the page yet. Only they are sent it. */
  waiting?: Array<{ id: number; body: string; created_at: number; editable?: boolean }>;
  /** The pictures this reader may see, the report's and each message's. */
  images?: ReportPicture[];
  /** What the reader may do to it, when they work on it; absent for anybody else. */
  team?: {
    current: string;
    statuses: string[];
    can_delete?: boolean;
    /** Whether the project has a forge to open or find an issue in. */
    can_link_issues?: boolean;
    can_add_words?: boolean;
    /** What the team wrote for itself, and the picture of each author by account. */
    notes?: TeamNote[];
    pictures?: Record<string, string>;
    /** Who works on its project, and which of them is responsible for it: 0 is nobody. */
    people?: Array<{ id: number; name: string; me: boolean }>;
    assignee?: number;
  };
  /** Whether whoever is reading wrote it and may still change or delete it. */
  editable?: boolean;
  /** How many times its reporter has changed it; publishing names the one read. */
  revision?: number;
}

/** Something the team wrote on a report for itself. Only the team is ever sent one. */
export interface TeamNote {
  id: number;
  /** The account that wrote it, 0 once it is gone. */
  author: number;
  name: string;
  body: string;
  created_at: number;
  /** Whether the reader may edit and delete it: its author and the administrator. */
  can_change: boolean;
}

/** One picture on a report: on the report itself when comment_id is 0. */
export interface ReportPicture {
  id: string;
  comment_id: number;
  width: number;
  height: number;
  url: string;
  thumb: string;
}

export interface Submitted {
  public_id: string;
  follow_token: string;
  moderation: string;
}
