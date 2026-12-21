# Changelog

Every released version, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

An entry is written when a stable is cut. A beta is not a released version: it
gets its own release page, with the same sections, and its changes reach this
file with the stable that carries them.

1.0.0 is the first stable release, so its entry describes the whole product
rather than a change from an earlier version.
## [1.4.8] - 2026-12-21

### Changed
- **On a project's public page, Newest lists what changed last.** In Closed, the report closed most recently comes first even when it was reported long ago, and the day beside each report is the day of its last change of status, not the day it was reported. A report nobody has moved still shows the day it was reported.
- **The way to the public site is first in the panel menu**, as a button in the accent colour so it is found. On a phone it is left out of the strip, because the logo in the bar already leads there.
- **A new update shows as a red dot in the panel strip on a phone**, without the words, which did not fit.

## [1.4.7] - 2026-12-21

### Changed
- **The status history under a report is folded into one quiet line** that opens when pressed, instead of a block always in view.
- **The date filter and "Oldest first" in the team's reports list count from the last change of status**, the same day the rows show and the list is ordered by. A report moved yesterday is now in "Last 24 hours" and is no longer old. "Newest reported" is still the order by the day of the report.

## [1.4.6] - 2026-12-20

### Added
- **Every change of status is kept with its own day.** Under a report, on its public page and in the team's pane, a status history lists when it was reported and each status the team moved it to, with the day of each one. The day beside the title is still the day it was reported and never changes.
- **A new order in the team's reports list: Newest reported**, which orders by the day of the report.

### Changed
- **The team's reports list opens ordered by what changed last** (Recently updated), and the age on each row counts from its last change of status. A report nobody has moved sits where the day it was reported puts it. The public board and the roadmap still order by the day of the report.
- **Choosing the status a report already has is no longer a change**: it adds nothing to the history and keeps the day of the last real change.
- **Reports moved before this version have no history for those changes**, because the days were never kept. One that had been closed keeps the day it closed, and the history is exact from here on.

## [1.4.5] - 2026-12-15

### Added
- **Whoever reported can change or take back their own messages** from their follow link, until the team closes the report. A change sends the message back to the team to be read again, and what they wrote that is not on the page yet is listed to them with the same pencil and bin.
- **The team can change the answers to a report's questions** — the version and the steps of a problem, and the project's own questions — in the same form as its title and description, with the same permission.

### Changed
- **Publishing a message that changed after it was read is refused**, and the new words are shown, as already happens with a report. A refused publication no longer counts as the team acting on the report.

## [1.4.4] - 2026-12-15

### Added
- **Whoever sent a report can change it or delete it** from their follow link while it waits for review, with the same pencil and bin the team has. The title, the description, the answers and the pictures can change; the type and the email address cannot. It ends as soon as the team does anything with the report.
- **Publishing a report that changed after it was read is refused**, and the new text is shown, so nothing is published that nobody read.

### Fixed
- **The review queue now recounts after every decision**: a project with nothing left waiting leaves the list, the numbers on its heading, the tab and the top bar follow, and "Show more" no longer skips reports.

## [1.4.3] - 2026-12-14

### Security
- Built with Go 1.27.5, which fixes GO-2026-7052 in the Go standard library: excessive CPU use in `ReverseProxy` when a backend sends a very large number of trailers. The binaries and the container image are built with it.

## [1.4.2] - 2026-12-07

### Fixed
- **A footer too narrow for one line** is now a centred stack, with the name, the text, the links and the credit each on their own line. A wide screen looks as before.
- **A long name in the top bar** stays on one line and is cut short with an ellipsis, instead of breaking over several lines and running out of the bar.

## [1.4.1] - 2026-12-07

### Changed
- **The footer of the front page now ends every page outside the panel**, such as a project, its report form, a report and the sign-in page, so its links, a privacy notice among them, are always at hand. It is the same footer, with the same text and choices, and there is nothing to set up. The panel, the review screen and the setup screens have none.

## [1.4.0] - 2026-11-26

