# Reports, the queue and the roadmap

What happens to a report once somebody sends it: what its sender can still do, how
your team decides on it, and where it ends up.

## The queue

![The moderation queue](../images/queue.png)

Everything waiting is decided in **Reports**, the icon in the top bar: every
project you work on in one list, the report beside it, and three buttons —
publish, reject, and spam. The arrow keys move down the list. It opens on what
is waiting when something is, and on **History**, every report, otherwise.

The **History** tab is the archive: every report ever sent, found by its words or
narrowed in four ways that sit together above the list: **No team reply**, a button that is always in sight; the
**Filters** menu, where you tick as many moderation states and statuses as you want, choose a type, a date
(the last day, week or month, or older than a month, by the day of the last change of status) and, under Closed, a result, and press **Apply** to apply them together; the **Project** button, to choose one
project among many, or all, and search for it by name; and an order button (recently updated, newest reported, oldest first, or most voted).
What is chosen shows under them as chips, each of which comes off by itself, and a line says how many reports
the list holds. On a phone the menus open as a sheet from the bottom. **All / Open / Closed**
splits the published reports the way the public page does, each with how many
it would show; under **Closed**, the menu adds **Completed** and **Declined**, which tell a delivery from a
report the team turned down. In the archive the list is grouped by project,
and a project's heading folds its reports away and opens them again; the
choice is kept in your browser. The queue tab has none of these: whatever waits is
shown, closed or not. Whatever you choose opens
beside the list as the whole report — edit its words, change its status, open
or link an issue where the project has a [forge connected](../forges/connecting.md), reply, edit or delete any comment on it, and, for the
organization's leads and the administrator, delete the report itself. Each project's page in the
panel opens the same screen filtered to that project.

The day beside a report's title is the day it was reported, and it never changes. Every change of
status is kept with its own day and listed under the report in a folded line, **Status history**, that opens
when you press it: reported, then each status the team moved it to. Choosing the status a report already
has changes nothing. The list is ordered by **Recently updated** unless you choose another order: what
changed status last comes first, and a report nobody has moved sits where its day of report puts it.
The date filter, **Oldest first** and the age on each row count from that same day, so a report moved
yesterday is in "the last day" and is not old; **Newest reported** is the one order by the day of report. A report that was moved before this existed shows no history for those changes, because
the days were never kept; one that had been closed keeps the day it closed, and the history is exact
from then on.

To decide many at once, press **Select** above the list: the reports that are waiting get a box, a row is ticked
instead of opened, and a bar at the foot of the list says how many are chosen and offers **Publish**, **Reject** and **Spam**
for all of them (**Select all** ticks every one in view). Rejecting and marking as spam ask once more before they act.
Only what is waiting can be ticked; a project you do not work on is skipped, and the notice says how many were
applied and how many skipped. Together with the filters it is the way through a long queue: filter to a project or to what
is older than a month, tick the lot, and decide it.

Comments wait in the same place, listed under the reports with the report each
one was written on. They are held for the same reason: the page tells whoever
writes one that a person will read it before it appears, and a portal where a
stranger can publish straight onto somebody else's report is a portal you would
have to watch. Your own replies are not held — you are the person.

A report opens with everything that can be done to it: its status, its issue,
the conversation and merging it into another.

![A report open in the panel](../images/item.png)

## Changing or withdrawing a report

While a report waits for review, whoever sent it can change it or delete it from
their follow link: the pencil and the bin at the top of the report, the same two
your team has.

- **Changing** opens the form it was sent with. The title, the description, the
  answers and the pictures can change; the type and the email address cannot. The
  new text goes through the same anti-abuse rules as a new report.
- **Deleting** removes the report with its pictures and messages. It cannot be
  recovered.

Both end as soon as your team does anything with the report: publishing,
rejecting or marking it as spam, setting a status, replying, editing it, merging
it, creating or linking an issue, reviewing one of its messages or removing one
of its pictures. A status put back to new does not give them back.

If the reporter changes a report while you have it open, **Publish** is refused
and the new text is shown, so nothing is published that nobody read. Publishing
several at once leaves the changed ones waiting.

### Messages

Whoever reported can also change or take back **their own messages** on that
report, from the same link, until your team closes the report — done, declined or
closed — and not only while it waits. Working on it, confirming it or planning it
does not end this. The pencil and the bin sit on each of their messages, and
what they wrote that is not on the page yet is listed to them under **Your
messages waiting for review**. Changing a message puts it back in your queue to
be read again, even if it was already published: it leaves the page until you
publish the new words. A message you turned down stays turned down, a visitor's
message is not theirs to change because they have no link, and your team's
replies are never theirs.

If a message is changed while you have it open, **Publish** is refused and the
new words are shown, as with a report.

### Version, steps and your own questions

Your team can change the answers to the report's questions — the version and the
steps of a problem, and the project's own questions — in the same form as its
title and description (the pencil on the report). It needs the same permission as
editing the words: **Collaborator** on that project, or more. Nothing there is
required, so a report sent before a question became required can still be
tidied; an answer to a question the project no longer asks is kept as it was.

## Votes are a signal, not a ballot

A voter is a random identity in a signed cookie, never an address — behind a
household router or a mobile carrier the address is shared, so keying votes on
it would let one neighbor spend everybody else's vote and make a whole office
count as one person.

