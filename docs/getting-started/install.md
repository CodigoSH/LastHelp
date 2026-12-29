# Install

## One command

```sh
curl -fsSL https://git.codigosh.com/CodigoSH/LastHelp/raw/branch/main/install.sh | sudo sh
```

It downloads a release, **checks that it is ours before installing anything**,
and sets up a hardened systemd service. Read it first if you would rather — it
is one file, and piping a script into a root shell is a thing to do knowingly.

What it refuses rather than warns about:

- A checksum file whose signature does not match a key it knows.
- A binary that does not match the signed checksums.
- Not having `openssl`, because an unverified binary is not worth the
  convenience of installing without it.
- Having an `openssl` older than **3.0**. Verifying an ed25519 signature from
  the command line needs `pkeyutl -rawin`, which 1.1.1 does not have — and
  there is no other way to do it there, so the script says so plainly instead
  of failing with a message about an unknown option. Anything from Ubuntu
  22.04, Debian 12 or RHEL 9 onwards is new enough.

Run it again to update. It stops the service, **backs up the database first**,
replaces the binary and starts again — and it keeps the port and the
configuration it finds rather than asking twice. The one file it never
overwrites is `/etc/lasthelp/lasthelp.env`, because that is the one you have
edited by hand.

It tells you which version you have and which it is about to install
(`Updating v1.2.5 → v1.2.6`). If you already have the latest it says so and
stops, touching nothing: no download, no backup, no restart. To install it again
anyway — to repair a damaged binary, or to answer the questions differently —
add `--reinstall`.