### Added
- **Two-step sign-in with an authenticator app.** Turn it on in Profile, scan the code or type the key, and confirm with a code from the app. Turning it on hands over ten single-use recovery codes. An administrator can remove the second step for a user from Users.
- **Passkeys.** Sign in with the device's own lock (fingerprint, face, PIN or security key) instead of the password. A passkey is named after the browser and system it was made on, and can be removed from Profile. Passkeys work on HTTPS by name, and on `localhost` while testing.
- **Sign-in through a proxy that already signs people in**, such as Authelia, Authentik, oauth2-proxy, or Caddy and Traefik with `forward_auth`. It is off until `LASTHELP_AUTH_PROXY_HEADER` and `LASTHELP_AUTH_PROXY_TRUSTED` are set, and it only ever opens sessions for accounts that already exist.
- **Active sessions.** Profile lists where the account is signed in, and any session can be closed from there. Sessions open in a dialog that shows which ones are in use now.
- **Projects with their own form and roadmap.** One form creates a project and changes it. Each project chooses whether it takes votes, offers a public roadmap of its own, asks its own questions on the report form, and whether its problem form asks for a version and for steps.
- **Lockout after repeated wrong passwords.** Five wrong passwords for one name within a minute lock that name for five minutes.
- **`lasthelp password reset <username>`** sets a forgotten password from a terminal on the server. It asks twice without showing what is typed.
- **Administrators are told when a newer version is out**, through a notification channel, with a switch that is off until it is turned on.
- **A sitemap** at `/sitemap.xml` lists the public organizations, boards and roadmaps. It needs `LASTHELP_PUBLIC_URL`; without it there is no sitemap.
- **Help behind an "i"** beside each field and setting, and a proper header on organization and project pages.
- **The server details in About** show the processor's temperature where the machine has a sensor, and the cores beside its use.
- **A proxy or tunnel in front is asked about during installation**, and noticed when nobody declared one. The notice says where to change the setting and what to run, with a button that copies each line.

### Changed
- **An update no longer closes the port while the server restarts.** The process being replaced hands its listening socket to the new one, so a proxy in front sees requests answered and not refused.
- **The copy of the database taken before an update** is a consistent snapshot, checked before it counts. The three newest are kept.
- **After an update, the binary it replaced stays beside the new one** as `<binary>.old`.
- **What needs the administrator is in one card in About**, and the server's details are one button away.
- **Plain HTTP is noticed only when somebody signed in uses it**, not for a probe.
- **Each language uses one plain vocabulary for any team**: projects, problems and ideas.
- **The team's archive is kept out of search**, and pages that are private say so in the page as well as in the header.
- **An address that leads nowhere answers 404**, with the Not found page, instead of 200.
- **Built with x/crypto 0.59.0**, which clears the last advisory `govulncheck` listed.

### Fixed
- **A project that takes no votes** no longer offers a way to rank by them or draws a count.
- **A link to a roadmap its team keeps private** is no longer sent to anybody who could not open it.
- **The version card** keeps the room of an update card, so its button sits at the same distance as the status.
- **The attention card's Enter** goes through the same key handling as every other key in the page.
- **On a phone, the menu band keeps its place**, with sign out pinned in its corner. A card's action drops below its title when the two do not fit.
- **A passkey** is drawn as a quiet key beside Sign in, not as an icon inside the username field.
- **An installation that cannot replace its own program** says to update the image instead of failing halfway.
- **Sizes are counted in thousands**, as the units they are written in.

### Security
- **Two-step sign-in and passkeys** protect the account even when the password leaks.
- **Lockout after repeated wrong passwords**, from any address.
- **Sessions can be closed one by one** from Profile.

## [1.3.8] - 2026-11-23

