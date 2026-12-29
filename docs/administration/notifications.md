# Notifications

Two audiences with different needs, and one notifier for both would be wrong for
one of them.

## Telling your team

Without this the portal dies quietly: nobody opens a moderation queue every day
on the chance that it has something in it, so it fills, and a portal full of
people talking to nobody reads worse from outside than no portal at all.

A channel hears about two things: a **new report**, and a **comment waiting for
review** (a visitor's, or the reporter's own follow-up), so nothing sits in the queue
unseen. A team reply does not notify the team: it was written by the team. Neither does an
internal note.

Configured **per project**, so one project can go to one room and another somewhere
else. Nothing applies to a project that already exists by itself: a channel everybody is
signed up to without choosing it is a channel everybody eventually silences, and an
installation that updates does not start telling a team something it never chose to hear.

The one exception is a project made **after** the administrator has set a channel for the
server (under **Notifications**, **The server's channels**): it is created with
**The server's channels** already on its list, and the project can keep that, add others
or remove it. If the server has no channel when a project is made, the project has none.
Projects that existed before are not moved.

A project, and the server, each have a **list of channels**, up to ten. Several can be
of the same kind, two ntfy topics for instance; **Push** and **The server's channels** can be
on a list once. In the panel, on the project's page (**Organizations**, the organization,
the project, then **Notifications**), press **Add channel**, pick a kind and it asks only
for what that kind needs. Open a channel on the list to change or delete it.

Each channel on the list says when a message last went to it and, if that one did not
arrive, why. Each gets its own message: when one fails it is tried again alone, and the
others are not told twice.

The address and the recipient are shown again once saved, so you can check them. A saved
token is shown as dots: it is there, and which one it is cannot be seen. Type a new token
over the dots to replace it, or empty the field to remove it; leave the dots as they are
and the stored one is kept. It was typed for one server: change the address to another host,
port or scheme and the token has to be typed again, so that it is never sent somewhere new.

**Send a test** sends a message through what is on the form, using the stored
token if you left that field empty, and says why when it does not arrive: the
service refused the token, the address does not exist, it could not be reached,
or the server has no mail relay or is set to work offline.

Over the API, which is what the panel calls (`POST` adds a channel; `PUT` and `DELETE` on
`…/channels/{id}` change and remove one; `GET …/panel` lists them with their ids):

```sh
curl -X POST "$BASE/api/orgs/acme/repos/atlas/channels" \
  -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF" -H 'Sec-Fetch-Site: same-origin' -b cookies.txt \
  -d '{"kind":"ntfy","url":"https://ntfy.sh/your-private-topic"}'
```

