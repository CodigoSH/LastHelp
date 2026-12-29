/** What the sign-in page and the first run decide without a browser. */

/** The server's floor, counted as it counts: in bytes. */
const MIN_PASSWORD_BYTES = 10;

/** What is wrong with the account about to be made, as the server would say it, or null. */
export function accountProblem(username: string, password: string, again: string): string | null {
  const name = username.trim();
  if ([...name].length < 2) return "error.username_required";
  if (/[<>"'&\p{Cc}]/u.test(name)) return "error.username_chars";
  if (new TextEncoder().encode(password).length < MIN_PASSWORD_BYTES) return "error.password_too_short";
  if (password !== again) return "error.password_mismatch";
  return null;
}

/** How long a lock has left, in whole minutes and in the reader's words. */
export function lockTime(seconds: number, language: string): string {
  return new Intl.NumberFormat(language, { style: "unit", unit: "minute", unitDisplay: "long" }).format(
    Math.max(1, Math.ceil(seconds / 60)),
  );
}