### Added
- Administrators can be told when a newer version is out. Under Notifications, in the card for the server's channel, the switch New versions (off until you turn it on) tells them through that channel: push to the administrators' own devices, in the language of each account, or ntfy, Gotify, mail or a webhook. The server looks every hour while it is on and as soon as you turn it on, says each version once, and counts a version as told only when the channel took it.
- `lasthelp password reset <username>` sets a forgotten password from a terminal on the machine the server runs on. It asks twice without showing what is typed, needs at least ten characters, and closes that account's sessions. In a container: `docker exec -it lasthelp lasthelp password reset <username>`.
- Five wrong passwords for one name inside a minute lock that name for five minutes, from whichever addresses they come, and the right password is refused while it lasts. At most two passwords are checked at once, so a burst of sign-in attempts cannot become a burst of memory.
- `/sitemap.xml` lists the public organizations, boards and roadmaps, and `robots.txt` points at it. It needs `LASTHELP_PUBLIC_URL`; without it there is no sitemap. What is private is not in it.
- After an update, the binary it replaced stays beside the new one as `<binary>.old`.

### Changed
- An update no longer closes the port while the server restarts: the process being replaced hands its listening socket to the new one, so a proxy in front sees requests answered and not refused.
- The copy of the database taken before an update is a consistent snapshot, checked before it counts, and the three newest are kept. It used to be a copy of the file, which could miss what was written since the last checkpoint and still look like a database. Restoring one now says to remove the old `-wal` and `-shm` files.
- Push notifications about a report ask the push service to deliver them at once.
- The team's archive at `/review` is kept out of search, the pages that are private say so in the page as well as in the header, and `robots.txt` no longer forbids the addresses that carry a noindex, which is what stops a crawler from ever reading it.
- An address that leads nowhere answers 404, with the same page that draws the Not found message, instead of 200.
- Each language uses one form of address and one word for a report, and the place where the forge is asked for names the hosts it means: GitHub, GitLab or Gitea.
- Built with x/crypto 0.59.0, which clears the last advisory `govulncheck` listed.

### Fixed
- Words added to the word list in the same moment are all kept. Twenty added at once used to leave one to four.
- The Enter that confirms a word typed with an input method no longer acts as a key press.
- The Open and Closed tabs of the team's archive no longer cut the word Geschlossen in a phone's width.

## [1.3.7] - 2026-11-16

### Changed
- Notifications have one page for the whole team, under Your account in the menu, and no longer live in the profile. It holds the list of devices and, for the administrator, the channel of the server. An owner or a collaborator sees the devices; an account with no role is not offered it.
- A repository created while the server has a channel starts on it. The repositories that already exist are not moved, and choosing the server channel in one of them is still its own decision.

### Added
- When a repository of your scope tells its team by push and this browser is not on the list of devices, the overview says so under "Needs your attention" and links to the Notifications page.

## [1.3.6] - 2026-11-15

### Changed
- On the overview, a repository's card shows its published bugs and ideas, each with its icon and its number, instead of its published reports and its votes. A vote is a sign of interest and not a size of work, and the bulb meant an idea everywhere else on the panel. The name of each one is its tooltip.
- The reports tile of the overview does the same: bugs, then ideas, each as an icon and its number, together at the end of the line.
- Notifications about one repository share a tag, so they stack as one entry per repository, the latest on top, and each new one still alerts. They carry the small status-bar mark of the app.

### Fixed
- A browser that was forgotten while it still holds its subscription and its permission is listed again the next time the panel opens on it. To switch a device off for good, turn push off on that device itself.
- The devices of an account are pushed to in parallel instead of one after another.

## [1.3.5] - 2026-11-11

### Added
- The menu of filters is laid out as cards, one per group, all the same height and in one row, with a separator between options, a count of how many are ticked in each group, and a footer with Clear and Apply. On a phone it comes up from the bottom as a sheet that can be dragged down to close, like a native app.
- The team's archive can be narrowed by date: reports from the last day, the last week, the last month, or older.
- Several waiting reports can be decided at once: Select, tick the ones you want, and publish, reject or mark them as spam together. Rejecting and spam ask for confirmation once, only reports still waiting for review can be ticked, the ones you are not allowed to decide are skipped and counted, and a single request carries up to 100.