| `kind` | Needs | Notes |
|---|---|---|
| `ntfy` | `url`, optional `token` | The topic URL. Title and click-through go in headers |
| `gotify` | `url`, `token` | The server address; `/message` is appended |
| `webhook` | `url`, optional `token` | Posts `{"title","body","url","kind"}` — point it at Matrix, a bridge, a script |
| `smtp` | `to` | Uses the relay configured on the server |
| `push` | — | The browsers of the team: see [Push notifications](#push-notifications) |
| `server` | — | A project only: every channel the administrator set for the server |

### Push notifications

The **Push** channel tells the team on their phones and desktops, with no page of
LastHelp open. It needs nothing typed in: add it to a project's list (or to the
server's) and then **each person turns it on for their own browser**, under
**Notifications** in their own menu, in the card **Notifications on your devices**. Until
somebody does, nobody is told anything. A person can turn on as many browsers as they like
(up to 20), see them listed, send themselves a test, and remove any of them.

**Notifications** is in everybody's menu who is on a team somewhere — the administrator, the
leads of an organization and the collaborators on a project — under **Your account**. It
holds that card for all of them. Only the administrator sees a second card there, **The
server's channels**, where the channels every project can choose are set. An account that
was given no role is not offered the page: nothing could reach it.

So that nobody has to go looking for it, the overview says **Turn on notifications on this
device** under *Needs you* to anybody whose team is told through Push, as long as this browser
is not on their list and could be. A browser that cannot take part, or that blocked the site,
is not told to turn anything on from there.

It reaches the administrator, the leads of the project's organization and the
collaborators on that project, and nobody else. A disabled account is not
told. Tapping the notification opens the reports.

**A report given to somebody** is the one notice that does not follow the project's channel. It
goes to that person's own devices and to nobody else, whatever the project uses, even if it uses
none: *Atlas: Assigned to you*, with the title of the report, and tapping it opens that report.
Somebody who has not turned notifications on for a device is not told, and finds the report under
**Mine** in **Reports**.

**It goes through a third party, and that is the one thing about it you should
know.** A browser that subscribes is given an address by its maker's push
service — Google's for Chrome and Android, Apple's for Safari and iPhones,
Mozilla's for Firefox, Microsoft's for Edge — and messages go there. They are
encrypted for that one browser, so the service carries them without reading
them, but it learns that a device was notified, and when. That is why it is off
until a project chooses it and a person turns it on. LastHelp only ever sends
to an https address on one of those services' own domains, and
`LASTHELP_OFFLINE` stops it.

What the page needs:

- **HTTPS**, or `localhost`. Browsers only allow push on a secure origin, so an
  installation reached at `http://192.168.1.20:8080` cannot use it.
- On an **iPhone or iPad**, LastHelp has to be added to the Home Screen and opened
  from there; Safari in a tab cannot receive push.
- Notifications **allowed** for the site in the browser. If they were blocked the
  page says so, and only the browser's own settings can undo that.

The signing key that identifies this installation to the push services is made the first time
anybody asks and lives in the database, so a backup carries it and a restored
server keeps every device working. A device whose app was uninstalled is
forgotten the first time the push service says it is gone.
A browser that was forgotten while it still holds its subscription and its permission is
listed again the next time the panel opens on it. A device removed from the list is not: it
lets go of its subscription the next time it opens the panel, and it comes back only if
notifications are turned on there again. Signing out turns them off on that device.
Notifications about one project share a tag, so they stack as one entry per project, the
latest on top, and each new one still alerts.

Over the API, for the signed-in account's own devices: `GET /api/push/key`,
`GET` and `POST /api/push/subscriptions`, `DELETE /api/push/subscriptions/{id}`
and `POST /api/push/test`.

### Channels for the whole server

An administrator can set channels once, under **Notifications** in the **Your account**
group of the menu, on the page **The server's channels**, and a project that wants them adds
**The server's channels** to its own list. For a project that already exists it is still
opt-in: one that does not add it is not touched, and one that does is told where its
messages go. A project made after a channel was set starts on them, as described above.
Change the server's list and every project that added it follows; empty it and they send
nothing through it until there is one again. A project's own channels are never replaced.

Over the API, administrators only: `GET /api/notifications` lists them,
`POST /api/notifications/channels` adds one and `PUT` and `DELETE
/api/notifications/channels/{id}` change and remove it (same fields as above, and no
`server` kind). `POST /api/notifications/test` tries what a form holds, and
`POST /api/orgs/{org}/repos/{repo}/channels/test` does it for a project.

The webhook shape is three fields and is meant to stay that way: it is somebody's
script.

### Telling the administrators about a new version

Off until somebody turns it on. On the page **The server's channels**, once there is a channel,
the switch **New versions** tells the administrators through them when a newer version of
LastHelp is out: once for each version, whoever's browser or room it reaches.

- **Who is told.** Through push, the administrators' own devices and nobody else's: a
  collaborator on a project is told about reports and not about this. Through ntfy, Gotify,
  mail or a webhook, whatever the channel reaches.
- **When.** The server asks for the newest release every hour while the switch is on, and as
  soon as it is turned on, so a version that is already out does not wait. With the switch off
  it asks nothing on its own: it still asks, as before, when an administrator opens the panel (once, a moment after arriving) and when one opens **About**.
- **Once, and not lost.** A version counts as told only when a channel took it. A channel
  that was down, or a push with nobody subscribed yet, is tried again with the next check.
- **Which channel of releases.** The one this installation follows, the same one **About**
  uses: a beta installation is told about betas, a stable one is not.
- **What it says.** Push, in each account's language: *LastHelp v1.4.0 is available*, with the
  version running, opening **About**. It asks the push service for a low urgency, where a report asks
  for a high one, and a newer notice carries the same tag as the one before it, so it replaces it. The other channels get
  the same words in English, ntfy with its package mark, and the webhook adds
  `"kind": "update"`, `"version"` and `"current_version"`.
- **In a container** it tells you the same, and the answer is to pull the new image.
- **Offline.** With `LASTHELP_OFFLINE=true` it asks nothing and tells nothing.

Over the API, `GET /api/notifications` carries it as `"updates": true | false`, and
`PUT /api/notifications` with that one field turns it on or off.

### What a notification says, and in which language

A channel the whole team reads has no one language, so what arrived is not said
as a word. The **title is the project's name**, the **body is the report's
title** (in whatever language its author wrote it), and the **kind** is a mark:
💡 an idea, ⚠️ a problem, 💬 a comment waiting for review. ntfy gets it as its own
emoji tag, beside the title; Gotify and mail put the mark before the title; the
webhook carries it as `"kind": "idea" | "bug" | "comment"` (a problem is `"bug"`),
a code a script can switch on without reading a language, and absent for a test.

**Push is the exception, because it goes to one person.** Each account is told in
its own language: the same report reads *Atlas: Idea* to one account and
*Atlas: Idee* to another, from the catalogs the page uses.

A notification carries a nudge, not the report. One containing the whole
submission would deliver spam straight to wherever your team reads things, which
is the one place the moderation queue exists to keep it out of.

### Failed deliveries

A message that fails is tried again, more slowly each time, twelve times in all. One that
still does not go is kept, and the administrator finds it under **Notifications**, in
**Failed deliveries**, with what it was, the report it is about and the reason. **Retry**
puts it back in the queue; **Delete** drops it. The same list holds an issue the forge would
not take and a mail to a reporter that did not leave. Addresses in the reason are cut to
their host, since the rest of an address can be a secret.

## Telling whoever reported something

**The Atom feed** is the channel that needs no configuration, no address and no
account, and stores nothing about whoever subscribes:

```
https://help.example.com/feed/acme/atlas/atom.xml
```

It carries published reports only, through the same listing the public page uses,
so it cannot show something the page would not.

**Email** if you configure a relay. Then, and only then, the report form offers
an optional address field — with no relay it is not shown at all, because
collecting an address nothing can use is collecting personal data for nothing.

That address is never returned by any endpoint — not to the team, not through
the API — and is **deleted when the report closes**. It was collected for one
purpose and that purpose is over. It is stored as it was given, so it is in the
database file: whoever can read that file can read it.

They are written to when the report is published, when its status changes (whether
the team changed it or the issue on the forge did), and when the team **replies**. The
mail says that something happened and links to the page; it does not carry the reply.

Mail is plain text, marked `Auto-Submitted: auto-generated`, and nobody reads
replies to it.

One honest limitation: the mail is in English. The reporter's language is not
known, and asking for it would put another field on a form whose whole point is
being short.

## The relay

```
LASTHELP_SMTP_HOST=smtp.example.com
LASTHELP_SMTP_PORT=587
LASTHELP_SMTP_USERNAME=
LASTHELP_SMTP_PASSWORD=
LASTHELP_SMTP_FROM=lasthelp@example.com
LASTHELP_SMTP_STARTTLS=true
```

STARTTLS can be turned off, and that is not an oversight: a relay on localhost
or inside your own network is the common case for self-hosted mail.
