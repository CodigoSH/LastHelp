/**
 * The panel that opens over the front page: it reads the list a page at a time as somebody scrolls, and asks again
 * when the state, the words or the order change. The page under it does not move.
 */
import type { LandingBoard, LandingReport } from "./views/landing";
import type { LandingTally, SheetAsk } from "./views/landingParts";
import { sheetFailed, sheetHead, sheetNone, sheetProjects, sheetRow, sheetShell, sheetTabs } from "./views/landingSheet";
import type { Text } from "./views/templates";
import { totalOf } from "./views/landingParts";

/** What the server answers for a page of a list. */
export interface SheetAnswer {
  states: LandingTally;
  total: number;
  sort: string;
  items: LandingReport[];
}

interface Host {
  get: <T>(url: string) => Promise<T>;
  text: Text;
  /** The project the page is narrowed to, or "". */
  project: () => string;
}

const PAGE = 20;
/** How close to the end of what is read the next page is asked for. */
const NEAR = 240;
const WAIT = 250;

/** The address of a page of a list. */
export function sheetURL(ask: SheetAsk, more: { state?: string; q?: string; sort?: string; offset?: number; limit?: number }): string {
  const q = new URLSearchParams();
  const put = (key: string, value: string | number | undefined) => value !== undefined && value !== "" && q.set(key, String(value));
  put("board", ask.board);
  put("from", ask.from);
  put("to", ask.to);
  put("what", ask.what);
  put("state", more.state);
  put("q", more.q);
  put("sort", more.sort);
  put("offset", more.offset || undefined);
  put("limit", more.limit);
  return `/api/landing/sheets/${encodeURIComponent(ask.id)}?${q}`;
}