### Changed
- No team reply is a switch aligned with the other controls of the filter bar, instead of a button that looked like one more menu.
- Pending review is now Pending, short enough to read on one line in every language.
- Built with Go 1.27.4, which fixes GO-2026-6859, a crash of the HTTP server in the standard library.

## [1.3.4] - 2026-11-10

### Fixed
- In the team's archive, the menu of the order button was hung from its right edge while the button sits at the left of the column, so the menu ran off the screen and its options were cut. Every menu of filters and order now opens toward the side where there is room, whatever the screen and whichever way the language is written.
- The order button is on the same row as Filters and Repository, and No team reply sits under them, instead of the order falling alone on a second row.

## [1.3.3] - 2026-11-10

### Added
- In the team's archive, several statuses and several moderation states can be ticked at once in the Filters menu and applied together with one button, each one with a chip of its own that comes off by itself. The address carries them, so a view can be sent, and an address from before still works.
- The archive can be ordered: newest first, oldest first (what has waited longest) or most voted.
- The archive says how many reports the list holds under everything chosen, and announces it to screen readers.
- Choosing a repository is a button of its own beside the filters, for a team with many: it says which one is chosen, and has a box to find one by name. The groups of the Filters menu are spread across columns so every one is in sight, and each scrolls on its own when it is long.
- No team reply, the question a team asks all the time, is a button that is always in sight.

### Changed
- Ideas that shipped and bugs that were fixed are one status, Completed, in the archive's filter too: choosing it finds both and counts both, instead of listing the word twice.
- The type, All, Bugs and Ideas, is a choice in sight on a repository's page and on the roadmap, one press, and no longer something to find inside a menu.
- On a phone the menus of filters and order open as a sheet from the bottom, over the page, instead of a floating menu that could run off the screen.

### Fixed
- With No team reply on, the archive said All, with the count of everything, while the list was of what is still open. The tab that is on and the count now say the side the rows are of.

## [1.3.2] - 2026-11-10

### Changed
- Every list is searched and narrowed the same way, on the public pages and in the team's panel: the search box first, a Filters button that opens a menu of what can narrow the list and says how many filters are on, an order button where the list has one, and what is chosen shown underneath as chips that each come off with one press. It replaces the loose rows of buttons and selects, which crowded each other as soon as there were many. It is the board of a repository, the roadmap and the dialog each of their lanes opens, the team's Reports (type, moderation, status, repository, result and whether the team has replied, in one menu) and the word list of Anti-abuse.
- On a repository's page, Open and Closed are two tabs above the search with how many each holds, instead of having to press the tile that counted them. The tiles only say the numbers now, and the one for the roadmap, which is the way to its page, stands out and leads with what was completed, so a board with work behind it no longer looks empty.
- **Completed** is the word for what was done, in place of Shipped and Fixed, in the twenty languages, on the front page's sentence and in the documentation. What a closed board holds is called **Completed** and **Declined**.
- The roadmap's completed and declined lanes show six rows in all while they are shut, newest first, however many fall in one month; Show more opens the lane whole. Planned and Completed share the width equally, and the boxes that hold the lanes are filled like every other card on the public pages.

## [1.3.1] - 2026-11-09

### Changed
- The shipped and declined lanes of the roadmap show six rows in all while they are shut, newest first, however many fall in one month. A busy month used to make the page as long as the month; what is left is one press away on Show more, which opens the lane whole in a dialog with its own search, filter and order.
- Planned and Shipped share the width of the roadmap equally instead of one being wider.
- The boxes that hold the lanes, on the roadmap and on a repository's page, and the tile that leads to the roadmap are filled and shadowed like every other card on the public pages. They were left clear, and the glow of the page showed through them.

## [1.3.0] - 2026-11-09

