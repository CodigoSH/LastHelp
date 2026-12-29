import { describe, expect, test } from "bun:test";
import { organizationScreen, personScreen, repositoryScreen, type OrganizationPanel, type RepositoryPanel, type Text } from "./templates";

const text = {
  t: (key: string) => `[${key}]`,
  number: (n: number) => String(n),
  date: () => "a date",
  dateTime: () => "a date and time",
} as unknown as Text;

const org = (manage: boolean): OrganizationPanel => ({
  organization: { slug: "acme", name: "Acme", forge: "none" },
  repositories: [],
  can_manage: manage,
  can_delete: manage,
});

const repo = (manage: boolean): RepositoryPanel => ({
  slug: "atlas",
  name: "Atlas",
  forge_repo: "",
  accepts_bugs: true,
  accepts_ideas: true,
  channels: [],
  pending: 2,
  organization: { slug: "acme", name: "Acme", forge: "none" },
  can_manage: manage,
  can_delete: manage,
});

describe("the pages of an organization and a project", () => {
  test("lead to their subjects, each with an address", () => {
    expect(organizationScreen(org(true), null, "ana", "", text)).toContain('href="/panel/acme/settings"');
    for (const page of ["settings", "questions", "channel"]) {
      expect(repositoryScreen(repo(true), null, text)).toContain(`href="/panel/acme/repos/atlas/${page}"`);
    }
  });

  test("give somebody who does not manage them nothing to change, whatever the address", () => {
    for (const page of ["", "settings", "team", "connection"]) {
      expect(organizationScreen(org(false), null, "ana", "", text, page)).not.toContain("<form");
    }
    for (const page of ["", "settings", "questions", "team", "channel"]) {
      const html = repositoryScreen(repo(false), null, text, page);
      expect(html).not.toContain("<form");
      expect(html).not.toContain("data-delete-repo");
    }
  });

  test("keep deleting inside the settings", () => {
    expect(organizationScreen(org(true), null, "ana", "", text)).not.toContain("data-delete-org");
    expect(organizationScreen(org(true), null, "ana", "", text, "settings")).toContain("data-delete-org");
    expect(repositoryScreen(repo(true), null, text, "settings")).toContain("data-delete-repo");
  });
});

describe("one account's page", () => {
  const person = { id: 3, username: "<ana>", admin: false, disabled: false, grants: [] };

  test("goes back to the list, and offers removing a second step only to one that has it", () => {
    const html = personScreen(person, [], text);
    expect(html).toContain('class="set-back" href="/panel/people"');
    expect(html).toContain("&lt;ana&gt;");
    expect(html).not.toContain("data-remove-two-step");
    expect(personScreen({ ...person, two_step: true }, [], text)).toContain("data-remove-two-step");
  });
});