The honest consequence: clearing the cookie allows a second vote. That is a
documented limit rather than a defect. The alternative is asking people to
create an account, which is the thing this product exists not to do, so treat a
vote count as a signal of what is popular rather than as a count of people.

**An answered idea stops taking votes.** When you mark an idea done, declined or
closed, its page keeps the number and loses the button, and a vote can no longer
be given or taken back, so the count is what people wanted when you answered.
Reopen the idea and voting opens with it.

**An answered report stops taking comments, after a grace of 48 hours.** For
visitors it is the same moment votes stop, for an idea and for a problem: the thread
stays on the page, the comment form is replaced by a line saying it is closed,
and a comment sent from a page opened earlier is refused. The person who
reported it, holding their follow link, and you keep the form for 48 hours after
the answer, with a line saying until when: an answer is rarely the end of the
exchange, and the reporter is the one who can say whether the fix worked. After
that the conversation closes for everybody. Answering again starts the 48 hours
again; reopening the report opens the conversation at once. Pictures follow the
same rule as the message they go on. You can still edit or delete what is
already there.

**What you close stays where people can read it.** A declined idea or a problem you
could not reproduce moves to the board's **Closed** view with its votes and its
thread, and the status says what you decided: a completed one is solid and green,
a declined one has a dashed edge and a hollow dot. The Closed view has two lanes,
**Completed** and **Declined**, each with its count. **Open** and **Closed** are
two tabs above the search box, each with how many it holds. Beside the search box
**All**, **Problems** and **Ideas** choose the type in one press, once you are
looking at Closed the **Filters** button offers **Completed** or **Declined**, and the last button orders
it by newest or by votes. What is chosen shows underneath as chips that come off
with one press, and the choice is in the address, so it can be sent. The tiles
above only say the numbers; the one for the roadmap is the way to its page, and
it says how much was completed, because that is the work somebody new wants to
see. It is also what somebody
sees when they start typing the same thing: the similar reports under the title
include closed ones with that status, and the line beside them says a closed
report takes no more votes, so they read what was decided before asking again.

Votes are there to point you at what people want, not to decide it. Anybody can
vote again by changing browser, clearing cookies or changing address, and that
is accepted: the voter cookie lasts a year, and past that the number is still
only a guide.

## Pictures

A screenshot is often the quickest way to show a problem, so a report can carry
pictures.

- **Who adds them.** The person reporting, on the form — up to **five** — and on
  their own follow-ups, up to **three** each, with their secret link. Your team,
  on its replies, up to three each. A visitor's comment carries words only.
- **What happens to them.** The browser makes each one smaller before it is sent.
  The server then draws it again from its pixels, at most 1600 pixels on its
  longest side plus a small copy for the report page. Anything else the file
  carried is not kept: the place a phone photo was taken, the camera, anything
  hidden after the image.
- **Who sees them.** A picture waits with what it belongs to. Until you approve
  the report, or the follow-up, only your team and the reporter see it, even
  with its address. That is the moment to look at each one: you can **take out a
  single picture** and approve the rest, because a report can be right while one
  screenshot shows something it should not.
- **Taking one back.** The reporter can remove their own from their report's
  page. Your team can remove any.
- **When they go.** Thirty days after a report is closed, so reopening it in that
  time loses nothing. At once when a report or a message is rejected, marked as
  spam or deleted. When you fold a duplicate into another report, the pictures on
  the duplicate move to the one that stays.
- **Limits.** Twenty pictures per report, counting every message on it, and
  2 MB per picture as it arrives. The whole installation keeps at most 512 MB of
  pictures. When that is full, new ones are refused with a message that says so.

Each project has a switch for this in its settings, **Images**, on by default.
Turn it off and the forms stop offering pictures.

Pictures live in the database, so a backup includes them. A project's
[JSON export](backups.md#taking-your-data-with-you) does not.

## The roadmap

The roadmap page is **in progress**, **planned**, **completed** and **declined**,
and all four are always drawn — showing only the ones with something in them
leaves a reader working out which they are looking at. A confirmed problem and a
planned idea share *planned*, and completed problems and completed ideas share
*completed*.

- Four tiles at the top count the lanes, with how many ideas and how many problems.
  They only say the numbers: on a phone the lanes follow one another.
- A search box and **All**, **Ideas** and **Problems**, in one press, narrow every lane at once, and the dialog a lane opens starts from the same words and filter.
- *Planned* is ranked by votes and shows the first six; *completed* is grouped by
  the month each thing was completed in and shows the newest six, within the
  latest two months; what is in progress shows six cards. Each lane that has more has a **Show
  more** button, which opens the lane whole in a dialog, with a search over every item in it,
  the same **All** / **Ideas** / **Problems** choice, an order menu (most voted, or newest), a page at
  a time. The page itself stays a screen or two long however many reports
  there are.
- **Declined** is shut until somebody asks for it: the page is about what is going
  to happen. What was declined is public already, on the board under *Closed*, and
  the reply on each report is where the team says why.

The page loads the first hundred of each lane; the dialog reads the rest from the
server. The front page's roadmap module shows the first four of each.

A project can keep its roadmap to the team: with **Public roadmap** off, its
roadmap page and the tile that leads to it are the team's alone, it is left out
of the front page's roadmap and of the sitemap, and anybody else who opens its
address finds nothing there. The board itself stays public.

![The roadmap](../images/roadmap.png)