### Added
- An organisation or a repository can be private. A private board answers the public with the same "not found" as one that does not exist, on every page, form, feed, vote, comment, picture and search; the administrator, the organisation's owners and the repository's collaborators still see it. Lists mark what is private, and nothing already published changes: every existing board stays public.
- Push notifications for the team. Each person turns them on for their own browser in their profile, and a new report or a comment waiting for review arrives as a notification written in the language of that account. It reaches the administrator, the organisation's owners and the repository's collaborators, and nobody else. Push goes through the browser vendor's push service, the only notification that passes through a third party, and it is off until somebody turns it on.
- A new front page for the panel: what waits and for how long, who got no answer, how fast the team answers, a chart with a line per kind and a range of a week, a month or a quarter, and each repository's own detail, each of them opening in a dialog.
- A new roadmap page: four tiles with their numbers, In progress, Planned, Shipped and Declined, a filter by kind, a search, Planned ordered by votes, Shipped by month, and Declined shut until it is asked for. Every lane can be opened whole in a dialog with its own search, filter and order.
- A new repository page. The reports read in lanes, ideas and bugs side by side, or done and not done when looking at what is closed, each lane limited to a few rows with a dialog to read, search and order all of it. The tiles at the top hold the numbers, open and closed with what was done and what was not, and the roadmap is a tile that leads to its page.

### Changed
- A notification channel the whole team reads says what arrived with a mark, a report or a comment, instead of a sentence in one language, and its title is the board's name. A webhook receives that mark as a `kind` code.
- Ideas and bugs share one vocabulary of states, including In progress and Declined for bugs, and every screen says it the same way.
- What a board accepts, and whether an organisation or a board is private, are switches on a row, like the rest of the panel's settings.
- The list of organisations no longer carries a rename icon: opening an organisation edits its name with the rest.
- Go 1.27.3, Bun 1.4.4 and SQLite 1.61.0, with the x/net module updated.

### Fixed
- The overview never cuts a label, lists a state even when nobody is in it, and is read in each of the twenty languages without a plural that does not agree.
- A month in an age is no longer written like a minute.

### Upgrading
- The database is migrated twice when the new version starts, once to add the private marker and once for the push devices. As with every update, the server keeps a copy of the database first.

## [1.2.7] - 2026-10-18

### Added
- The team is told when a comment is waiting for review. A visitor's comment, or a follow-up from whoever reported, now reaches the repository's channel, so it no longer sits in the queue unseen.
- Whoever reported something and left an address is written to when the team replies, and when the issue on the forge is closed or changes state, as they already were when the team changed a status in the panel.

## [1.2.6] - 2026-10-12

### Changed
- The third point of the front page says what a visitor gets: every report shows where it stands, from new to shipped, in the twenty languages. It used to say that reports can become forge issues, which an installation without a forge never has.

## [1.2.5] - 2026-10-12

### Added
- Replies and comments no longer draw initials. Everybody gets a picture beside their name: one figure in a light grey for whoever reported or commented, and the same figure with its colours turned round and a stronger grey for the team.
- A team member's own picture shows beside their replies on public pages, and in the panel's lists and menu. It is public, like their name already was; somebody who has chosen none keeps the default.

### Fixed
- What a stranger wrote is made inert before it reaches the forge. An issue body is read there as Markdown, so a mention notified people, an image loaded from a host the writer chose, a link hid its destination and, on one forge, a line starting with a slash could run a command. The report text and every answer now have those characters escaped, with code left exactly as written.

## [1.2.4] - 2026-10-11

### Added
- The archive tab, now called History, splits the published reports into All, Open and Closed, each with the number it shows. Under Closed, Done and Not done tell a delivery from a report the team turned down.
- In History, a repository's heading folds its reports away and opens them again, and the choice is kept in your browser.

### Changed
- The panel is laid on the page's own ground, with its menu and cards one step above it, in both themes, and the light background, the two text greys, the light border and the dark text are the values the rest of the family uses.
- Go 1.27.2 and x/net 0.60.0, which fix the standard-library and HTTP/2 advisories the vulnerability scan reports. The scan now runs before a release is tagged, so a release that reaches an advisory cannot be cut.
- The toolchain and dependencies are up to date: Bun 1.4.3, Docker CLI 29.9.0, buildx 0.38.0, and the Go modules crypto, image, net and SQLite.

