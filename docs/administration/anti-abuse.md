# Keeping the queue readable

What this protects is not the database. Nothing is published without approval,
so spam never reaches a public page. What it protects is **your attention**: the
failure it exists to prevent is a queue so full of rubbish that you stop opening
it.

Nothing here calls a third party. No captcha service, no reputation API, no
model — what people write in your portal reaches your database and nowhere else.

## The layers

1. **A signed, single-use form token.** Fetching the form is what separates
   somebody who opened the page from a script that found the endpoint, which is
   what most automated submission is. It turns "fetch the form once, submit for
   ever" into "fetch the form every time".
2. **A timing window.** A form filled in under two seconds was not typed; one
   submitted two hours later is a token somebody kept.
3. **A honeypot.** A field nobody can see. It answers as if it worked, because
   telling a script which check caught it is telling it what to change.
4. **Rate limits**, on the address *your* proxy appended and on its block — `/24`
   for IPv4 and `/64` for IPv6. A single IPv6 customer holds eighteen quintillion
   addresses, so limiting per exact address is limiting per attempt.
5. **Content heuristics**: the same text again (a flood is one paragraph over
   and over), too many links, and a word list you control — a word that means
   nothing on your project is somebody else's daily traffic. It is edited on
   the **Anti-abuse** screen (see below). Comments are read for links and
   listed words too.
6. **A circuit breaker.** Past sixty submissions in an hour a project stops taking
   them for a while. Refusing for an hour beats handing you a queue you will not
   open.
7. **The moderation queue**, which catches what the rest did not.

## Pictures

A picture is the easiest thing a stranger can send that costs you something:
disk, and the time it takes to look at it. So only the person reporting can
attach pictures, with the secret link they get after passing every layer above,
and only your team can attach them to its replies. A visitor's comment carries
none.

What can arrive is bounded at every level: five on a report, three on a
message, twenty per report all told, 2 MB each, and 512 MB for the whole
installation, which refuses new pictures with a message once it is full. Every
picture is drawn again from its pixels before it is kept, so a file that only
looks like a picture is refused, and one whose header asks for more pixels than
the server opens is refused before it is read. Nothing is shown before your team
has seen it, and each project can turn pictures off.

## Everything waits for a person

There is no setting that publishes without review, on purpose. Reporting needs
no account, so there is no way to know that the second message from somebody
comes from the same somebody as the first; "trust whoever was approved before"
would be trusting whoever says they are them. With the numbers a self-hosted
project actually gets, reviewing everything costs minutes a week.

## Knowing whether any of it works

Every refusal is counted by layer and by project. Look at those numbers
occasionally:

- A layer that never refuses anything is a layer to delete.
- A layer that refuses nearly everything is turning away people who did nothing
  wrong — and those people do not complain, they leave.

The **Anti-abuse** screen, under **This server** and for administrators, shows
them: a row per project and check, with how many submissions each turned away.
The checks are the hidden field, the form token, the pause a project takes
after too many submissions in an hour, the same text again, too many links, and
the word list.

### The word list

One list for the whole server, with no language on it. It is a notebook of the
words that turn up in your own queue, not a dictionary: you do not need one per
language, because the language something arrives in is not yours to choose.

- Add a word or phrase with the form at the top of the list; each one appears as
  a row you can edit in place or remove. Capitals and accents do not matter, so `Casino`
  and `casiño` are one word. A domain or a phrase is a word too.
- A word is matched **whole**: listing `ass` does not refuse `class`. Chinese,
  Japanese, Korean and Thai have no spaces to bound a word, so a word written in
  them is matched anywhere in a sentence.
- It applies to what a stranger writes: the title, the description and the
  answers of a report, and the comments of visitors and of whoever reported,
  when they are sent and when they are changed. What the team writes is not
  checked against it.
- Beside each word is how many reports and comments it has refused. A word that stays at zero
  is one to take off; take it off and its count goes with it, and a word added
  again later starts from nothing.
- It takes effect on the next report or comment, without a restart. Up to 500 words of 60
  characters, and no commas.

A word that gets a report through to your queue can be added from there: the
administrator who presses **Spam** (or the key `S`) is asked for the **Word that
gives it away**, and what is typed there is added to the list as the report is marked. It
is optional: pressing `Enter` on an empty field marks the report and adds nothing. A report that the list already refuses never reaches the queue, so those
are read from the counts instead.

## What this does not stop

Somebody who has decided to target your project and is willing to work at it by
hand. Against that the tools are the breaker, closing submissions for a while,
and the fact that nothing is published without a person approving it.

Anyone claiming a spam filter stops a determined human is selling something.

What gets through waits in [the queue](reports.md#the-queue).
