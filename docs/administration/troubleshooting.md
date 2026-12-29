# Full disk and damaged database

Everything LastHelp keeps is in one SQLite file, `/var/lib/lasthelp/lasthelp.db` with the
installer and `/data/lasthelp.db` in a container. These are the two things that can happen to it.

## The disk is full

Reading carries on: the public pages keep loading. Whatever has to write is refused, and the
log says `database or disk is full`. Signing in, creating an organization or a project, and
making or restoring a copy name the reason; other actions answer with a general error.

Free some space and try again. No restart is needed.

A server that starts with no room and has something to write, such as the first start or the
first one after an update, stops with that same message. Free some space and start it again.

The copies the installer and the panel make before updating are beside the database, as
`lasthelp.db.before-<version>`. The three newest are kept, and each is as large as the
database itself. Backups you downloaded and databases set aside by a restore
(`lasthelp-replaced-<date>-<time>.db`) are yours to delete.

## The database is damaged

A server that cannot read the file at all does not start, and the log says so, for example
`file is not a database`. Damage further inside can go unnoticed at start and show later, as
errors on the pages that read the damaged part.

Put a copy back, as described in [Backups](backups.md#putting-one-back), using the one done by
hand if the server does not start. A backup you downloaded is the best one; if there is none,
take the newest `lasthelp.db.before-<version>`. What was written after that copy is not in it.

Keep the damaged file until you have checked the restored one: move it aside instead of
overwriting it.