### Fixed
- A team reply is signed with the name the account has now: renaming an account used to leave its earlier replies under the old name. Replies written before this version are matched to the account that holds their name today, and a rename claims the ones still signed with the name it leaves.

## [1.2.3] - 2026-10-07

### Fixed
- In Spanish, the status of a declined idea is "Descartado", agreeing with "Nuevo", "Planificado", "En curso" and "Entregado" instead of standing out as the only feminine one on the Closed tab.

## [1.2.2] - 2026-10-07

### Added
- On the **Closed** tab, two switches — **Done** and **Not done** — narrow the list to what was shipped or fixed, or to what the team declined or could not reproduce, each with its count. Pressing the one that is on shows both again, and the choice is kept in the address.
- The similar reports offered while somebody types a title now show what the team decided about a closed one, with a line saying a closed report takes no more votes, so it can be read before asking for the same thing again.

### Changed
- An idea the team does not take on is **Declined** and a bug it could not reproduce is **Couldn't reproduce**, translated by hand in all 20 languages. They were "Not planned" and "Can't reproduce".
- A closed "no" no longer looks like a delivery: a shipped or fixed report is green and solid, a declined one has a dashed edge and a hollow dot. A fixed bug used to be the same grey as a declined idea.

## [1.2.1] - 2026-10-05

### Changed
- A saved token or secret — a notification channel's token, an organisation's forge token and its webhook secret — is shown as dots: it is there, and which one it is cannot be seen, and there is no eye to reveal it. Write over the dots to replace it, empty the field to remove it, or leave the dots to keep it. The checkbox that removed a channel's token is gone.
- An organisation's forge token and webhook secret are changed one at a time: replacing one leaves the other, and an empty field keeps what is stored. Removing the token disconnects the organisation from its forge.

### Fixed
- Saving only the forge token, as the setup wizard does, no longer empties a webhook secret that was already stored.

## [1.2.0] - 2026-10-05

### Added
- An **Anti-abuse** screen under *This server*: the word list as a form and a list, with edit and remove in each row, a search and pages of ten, how many reports each word has refused, and how many submissions each check turned away, by repository.
- When an administrator rejects a report from the queue, the word that gave it away can be added to the list in the same step.
- A notification channel for the whole server, set once under *Notifications* and chosen by each repository in its own list. A repository that does not choose it is not affected.
- A **Send a test** button on notification channels, which says why a message did not arrive: a refused token, an address that does not exist, a service that cannot be reached, no mail relay, or an installation working offline.
- **Ctrl+K** (⌘K on a Mac) goes to the search box on every screen.

### Changed
- The word list matches whole words, so "ass" no longer refuses "class", and finds a word anywhere in a sentence in Chinese, Japanese, Korean and Thai, which have no spaces. Capitals and accents do not matter. A list written for the old matching may need a word or two added.
- A repository's notification form shows the saved address and recipient after saving. The token is never shown; leave it empty to keep the stored one, or tick the box to remove it.
- An answered report stays open to its reporter and to the team for 48 hours after the answer, and the page says until when. Visitors still cannot comment as soon as it is answered.
- A board's card on the front page counts every report it has had, answered or not, instead of only the open ones.
- The reports screen's search shortcut is Ctrl+K instead of "/", and the board page's search uses the same box as the rest of the product.

### Fixed
- Usernames can no longer contain `<`, `>`, `"`, `'`, `&` or control characters. Accounts that already have them keep their names.
- The address a reporter leaves must be one plain mailbox.
- In a narrow reports pane, the sentence beside the approve, reject and spam buttons was squeezed into a column of a few letters.

## [1.1.0] - 2026-10-03

A screenshot is often the quickest way to show a bug, so reports can now carry them. Installations update in place — from the panel, the installer or a new image — and keep everything they hold; the update adds the table the pictures live in.

### Added
- **Pictures on reports.** The person reporting can attach up to five screenshots to a report and three to each follow-up, and the team can add three to each reply. Nothing is shown until the team has looked, and it can take out a single picture and approve the rest. The server draws every picture again, so the place and the camera a photo carries are not kept.
- A picture opens large over the page, with the arrows to move between them and Escape to go back.
- A switch per repository for pictures, in its settings.
- Each repository card on the front page shows how many bugs and ideas are open, and the two kinds wear their colours wherever they appear.

