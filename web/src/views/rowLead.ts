/**
 * What starts a report's row in a public list: a number, whatever the report is.
 * An idea is weighed by its votes. A problem is not voted on, so it says how much
 * it has been talked about, and so does an idea on a project that takes no votes.
 * The kind is already in the title of the list or in the line under the report,
 * and repeating its icon down the column said nothing.
 */
import { escapeAttr, escapeHTML } from "../escape";
import { icons } from "./icons";
import type { Text } from "./templates";

interface Counted {
  kind: string;
  votes: number;
  voted?: boolean;
  comment_count?: number;
}

/** Whether this report is one that leads with its votes. */
export const votesLead = (item: { kind: string }, votes = true): boolean => item.kind === "idea" && votes;

/** "Comments: 3", as the name of the number wherever its icon is all that is drawn beside it. */
export function talkName(item: Counted, text: Text): string {
  return `${text.t("item.comments")}: ${text.number(item.comment_count ?? 0)}`;
}

/** The tile a row starts with. */
export function rowLead(item: Counted, text: Text, votes = true): string {
  if (votesLead(item, votes)) {
    return `<span class="score${item.voted ? " voted" : ""}"><span class="count">${escapeHTML(text.number(item.votes))}</span><span class="label">${escapeHTML(text.t("item.votesLabel"))}</span></span>`;
  }
  const n = item.comment_count ?? 0;
  const name = escapeAttr(talkName(item, text));
  return `<span class="score talk${n === 0 ? " none" : ""}" role="img" title="${name}" aria-label="${name}"><span class="count">${escapeHTML(text.number(n))}</span>${icons.comment(13)}</span>`;
}

/** The same number on the line under the title, for a row that starts with its votes. None is not said. */
export function talkMark(item: Counted, text: Text): string {
  const n = item.comment_count ?? 0;
  if (n === 0) return "";
  const name = escapeAttr(talkName(item, text));
  return `<span class="talk-mark" role="img" title="${name}" aria-label="${name}">${icons.comment(12)}${escapeHTML(text.number(n))}</span>`;
}
