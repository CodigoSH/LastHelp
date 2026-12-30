# Backups

Everything an installation holds is in one SQLite file: organizations, projects,
reports and their pictures, votes, accounts, settings, the key push notifications
are signed with, and the forge tokens as you gave them. **Treat a copy as you would
those tokens**: keep it on another machine, where only you can read it.

## Making one

As the administrator, open **Backups**, under **This server**. In the box **Create a
backup**, type your own password and press **Download a backup**. LastHelp takes a
consistent snapshot of the running database and offers it as
`lasthelp-<date>-<time>.db`, with the time in UTC. There is nothing to stop first. The
box **What the copy carries** says how many accounts, projects, reports and pictures
there are in it.

### With a password of its own

Fill in **Password for the copy**, twice, and the file is encrypted with it (AES-256-GCM,
the key derived with Argon2id). Left empty, the copy is the database as it is. There is no
way back from a forgotten password.

A protected copy can only be restored **from the panel**: it is not a database until it
has been opened, so the steps under *By hand* do not work on it. The password protects the
file that was downloaded. The server's own database, the copy the updater takes and the
one a restore sets aside are not encrypted.

Backups and restores run one at a time: a second one asked for meanwhile is told to wait.
With the disk full, either says so and leaves nothing half written behind.

The [updater](updating.md) also takes one on its own before it replaces the program,
and keeps the three newest beside the database.

## Putting one back

Restoring replaces everything with what the file holds: whatever was written after
the copy was made is lost. Everybody signs in again afterwards, so a session closed
since the copy was made does not come back.

### From the panel

As the administrator, open **Backups**, under **This server**. In the box **Restore a
backup**, press **Choose backup file** and pick the copy. Type your password, and the
copy's own if it has one, and press **Restore**. LastHelp checks that it is one of its own
backups, from a version no newer than the one installed, and leaves it waiting. **Restart the server
to apply it** (`sudo systemctl restart lasthelp`, or `docker restart lasthelp`):
until then everything carries on as before.

As it starts, the server sets the database it had aside, beside it, as
`lasthelp-replaced-<date>-<time>.db`, with the time in UTC at which the restore was
asked for. It holds everything up to the restart. LastHelp does not delete it:
remove it yourself when you no longer need it, and treat it like any other copy.

### By hand

When the panel is out of reach, stop the server, put the file in place of the
database, remove the two journal files beside it (they belong to the database being
replaced) and start again.

With the installer's service:

```bash
sudo systemctl stop lasthelp
sudo cp /var/lib/lasthelp/lasthelp.db /root/lasthelp-before-restore.db
sudo cp lasthelp-2026-01-10-1200.db /var/lib/lasthelp/lasthelp.db
sudo rm -f /var/lib/lasthelp/lasthelp.db-wal /var/lib/lasthelp/lasthelp.db-shm
sudo chown lasthelp:lasthelp /var/lib/lasthelp/lasthelp.db
sudo systemctl start lasthelp
```

In a container, stop it and do the same on its volume. Compose puts the project's
name in front of the volume's: `docker volume ls` shows it.

```bash
docker stop lasthelp
docker run --rm -v lasthelp-data:/data -v "$PWD":/backup alpine sh -c 'cp /backup/lasthelp-2026-01-10-1200.db /data/lasthelp.db && rm -f /data/lasthelp.db-wal /data/lasthelp.db-shm && chown 10001:10001 /data/lasthelp.db'
docker start lasthelp
```

A backup from a newer version than the one installed does not start: update first.
An older one is brought up to date when the server starts.

## Taking your data with you

Every project exports as JSON, from its page in the panel or at
`/api/orgs/<org>/repos/<project>/export`. It carries everything the operator
decided — the published items, the queue, the rejections, the merged duplicates,
the comments, the issue links, the team's internal notes and who each report was assigned to — because an export that showed only the
approved half would misrepresent the record.

It deliberately carries **no reporter email addresses and no follow tokens**.
Taking your data with you must not mean taking everybody's: those addresses are
personal data collected for one purpose, and a follow token is a credential.