### Changed
- An answered idea or bug takes no more votes, comments or replies. The thread stays, and reopening the report opens it again.
- Pictures are erased 30 days after their report closes, and at once when a report or a message is rejected, marked as spam or deleted.
- The limits on the words of a report count characters, not bytes: a report in Japanese or Chinese was refused at about a third of what English was allowed.
- After updating, every repository takes pictures. Turn them off in its settings if you prefer.

### Fixed
- Pictures can be added to the front page from Safari on a Mac or an iPhone.
- Long words with no spaces, like a pasted address or a log, stay inside the report's card instead of running off it, most of all on a phone.
- A vote or a comment on a report that was folded into another or turned down is refused instead of being accepted and lost.
- A build made between two releases is no longer offered the release before it as an update.

## [1.0.0] - 2026-09-29

The first stable release of LastHelp, a self-hosted feedback portal that speaks to your forge. There is no earlier stable to compare it with, so these notes describe what LastHelp is rather than what changed. Installations that followed the betas update in place — from the panel, the installer or a new image — and keep everything they hold. Two things are not there yet: a bridge to Bitbucket, and a screen in the panel for the anti-abuse word list and the refusal counts, which work and are set and read as the documentation describes.

### Added
- **Reporting without an account.** Anybody can send a bug or an idea from one form. What they get back is a secret link to their own report, which is why no sign-up is needed.
- **Bugs and ideas as two journeys.** A bug is asked which version and how to see it happen, and is not voted. An idea is one sentence, gathers votes and ranks by them.
- **Similar reports while typing**, so the same problem gathers votes and comments instead of duplicates.
- **A public board per repository**, with open and closed reports apart, filters and search kept in the address, and a page at a time.
- **A roadmap nobody maintains.** Three columns built from the state of each report, so it cannot go out of date.
- **Reports, the team's one screen.** Every repository you work on in one list, with the report beside it: publish, reject or spam with a key each, edit its words, change its status, reply, edit or delete any comment, merge a duplicate, or open or link a forge issue. The same screen is the archive of every report ever sent.
- **An overview** of the last thirty days, the most wanted ideas, the newest reports and the work per repository, each number leading to the list it counts.
- **Organisations and repositories with two levels of trust.** A lead runs an organisation, its forge token and its repositories. A collaborator triages the repositories they are given and never sees the token. Both can carry an icon.
- **A front page you compose** from bands of modules — the repositories, the most voted ideas, what was resolved, statistics, links, and your own words and images — arranged on a grid in the page itself.
- **A bridge to GitHub, GitLab, Gitea and Forgejo**, including forges on your own network. A report becomes an issue or is attached to an existing one, and follows it when it closes or reopens. Work goes through a queue with backoff, so a forge that is down delays an issue instead of losing a report. Running without a forge is supported.
- **Notifications** for the team through ntfy, Gotify, a webhook or mail, per repository. Reporters can follow an Atom feed that needs no account, or leave an email when a mail relay is configured; the address is deleted when the report closes.
- **Anti-abuse without a third party.** A signed single-use form token, a timing window, a honeypot, rate limits by address and network block, duplicate and link heuristics, an operator word list, and a breaker that closes a repository for a while. Nothing is published without a person, and every refusal is counted by layer.
- **Signed releases and a verified updater.** Checksums are signed with Ed25519. The updater in the panel checks the signature and the checksum, makes the new binary prove it runs, refuses one older than the database and takes a backup before it swaps, showing each step.
- **One binary, one SQLite file.** A one-line installer with a hardened systemd service, `--uninstall` and `--purge`, and Docker images for `linux/amd64` and `linux/arm64`.
- **Twenty languages**, translated by hand, with right-to-left layout for Arabic, Persian and Urdu.
- **Installable as an app** from the browser when served over HTTPS.

