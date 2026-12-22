# The overview

The first page of the panel answers three questions in the order a team looking
after support asks them: what is waiting for me, who has not been answered, and
how is the work going.

![The panel's overview](../images/panel.png)

It is the same page for everybody, over what they may see: the administrator
sees the whole server, anybody else sees the projects they work on. Every
figure is counted by the server from the same conditions the listings use, so a
number and the list it opens cannot disagree.

## The four tiles

Press a tile to open the lines behind it. Escape closes it.

- **Pending** — reports and comments waiting for somebody to read them, which
  is the number on the Reports icon in the top bar, and how long the oldest has waited. The dialog
  lists both together, oldest first.
- **Unanswered** — reports that are published, not finished, and that nobody
  on the team has written on. A comment from a visitor is not an answer. The
  tile says how long the longest has gone without one and how many votes the
  most wanted of them has.
- **First reply** — how long the team took to write its first reply, as the
  middle value of the reports published in the last thirty days, counted from
  the moment each became visible: moderation is a wait of its own, and
  whoever reported does not feel it as the team being slow. It also says how
  many of those reports have a reply. With no reply in that window it shows a
  dash rather than a made-up time. The dialog breaks it down by project.
- **Reports** — everything ever sent, split into ideas and problems. The dialog
  shows what arrived in each project over the last thirty days.

## Needs you

One list, most urgent first, and nothing in it that is zero:

- comments and reports waiting for review — late after two days;
- published reports with no team reply — late after seven days;
- confirmed problems with no issue, on a project whose organization has a
  forge: work the team agreed was real that nobody has been given;
- deliveries the server gave up on after trying again — a notification or an
  issue that did not go out. Only the administrator is told, and it leads to
  the notification settings.

A late line is outlined in red and the rest in amber. Each line is a way into
the list it counted. With nothing to do it says so.

## The chart

Ideas and problems, one line each on one scale, for a week, a month or three
months. Move the pointer over a day for what arrived on it: both kinds and the
total. Days are counted in UTC, so a report sent late in the evening west of
Greenwich counts towards the next day.

## Projects and the rest

- **Projects** — a row for each, with its problems, its ideas and what waits in
  it. Press it for its figures, the forge of its organization and how many reports are linked to an
  issue, what its team is told through (the kind of channel, never its address
  or its token), and how far its ideas and its problems have got.
- **Recent reports** and **Most voted** — the newest six, and the five most
  wanted ideas; the dialog of the second shows twenty.
- **Breakdown** — three lists on one sheet. **Ideas by status** and **Problems
  by status** are kept apart, because they do not share a vocabulary: *fixed* is
  not what an idea becomes and *planned* is not what a problem does. Each reads
  in the order the work moves. **By moderation** is the third.

How many organizations and users there are is at the head of the page, only for
the administrator.

## Reports nobody answered

**Reports** has an **Unanswered** switch, and the address `/review?reply=none`
opens it. It means what the tile means: published and not finished. Combined
with a project, a kind or a search it narrows from there. An internal note is not a reply:
a report with nothing but notes is still unanswered.

## Notes and who is responsible

Two things about a report are the team's alone. Whoever reported it and whoever visits
the page are never told they exist.

**Internal notes.** At the head of the box where the team writes there is a choice, **Public reply**
or **Internal note**. A note joins the conversation in its own color with a padlock and the
words **Team only**, and it carries words, not pictures. It is not published, not sent to the
forge, not counted as a comment, and sends no notice to anybody. Everybody who works on the
project reads it; whoever wrote it and the administrator can edit and delete it. A closed or
rejected report still takes notes. When a duplicate is merged, its notes stay with it.

**The assignee.** Under the status, one person who looks after the report, chosen among
those who work on the project: the administrator, the owners of its organization and its
collaborators. Their name is under the date in the list, and the **Mine** switch
(`/review?mode=all&assignee=me`) leaves only yours. Whoever is given a report is told on their
own devices, if they turned that on (see [Notifications](notifications.md)); taking one
yourself tells nobody.

When somebody stops working on a project, or their account is disabled or deleted, their
reports there are left without an assignee. Where only one person works there is nobody to choose,
so the assignee and **Mine** are not shown; notes are.

Both travel in the project's JSON export, in fields of their own (`notes` and `assignee`), so
read a file through before giving it to somebody outside the team.

## Over the API

The panel reads three things; each needs a role anywhere and answers over the
projects the account may triage.

```sh
# The overview. days is 7, 30 or 90 and defaults to 30; anything else is 30.
curl -b cookies.txt "$BASE/api/overview?days=7"

# One row per project, with the same figures as the tiles.
curl -b cookies.txt "$BASE/api/overview/boards"

# Published and not finished, with no word from the team.
curl -b cookies.txt "$BASE/api/reports?reply=none"

# The ones you are the assignee of.
curl -b cookies.txt "$BASE/api/reports?assignee=me"
```
