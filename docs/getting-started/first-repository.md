# Your first project

The structure is two levels, and they are the ones your forge already has:

- An **organization** is a connection to a forge: its address, the account
  that owns the repositories there, and the credentials. It is not an org chart — a token cannot span two
  organizations on any forge, so the boundary is imposed rather than invented.
- A **project** is one place people report about: its own public page, roadmap
  and feed. With a forge connected it points at one repository there, where its
  issues are opened.

A product spread over twenty repositories does not have to be twenty projects.
Most make one and send everything there, because somebody reporting "the video
stutters on my phone" does not know which of your twenty repositories that lives
in, and should not have to.

## Creating them

From the panel: **Organizations** in the sidebar, then **Add an organization** —
a name, an address, and which forge it connects to, or none. Open it and press
**Add a project**. The list shows each organization with its projects, what is
open in each one and what waits in it, up to six of them and those with
something waiting first; the organization's own page has them all.

![The organizations screen](../images/organizations.png)

What a visitor sees of an organization is its projects:

![The public page of an organization](../images/organization.png)

The dialog asks everything the project's settings do, so it is made the way it
will stay, in three steps:

1. **Project** — its icon, its name and its address, on one line. The address
   is part of every link and cannot be changed later.
2. **What it receives** — a use to start from, then the options under
   **Customize the options**:
   - **Software** — problems, with the version and the steps asked, and ideas
     with votes. The default.
   - **Community** — problems and ideas, with no technical questions.
   - **Ideas only** — suggestions and votes, no problems.
   - **Custom** — each option chosen by hand.

   The options are in two groups. **Reports**: *Problems*, with *Ask for the
   version* and *Ask for the steps* under it; *Ideas and suggestions*, with
   *Votes on ideas* under it; and *Images*. **Visibility and notices**: *Team
   only*, *Public roadmap*, the repository on the forge when the organization
   has one, and *Team notices* when the server has a notification channel —
   the server's channel, or none. A use only sets the reports; who may see the
   project is a separate choice. Each option has an **i** beside it that says
   what it does.
3. **How it will be** — what the project will have and will not have, who can
   see it, and whether the team is told. A project must receive problems,
   ideas or both: the summary says so before the server refuses.

The project's **Settings** page shows the same groups, open, so anything chosen
here can be changed there.

Both an organization and a project can carry an **icon**: a project's is shown
on the front page, on its organization's page and at the head of its own page,
and an organization's beside its name. Without one, a project shows its
initials.

The first run does not ask for either of them. It configures the installation —
language, the administrator account, and what this installation calls itself —
and stops there. Organizations and projects are the work, made and unmade
for years after that screen is gone.

Or over the API, which is what the panel calls:

```sh
# The address of your instance.
BASE=http://localhost:8080

# A session: the first request hands out the token every change must carry.
curl -s -c cookies.txt -o /dev/null "$BASE/"
CSRF=$(awk '/lasthelp_csrf/{print $7}' cookies.txt)
curl -X POST "$BASE/api/session" \
  -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF" -H 'Sec-Fetch-Site: same-origin' \
  -b cookies.txt -c cookies.txt \
  -d '{"username":"ana","password":"your-password"}'
CSRF=$(awk '/lasthelp_csrf/{print $7}' cookies.txt)

curl -X POST "$BASE/api/organizations" \
  -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF" -H 'Sec-Fetch-Site: same-origin' \
  -b cookies.txt -c cookies.txt \
  -d '{"slug":"acme","name":"Acme","forge":"forgejo",
       "base_url":"https://git.example.com","forge_owner":"acme"}'

curl -X POST "$BASE/api/orgs/acme/repositories" \
  -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF" -H 'Sec-Fetch-Site: same-origin' \
  -b cookies.txt -c cookies.txt \
  -d '{"slug":"atlas","name":"Atlas","accepts_bugs":true,"accepts_ideas":true,
       "asks_version":true,"asks_steps":true,"votes":true,"roadmap_public":true}'
```

Every choice has a field: `accepts_bugs`, `accepts_ideas`, `accepts_images`,
`asks_version`, `asks_steps`, `votes`, `roadmap_public` and `private`, with
`channel` set to `none` for a project that starts with no notifications. Left
out, images, votes and the public roadmap are on, and the two questions and
`private` are off.

The project is then at `/acme/atlas`, its roadmap at
`/acme/atlas/roadmap`, and its feed at
`/feed/acme/atlas/atom.xml`.

`forge` may be `github`, `gitlab`, `gitea`, `forgejo` or `none`. **`none` is a
supported way to run**, not a placeholder: everything except turning a report into
an issue works without a forge, and the screens say there is none rather than
offering buttons that fail.

![The public page of a project](../images/board.png)

## Problems and ideas are two different journeys

They are asked different things and treated differently, on purpose:

- **A problem can be asked which version and how to see it happen.** Two
  optional boxes, each a switch in the project's settings: they suit software,
  and a project about something else leaves them off. Where they are asked, they
  are the difference between a report somebody can pick up and one they have to
  go and ask about.
- **An idea is asked neither.** An idea is the sentence somebody wrote, and
  every extra box on a public form is somebody deciding not to bother.
- **A problem is not voted.** Two hundred people agreeing that something crashes
  does not make it crash harder; what it needs is somebody able to reproduce it.
  Its statuses are *new, confirmed, in progress, completed, declined*.
- **An idea is voted, and its value is not reaching your issue tracker yet.**
  That is what stops the tracker turning into a wishlist with a thousand open
  entries. Its statuses are *new, planned, in progress, completed, declined*. A
  project can turn **Votes on ideas** off: the button and the count disappear,
  and the server refuses a vote.

Both land on the same roadmap lanes, because to somebody reading it a confirmed
problem and a planned idea are the same news, and an idea and a problem the team
turns down are both *declined*.

## The project's own questions

Under **Questions on the form**, on a project's page, the team adds up to
**ten** questions of its own beside the title and the description: a line of
text, a paragraph, a choice from a list or a date. Each is asked of problems, of
ideas or of both, and each is required or not. They can be edited, moved and
removed there.

The server checks every answer — a required one answered, a choice from the
list, a date that is a date — and keeps it with the wording the question had
when it was answered, so rewording or removing a question never changes a
report already sent.

The answers, like the version and the steps, travel with the report: onto its
public page, into the export, and into the forge issue under the description.

## Who can do what

| Level | Role | Can |
|---|---|---|
| Server | **Administrator** | Everything, and the only one who crosses organizations |
| Organization | **Lead** | Its connection and **its token**, its projects — including deleting them —, who works in it, and deleting reports. Ending the organization itself is the administrator's |
| Project | **Collaborator** | Triage that project: moderate, edit, change status, reply, edit and delete comments and replies, create and link issues. **Never sees the token** |

Accounts are created by the administrator, under **Users**. Who works where is
given where the work is, under **Team**: on the organization's page,
**Add to team** opens a dialog to make somebody a lead or a collaborator on one
of its projects, and the pencil on a member changes what they are; under **Team** on a
project's page, **Add collaborator** does the same for that project. The
administrator and any lead of that organization can do both. Each member's role
is shown beside their name.

That last line of the table is the reason the two levels exist. Somebody trusted to triage
one project is not automatically somebody trusted with a credential that can
write to every repository the organization owns.

## Next

- [Reports, the queue and the roadmap](../administration/reports.md): what happens to what arrives.
- [The front page](../administration/front-page.md): what a visitor lands on.
- [Connecting a forge](../forges/connecting.md): turning reports into issues.
