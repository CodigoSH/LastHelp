/**
 * The one way this product asks before something that cannot be undone.
 *
 * A promise: true when the danger button is pressed, false for the cross, the backdrop or Escape. It
 * replaces window.confirm(), which the browser draws in its own grey and its
 * own voice, on top of a product that otherwise never does that.
 */
import { i18n } from "./services/i18n";
import { confirmDialog, passwordDialog, spamDialog } from "./views/modal";
import type { Text } from "./views/templates";

let dialog: HTMLDialogElement | null = null;
let answer: ((yes: boolean) => void) | null = null;

function settle(yes: boolean): void {
  const resolve = answer;
  answer = null;
  if (dialog?.open) dialog.close();
  resolve?.(yes);
}

function ensure(): HTMLDialogElement {
  if (dialog?.isConnected) return dialog;
  document.body.insertAdjacentHTML("beforeend", confirmDialog({ close: i18n.t("action.close"), confirm: i18n.t("action.confirm") }));
  dialog = document.getElementById("confirm-dialog") as HTMLDialogElement;
  dialog.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    // The backdrop reports the dialog itself as the target.
    if (target === dialog) return settle(false);
    const choice = target.closest<HTMLElement>("[data-confirm]")?.dataset.confirm;
    if (choice) settle(choice === "yes");
  });
  // Escape closes the dialog on its own; the question still needs its answer,
  // or whoever is waiting on it waits forever.
  dialog.addEventListener("close", () => settle(false));
  return dialog;
}

export function askConfirm(title: string, message: string): Promise<boolean> {
  settle(false);
  const box = ensure();
  box.querySelector(".confirm-title")!.textContent = title;
  box.querySelector(".confirm-message")!.textContent = message;
  // Written each time: the language may have changed since it was drawn.
  box.querySelector('[data-confirm="yes"]')!.textContent = i18n.t("action.confirm");
  box.querySelector('[data-confirm="no"]')!.setAttribute("aria-label", i18n.t("action.close"));
  return new Promise<boolean>((resolve) => {
    answer = resolve;
    box.showModal();
  });
}

/**
 * Marking a report as spam, which is also the moment to say which word gave it
 * away. The word, "" when none was written, or null when the question was
 * closed and the report stays as it was.
 */
export function askSpamWord(text: Text): Promise<string | null> {
  if (document.getElementById("spam-dialog")) return Promise.resolve(null);
  document.body.insertAdjacentHTML("beforeend", spamDialog(text));
  const box = document.getElementById("spam-dialog") as HTMLDialogElement;
  const field = box.querySelector<HTMLInputElement>("input")!;
  return new Promise((resolve) => {
    let word: string | null = null;
    box.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      word = field.value.trim();
      box.close();
    });
    box.addEventListener("click", (e) => {
      if (e.target === box || (e.target as HTMLElement).closest("[data-close]")) box.close();
    });
    box.addEventListener("close", () => {
      box.remove();
      resolve(word);
    });
    box.showModal();
    field.focus();
  });
}

/** The password of whoever is signed in, or null when the question is closed. */
export function askPassword(text: Text, wrong: boolean): Promise<string | null> {
  document.getElementById("password-dialog")?.remove();
  document.body.insertAdjacentHTML("beforeend", passwordDialog(text));
  const box = document.getElementById("password-dialog") as HTMLDialogElement;
  const field = box.querySelector<HTMLInputElement>("input")!;
  const line = box.querySelector<HTMLParagraphElement>(".form-error")!;
  line.textContent = wrong ? text.t("error.password_wrong") : "";
  line.hidden = !wrong;
  return new Promise((resolve) => {
    let typed: string | null = null;
    box.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      typed = field.value;
      box.close();
    });
    box.addEventListener("click", (e) => {
      if (e.target === box || (e.target as HTMLElement).closest("[data-close]")) box.close();
    });
    box.addEventListener("close", () => {
      box.remove();
      resolve(typed);
    });
    box.showModal();
    field.focus();
  });
}
