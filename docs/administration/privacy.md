# What a visitor leaves behind

A portal is public, and the people who use it are strangers. This page says what
LastHelp keeps about them, so that you can tell them. **You run the instance, so
you are the one who answers for it** — this is what the software does, not legal
advice.

## What is stored

| What | Where | For how long |
|---|---|---|
| What the reporter wrote: title, description, the answers to the form | The database | Until your team deletes it, or whoever sent it does while it waits for review. Once approved it is public. |
| The reporter's **email** — *only if you configured a mail relay* | The database | Until the report closes, and the reporter has been told so. Then it is erased. |
| A hash of the secret link the reporter keeps | The database | As long as the report exists. It is a hash, so a copy of the database cannot be used to reply as the reporter. |
| A vote | The database, against a random identity, never an address | As long as the report exists. |
| A **picture** the reporter attached | The database, drawn again from its pixels, so the place and the camera a photo carries are not kept | Seen only by your team and the reporter until approved. Erased thirty days after the report closes, or at once if it is rejected, marked as spam or deleted. |
| An **internal note** the team writes on a report | The database | Until its author or the administrator deletes it, or the report is deleted. Only the team sees it. It may be about the person who reported, so it counts if they ask what you keep about them. |
| The **picture of a team member**, if they chose one | The database | While the account exists. It is shown beside their replies on public pages, so a visitor sees it. Somebody who has chosen none, and everybody who is not on the team, is shown a default figure instead. |
| For each **sign-in of a team member**: the browser and system it came from and the address it was last used from, so they can see where they are signed in (**Active sessions**) | The database, beside the session | Until the session ends: signing out, closing it from **Active sessions**, a password change, or thirty days unused. Visitors who do not sign in have no session. |

Without a mail relay (`LASTHELP_SMTP_HOST`) the "tell me when this changes"
option is not even offered, so **no email address is stored at all**.

Following a project with Atom stores nothing about the reader.

## What is *not* stored

- **The visitor's address.** It is never written to the database. The rate limits
  that slow a flood keep it in memory, grouped by network block (`/24` for IPv4,
  `/64` for IPv6), and it is gone when the server restarts. LastHelp writes no
  access log of its own. Only a team member's sign-in keeps an address, the one
  it was last used from, as the table above says.
- No account, no name, no profile, no analytics, and no third party — apart from
  the push service of a team member's own browser, if that person chose to
  receive push notifications (see [Notifications](notifications.md)).

## Cookies

| Cookie | Who gets it | What it is for | Lasts |
|---|---|---|---|
| `lasthelp_csrf` | Every visitor | Refuses a form submitted from another site | The browser session |
| `lasthelp_voter` | Whoever votes | A random, signed identity, so one browser counts once | One year |
| `lasthelp_session` | Your team, after signing in | Keeps them signed in | Thirty days since last seen |

All three are needed for something the visitor asked for or for security, and
none carries personal data. In general that kind of cookie does not need a
consent banner; confirm it for your own country.

## What stays in their browser

The theme and the language somebody picks are kept in their browser's own storage, so the next
visit looks the same. What somebody starts typing on the front page is carried to the report
form in the tab's storage, and dropped once the form reads it or the tab is closed. None of it
is sent anywhere else.

## Where your visitors find your notice

Add a link to it in the footer of the front page, from the front page editor.
The same footer ends the other pages a visitor reaches, such as a project, its
report form and a report, so somebody who arrives straight at a project can read
your notice before sending anything. The panel, the review screen and the setup screens have none.

## What is yours to check

**The proxy in front of LastHelp logs more than LastHelp does.** nginx, Caddy,
Traefik and tunnels often write the visitor's address, the path and the time to
an access log, and keep it as long as they are configured to. That log is yours,
not LastHelp's. Look at how long it lives, and turn it off or shorten it if you
do not use it.

If your proxy does log, or you run a mail relay, say so to your visitors in one
sentence on your own page. For example: *"Reports are public once approved, with
their pictures, which are erased thirty days after the report closes. If you
leave an email it is used only to tell you when the report closes, and erased
then. Our server may record your address for a few days for security."*