export class LandingSheet {
  private box: HTMLDialogElement | null = null;
  private ask: SheetAsk = { id: "" };
  private state = "";
  private q = "";
  private sort = "";
  private total = 0;
  private read = 0;
  /** Answers to a question that has been replaced are dropped. */
  private turn = 0;
  private reading = false;
  private projects: LandingBoard[] | null = null;
  private typing: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly host: Host) {}

  open(ask: SheetAsk): void {
    this.close();
    // Drawn each time it opens: the language may have changed since the last one.
    const holder = document.createElement("div");
    holder.innerHTML = sheetShell(this.host.text);
    this.box = holder.firstElementChild as HTMLDialogElement;
    document.body.append(this.box);
    // The page may be narrowed to one project, and what opens from it is then that project's.
    this.ask = { ...ask, board: ask.board || (ask.mark === "projects" ? undefined : this.host.project() || undefined) };
    this.state = ask.state ?? "";
    this.q = "";
    this.sort = "";
    this.projects = null;
    this.part("order").hidden = this.ofProjects;
    this.wire(this.box);
    this.box.showModal();
    this.part("body").focus();
    this.head(0);
    void this.load();
  }

  close(): void {
    clearTimeout(this.typing);
    this.turn++;
    this.box?.close();
    this.box?.remove();
    this.box = null;
  }

  /** The list of projects, and not what one of them holds. */
  private get ofProjects(): boolean {
    return this.ask.mark === "projects" && !this.ask.board?.includes("/");
  }

  private part(name: string): HTMLElement {
    return this.box!.querySelector<HTMLElement>(`[data-sheet-${name}]`)!;
  }

  private head(total: number): void {
    this.part("head").innerHTML = sheetHead(this.ask, this.state, total, this.host.text);
  }

  private wire(box: HTMLDialogElement): void {
    box.addEventListener("close", () => box === this.box && this.close());
    box.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target === box || target.closest("[data-sheet-close]")) return this.close();
      const tab = target.closest<HTMLElement>("[data-sheet-tab]");
      if (tab) {
        this.state = tab.dataset.sheetTab ?? "";
        void this.load();
      } else if (target.closest("[data-sheet-again]")) {
        void this.load();
      }
    });
    const search = box.querySelector<HTMLInputElement>("[data-sheet-search]")!;
    search.addEventListener("input", () => {
      clearTimeout(this.typing);
      this.typing = setTimeout(() => {
        // Under two characters is not a search, as everywhere else; in characters, as the server counts them.
        const words = search.value.trim();
        const next = this.ofProjects || [...words].length >= 2 ? words : "";
        if (next === this.q) return;
        this.q = next;
        if (this.projects) this.drawProjects();
        else void this.load();
      }, WAIT);
    });
    box.querySelector<HTMLSelectElement>("[data-sheet-sort]")!.addEventListener("change", (event) => {
      this.sort = (event.target as HTMLSelectElement).value;
      void this.load();
    });
    this.part("body").addEventListener("scroll", () => this.follow(), { passive: true });
  }

  /** Asks from the first row. */
  private async load(): Promise<void> {
    const mine = ++this.turn;
    this.read = 0;
    this.reading = true;
    this.box?.setAttribute("aria-busy", "true");
    try {
      if (this.ofProjects) {
        const body = await this.host.get<{ projects?: LandingBoard[] }>(`/api/landing/lists/${encodeURIComponent(this.ask.id)}`);
        if (mine !== this.turn) return;
        const org = this.ask.board;
        this.projects = (body.projects ?? []).filter((p) => !org || p.org === org);
        this.head(this.projects.length);
        this.drawProjects();
      } else {
        const answer = await this.host.get<SheetAnswer>(sheetURL(this.ask, { state: this.state, q: this.q, sort: this.sort, limit: PAGE }));
        if (mine !== this.turn) return;
        this.draw(answer);
      }
    } catch {
      if (mine === this.turn) this.part("body").innerHTML = sheetFailed(this.host.text);
    } finally {
      if (mine === this.turn) {
        this.reading = false;
        this.box?.removeAttribute("aria-busy");
      }
    }
    if (mine === this.turn) this.follow();
  }

  private draw(answer: SheetAnswer): void {
    const { text } = this.host;
    const states = answer.states;
    // One named after its state counts that state; any other counts all it holds.
    const named = this.ask.title ? "" : this.state;
    this.head(named ? (states[named as keyof LandingTally] ?? 0) : totalOf(states));
    const tabs = this.part("tabs");
    const pressed = tabs.contains(document.activeElement);
    tabs.innerHTML = sheetTabs(states, this.state, text);
    tabs.hidden = !tabs.innerHTML;
    const on = tabs.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (pressed) on?.focus({ preventScroll: true });
    // Only the row of states moves: scrollIntoView would move the panel with it on a phone.
    if (on) tabs.scrollLeft += on.getBoundingClientRect().left + on.offsetWidth / 2 - tabs.getBoundingClientRect().left - tabs.clientWidth / 2;
    const sort = this.box!.querySelector<HTMLSelectElement>("[data-sheet-sort]")!;
    if (sort.value !== answer.sort) {
      sort.value = answer.sort;
      // The house dropdown writes its choice beside the select, and learns of a new one by being told.
      sort.dispatchEvent(new Event("sel-sync"));
    }
    const body = this.part("body");
    this.total = answer.total;
    this.read = answer.items.length;
    body.innerHTML = answer.items.length ? `<ul class="lp-sheet-rows">${this.rows(answer.items)}</ul>` : sheetNone(this.q !== "", text);
    body.scrollTop = 0;
  }

  private rows(items: LandingReport[]): string {
    return items.map((r) => sheetRow(r, this.state !== "", this.host.text)).join("");
  }

  private drawProjects(): void {
    const words = this.q.toLocaleLowerCase();
    const rows = (this.projects ?? []).filter((p) => p.name.toLocaleLowerCase().includes(words));
    const body = this.part("body");
    body.innerHTML = rows.length ? sheetProjects(rows, this.host.text) : sheetNone(this.q !== "", this.host.text);
    body.scrollTop = 0;
  }

  /** Reads on when the end of what is read is near. */
  private follow(): void {
    const body = this.box && this.part("body");
    if (!body || this.reading || this.ofProjects || this.read === 0 || this.read >= this.total) return;
    if (body.scrollTop + body.clientHeight < body.scrollHeight - NEAR) return;
    void this.more();
  }

  private async more(): Promise<void> {
    const mine = this.turn;
    this.reading = true;
    let went = false;
    try {
      const answer = await this.host.get<SheetAnswer>(
        sheetURL(this.ask, { state: this.state, q: this.q, sort: this.sort, offset: this.read, limit: PAGE }),
      );
      if (mine !== this.turn) return;
      this.part("body").querySelector(".lp-sheet-rows")?.insertAdjacentHTML("beforeend", this.rows(answer.items));
      this.read += answer.items.length;
      // An empty page is the end, whatever the count said: something was taken down while this was open.
      this.total = answer.items.length ? answer.total : this.read;
      went = true;
    } catch {
      // What is read stays; scrolling asks again.
    } finally {
      if (mine === this.turn) this.reading = false;
    }
    if (went) this.follow();
  }
}
