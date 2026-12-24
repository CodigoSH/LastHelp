/** What a visitor can move on the front page without asking the server: a deck of cards, and a ring of states. */
import { deckPlace } from "../views/landingDesigns";

/** Puts another card of a deck in front. */
export function turnDeck(deck: HTMLElement, by: number): void {
  const cards = [...deck.querySelectorAll<HTMLElement>("[data-place]")];
  if (cards.length < 2) return;
  const front = (Number(deck.dataset.deck ?? 0) + by + cards.length) % cards.length;
  deck.dataset.deck = String(front);
  cards.forEach((card, i) => {
    card.dataset.place = deckPlace(i, front, cards.length);
    card.inert = i !== front;
  });
  deck.querySelectorAll<HTMLElement>(".lp-place > span").forEach((place, i) => (place.hidden = i !== front));
}

/** Answers a click on one of them, and says whether it was one. */
export function playDesign(target: HTMLElement | null): boolean {
  const go = target?.closest?.<HTMLElement>("[data-deck-go]");
  const deck = go?.closest<HTMLElement>("[data-deck]");
  if (go && deck) {
    turnDeck(deck, Number(go.dataset.deckGo));
    return true;
  }
  const pick = target?.closest?.<HTMLElement>("[data-ring]");
  const ring = pick?.closest<HTMLElement>(".lp-ring");
  if (pick && ring) {
    const state = pick.dataset.ring;
    ring.querySelectorAll<HTMLElement>("[data-ring]").forEach((n) => {
      const on = n.dataset.ring === state;
      n.classList.toggle("on", on);
      if (n.hasAttribute("aria-pressed")) n.setAttribute("aria-pressed", String(on));
    });
    ring.querySelectorAll<HTMLElement>("[data-ring-of]").forEach((n) => (n.hidden = n.dataset.ringOf !== state));
    return true;
  }
  return false;
}

/** A deck passed with a finger: a stroke along it longer than one down the page. */
let from: { x: number; y: number; deck: HTMLElement } | null = null;
export function wireSwipe(): void {
  document.addEventListener(
    "touchstart",
    (e) => {
      const deck = (e.target as HTMLElement).closest?.<HTMLElement>("[data-deck]");
      const touch = e.touches[0];
      from = deck && touch && e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, deck } : null;
    },
    { passive: true },
  );
  document.addEventListener(
    "touchend",
    (e) => {
      const touch = e.changedTouches[0];
      if (!from || !touch) return;
      const x = touch.clientX - from.x;
      if (Math.abs(x) > 40 && Math.abs(x) > 1.5 * Math.abs(touch.clientY - from.y)) {
        turnDeck(from.deck, x < 0 === (document.documentElement.dir !== "rtl") ? 1 : -1);
      }
      from = null;
    },
    { passive: true },
  );
}