Before installing a version older than the one you have — choosing the stable channel while
on a beta is the usual way — it says so and asks. An older version that could not open your
database is not installed at all; going back to one is described in
[Updating](../administration/updating.md#if-an-update-goes-wrong). Somebody on a beta who presses
Enter at the channel question stays on the beta channel.

To reinstall:

```sh
curl -fsSL https://git.codigosh.com/CodigoSH/LastHelp/raw/branch/main/install.sh | sudo sh -s -- --reinstall
```

It answers `--help`, and it can undo itself. The installer leaves no copy of
itself on your machine, so fetch it again and hand the option over with `-s --`:

```sh
curl -fsSL https://git.codigosh.com/CodigoSH/LastHelp/raw/branch/main/install.sh | sudo sh -s -- --uninstall           # removes it, keeps the reports
curl -fsSL https://git.codigosh.com/CodigoSH/LastHelp/raw/branch/main/install.sh | sudo sh -s -- --uninstall --purge   # erases them too, after you type DELETE
```

If you saved the script to a file, `sudo sh install.sh --uninstall` does the same.

It asks three questions — port, release channel, and whether people reach it
through a reverse proxy or a tunnel (and, if so, through how many) — and
remembers the answers, so an upgrade never asks twice. Where there is no terminal to ask
on, every answer is its default and the environment supplies the ones that
matter: `LASTHELP_CHANNEL=beta` for the beta channel, `LASTHELP_PORT` for the
port.
Every path it writes to can be pointed elsewhere the same way —
`LASTHELP_PREFIX`, `LASTHELP_DATA`, `LASTHELP_ETC`, `LASTHELP_UNIT` — which is
how it gets tested against a throwaway tree.

## What it installs, and where

| | |
|---|---|
| `/opt/lasthelp/bin/lasthelp` | the binary, owned by the service account so it can update itself |
| `/var/lib/lasthelp/` | the database, and the backups taken before each update |
| `/etc/lasthelp/lasthelp.env` | the configuration, yours to edit |
| `/etc/systemd/system/lasthelp.service` | the unit, taken from the release and covered by its signature |

The unit is not written by the installer: it ships **with the release** and is
listed in the signed `SHA256SUMS` alongside the binary, so the sandbox it puts
the service in is verified rather than being whatever the copy of the installer
you happened to run had inside it.

## With Docker

```sh
docker run -d --name lasthelp \
  -p 8080:8080 \
  -v lasthelp-data:/data \
  --restart unless-stopped \
  git.codigosh.com/codigosh/lasthelp:latest
```

The image is published for `linux/amd64` and `linux/arm64` with every release.
`latest` moves with each stable release and `beta` with each prerelease. It runs as uid 10001: a named volume works as it is, a directory bound from
the host has to belong to that user (`chown 10001:10001 ./data`). To update,
pull the new image — the binary inside does not replace itself.

Or with Docker Compose — the same as the
[`docker-compose.yml`](https://git.codigosh.com/CodigoSH/LastHelp/src/branch/main/docker-compose.yml)
in the repository. Save it as `docker-compose.yml`:

```yaml
services:
  lasthelp:
    image: git.codigosh.com/codigosh/lasthelp:latest
    container_name: lasthelp
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - lasthelp-data:/data
    environment:
      LASTHELP_PORT: "8080"
      LASTHELP_DB_FILE: "/data/lasthelp.db"
      # The address people open, when a reverse proxy is in front: it is what
      # the links in notifications and shared previews point to.
      # LASTHELP_PUBLIC_URL: "https://help.example.org"
      # "true" when people reach it through a reverse proxy or a tunnel
      # (Nginx, Nginx Proxy Manager, Caddy, Traefik, Pangolin, Cloudflare
      # Tunnel...). See "About LASTHELP_TRUST_PROXY" below.
      LASTHELP_TRUST_PROXY: "false"
      # How many of them a request passes through: 1, unless two are chained.
      LASTHELP_TRUST_PROXY_HOPS: "1"
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"

volumes:
  lasthelp-data:
```

and start it:

```sh
docker compose up -d
```

Open `http://localhost:8080`. An unclaimed instance opens on the setup wizard
rather than hiding it behind a sign-in link: the language and the look, the
administrator account, what this installation calls itself, and a summary of all
of it. Nothing is created until **Create** is pressed there, so **Back** changes
anything; reloading the page starts over.

![The first step](../images/setup.png)

The first account created is the administrator, and setup then refuses to run
again. Anybody who finds an unclaimed instance before you do becomes its
administrator, so claim it before you put it on the internet.

It asks for a **username**, not an email address. Nothing is ever sent to it,
and the second password box is the one thing standing between a typo and an
installation nobody can sign into — a forgotten password is only set again
[from a terminal](../administration/passwords.md#setting-a-forgotten-password).

## On Proxmox VE (OCI image)

Proxmox VE 9.1 and later can run the same image as an LXC container, with no
Docker inside: pull `git.codigosh.com/codigosh/lasthelp:latest` as an OCI
template and create the container from it, or let a tool that manages OCI
applications on Proxmox, such as ProxMenux, do both. Put `/data`, where the
database lives, on a mount point of its own: an update recreates the container
from the new image, and only what is on a mount point carries over. LastHelp
cannot replace its own program in such a container, so **About** says when there
is a newer version instead of offering a button — see
[Updating](../administration/updating.md#from-a-container-image-oci).

## From source

Requires Go and [bun](https://bun.sh).

```sh
make build   # frontend and binaries into bin/
./bin/lasthelp
```

## Where the data lives

One file. `lasthelp.db` holds everything: organizations and projects, reports,
votes, accounts, and the forge token this server uses to open issues.

**That file is the thing to protect.** Passwords are hashed and cannot be read
back, but the forge token and the webhook secret are in there as they were
given, because a key kept on the same machine as the database protects against
nobody who can reach the machine. Copy it somewhere only you can read, and treat
a copy that leaves this server as a copy of your forge credentials.

> **Upgrading from Beta.03 or earlier?** Those versions encrypted the token with
> a `lasthelp.key` file next to the database. The first start after upgrading
> moves the values across and says so in the log — `encrypted values from an
> earlier version moved into plain columns`. After that the key file is read by
> nothing and you can delete it. If you had already lost it, the log says that
> instead, and you paste the forge token again in the panel.

## Settings

Every environment variable this binary reads is listed in `.env.example`, and an
architecture test fails the build if one is missing from it or if that file
invents one the binary does not read. The ones worth knowing about:

| Variable | Default | What it does |
|---|---|---|
| `LASTHELP_PORT` | `8080` | Listening port. `LASTHELP_ADDR` takes a full address instead |
| `LASTHELP_DB_FILE` | `lasthelp.db` | The database |
| `LASTHELP_KEY_FILE` | beside the database | Only for upgrading: where a pre-Beta.04 install kept its encryption key |
| `LASTHELP_PUBLIC_URL` | empty | Where this instance is reachable, for the links in notifications and feeds, for the share image in link previews, and for the sitemap search engines read (with none there is no sitemap) |
| `LASTHELP_TRUST_PROXY` | `false` | Turn on **only** when a reverse proxy or a tunnel really is in front |
| `LASTHELP_TRUST_PROXY_HOPS` | `1` | How many of them a request passes through |
| `LASTHELP_OFFLINE` | `false` | Stops every outbound connection |
| `LASTHELP_AUTH_PROXY_HEADER`, `LASTHELP_AUTH_PROXY_TRUSTED`, `LASTHELP_AUTH_PROXY_LOGOUT_URL` | empty | Signing in through a proxy that already signs people in — see [Signing in](../administration/signing-in.md#signing-in-through-a-proxy) |

### Changing a setting

A **native installation** keeps every setting in one file, `/etc/lasthelp/lasthelp.env`, as lines such as `LASTHELP_TRUST_PROXY=false`. It is the file the installer never overwrites, so what you put there survives every update. Open it with an editor, `nano` here, change the value (or take the `#` off a line that is commented out, such as `LASTHELP_PUBLIC_URL`), and restart the service:

```bash
sudo nano /etc/lasthelp/lasthelp.env
```

```bash
sudo systemctl restart lasthelp
```

**About → Server details** says whether the proxy settings took. On **Docker**, Podman or an **OCI image** the same variables are set where the container is defined (the `environment:` of the compose file, `-e` of `docker run`, or the container's environment variables on Proxmox VE), and the container is recreated to apply them.

### About `LASTHELP_TRUST_PROXY`

With it on and no proxy actually in front, a caller can put whatever they like in
`X-Forwarded-For` and choose the address their requests are attributed to — which
means the rate limits stop meaning anything. LastHelp reads the entry *your*
proxy appended, not the leftmost one, so it is safe when the setting is true and
a proxy is really there, and only then.

**A tunnel counts as a proxy.** Pangolin, Cloudflare Tunnel and the like hand
LastHelp the request from their own connector, so with the setting off every
visitor gets the connector's address — in **Active sessions**, and in the rate
limits, which then count every visitor as one. With two in a row
(Cloudflare in front of Nginx Proxy Manager, say), set
`LASTHELP_TRUST_PROXY_HOPS=2`. A tunnel that passes raw TCP instead of HTTP adds
no header at all, so there is no address to read whatever you set.

**LastHelp notices a proxy nobody declared.** With the setting off, a request
from this machine or the local network that carries `X-Forwarded-For`,
`X-Real-Ip` or `Forwarded` is what a proxy sends: the log says so once, and
**About** lists **A proxy is in front and was not declared** for the
administrator, with the lines to change it ([see above](#changing-a-setting)).
It changes nothing by itself. The same header from the internet
is ignored, since anybody can type it.

### About `LASTHELP_OFFLINE`

It stops the forge calls, the notifications and the update check. It exists so the claim that this
server only talks to what you configured is something you can check rather than
take on trust: turn it on, and if anything still reaches the network, the
documentation is wrong.
