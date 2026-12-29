/**
 * What the browser's tab says on each screen: the screen's own heading, then the name of the installation, so tabs
 * and history entries can be told apart. The front page keeps the title the server wrote, which is the operator's.
 */
export function pageTitle(heading: string, site: string, home: string): string {
  // A heading written as a sentence, "Not found.", is not one in a tab.
  const own = heading.replace(/\s+/g, " ").trim().replace(/[.。]$/u, "");
  const name = site.trim() || "LastHelp";
  return own ? `${own} · ${name}` : home;
}
