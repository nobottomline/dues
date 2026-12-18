#!/usr/bin/env bash
# Installs Dues as systemd services from an unpacked release, or updates an
# existing install to it. Safe to run again.
#
#   curl -fsSLO https://github.com/nobottomline/dues/releases/download/v<version>/dues-<version>-linux-x64.tar.gz
#   tar -xzf dues-<version>-linux-x64.tar.gz
#   sudo DUES_BASE_URL=https://dues.example.com dues-<version>/deploy/install.sh
#
# Layout (the updater relies on it):
#   /opt/dues/node -> node-v<x>    Node.js, from nodejs.org, checksum verified
#   /opt/dues/releases/<version>   one directory per release, root-owned
#   /opt/dues/app -> releases/...  the active release
#   /opt/dues/updater -> releases/ the release whose updater runs the units
#   /opt/dues/units/               the unit files as this script last shipped them
#   /etc/dues/dues.env             the server's settings (root:dues 0640)
#   /var/lib/dues                  data (dues, 0700), or DUES_DATA_DIR from dues.env
#   /var/lib/dues-update           the updater's state, read by the app
#
# On a server that runs an older version, the release's own updater does the
# update (backup, migration, switch, health check, rollback on failure), in
# a unit of its own so a dropped SSH session does not cut it short. Unit
# files are replaced only if nobody edited them; local changes belong in
# drop-ins (systemctl edit dues.service).
set -euo pipefail

ROOT=/opt/dues
ENV_FILE=/etc/dues/dues.env
UNITS="dues.service dues-backup.service dues-backup.timer dues-update.service dues-update.path dues-update-recover.service"

die() {
  echo "install.sh: $*" >&2
  exit 1
}

[ "$(id -u)" = 0 ] || die "run as root (sudo)"
command -v systemctl >/dev/null || die "this installer needs systemd"
for tool in curl tar xz sha256sum cmp; do
  command -v "$tool" >/dev/null || die "$tool is missing"
done
SRC=$(cd "$(dirname "$0")/.." && pwd)
[ -f "$SRC/package.json" ] && [ -f "$SRC/server/index.mjs" ] && [ -f "$SRC/server/updater.mjs" ] ||
  die "run the install.sh of an unpacked Dues release"
case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) die "no Dues release for $(uname -m)" ;;
esac
json_field() { sed -n "s/^ *\"$1\": *\"\([^\"]*\)\".*/\1/p" "$2" | head -n 1; }
VERSION=$(json_field version "$SRC/package.json")
[ -n "$VERSION" ] || die "cannot read the release's version"
# The Node.js major line the release asks for (package.json "engines").
# (Nothing found must not end the script under pipefail: then 24.)
first_number() { grep -oE '[0-9]+' | head -n 1 || true; }
NODE_MAJOR=${DUES_NODE_MAJOR:-$(json_field node "$SRC/package.json" | first_number)}
NODE_MAJOR=${NODE_MAJOR:-24}
echo "Dues $VERSION"

# A value from dues.env, without the quotes systemd allows around it.
env_value() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^[[:space:]]*$1=//p" "$ENV_FILE" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}
# dues.env decides once it exists; before that, DUES_DATA_DIR from the caller.
DATA=$(env_value DUES_DATA_DIR)
DATA=${DATA:-${DUES_DATA_DIR:-/var/lib/dues}}

# The service user and the directories.
id dues >/dev/null 2>&1 ||
  useradd --system --user-group --home-dir "$DATA" --shell /usr/sbin/nologin dues
install -d -o dues -g dues -m 0700 "$DATA"
install -d -o root -g root -m 0755 "$ROOT" "$ROOT/releases" "$ROOT/units" /var/lib/dues-update
install -d -o root -g dues -m 0750 /etc/dues

# Node.js: the newest of its major line, when none or an older one is
# there, unpacked beside the old one and switched to in one rename.
node_major() {
  "$ROOT/node/bin/node" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0
}
if [ "$(node_major)" -lt "$NODE_MAJOR" ]; then
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  base="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file=$(grep -oE "node-v[0-9.]+-linux-$ARCH\.tar\.xz" "$tmp/SHASUMS256.txt" | head -n 1)
  [ -n "$file" ] || die "no Node.js $NODE_MAJOR for linux-$ARCH"
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep "  $file\$" SHASUMS256.txt | sha256sum -c --quiet -)
  dir="node-$(echo "$file" | sed -n 's/^node-\(v[0-9.]*\)-.*/\1/p')"
  rm -rf "${ROOT:?}/$dir"
  # Modes set outright: under a strict umask (027) the service user could
  # not run node.
  install -d -o root -g root -m 0755 "$ROOT/$dir"
  tar -xJf "$tmp/$file" -C "$ROOT/$dir" --strip-components=1 --no-same-owner
  chmod -R u+rwX,go+rX,go-w "$ROOT/$dir"
  if [ -d "$ROOT/node" ] && [ ! -L "$ROOT/node" ]; then
    # A directory from before node was a link: keep it under its version.
    old="node-$("$ROOT/node/bin/node" --version 2>/dev/null || echo old)"
    [ "$old" != "$dir" ] || old="$old-old"
    rm -rf "${ROOT:?}/$old"
    mv "$ROOT/node" "$ROOT/$old"
  fi
  ln -sfn "$dir" "$ROOT/node.new"
  mv -T "$ROOT/node.new" "$ROOT/node"
  # Keep the one in use and the one before it (names are node-v<x.y.z>).
  current=$(readlink "$ROOT/node")
  # shellcheck disable=SC2012
  ls -1dt "$ROOT"/node-v* 2>/dev/null | while IFS= read -r d; do
    [ "$(basename "$d")" = "$current" ] || printf '%s\n' "$d"
  done | tail -n +2 | xargs -r rm -rf --
fi
# Readable by the service user even if an earlier run left it otherwise.
chmod -R u+rwX,go+rX,go-w "$(readlink -f "$ROOT/node")"
echo "Node.js $("$ROOT/node/bin/node" --version)"

# Settings, written once: edit /etc/dues/dues.env afterwards.
if [ ! -f "$ENV_FILE" ]; then
  [ -n "${DUES_BASE_URL:-}" ] ||
    die "set DUES_BASE_URL to the address people will open, e.g. sudo DUES_BASE_URL=https://dues.example.com $0"
  (
    umask 027
    cat >"$ENV_FILE" <<ENV
DUES_BASE_URL=$DUES_BASE_URL
DUES_HOST=127.0.0.1
DUES_PORT=8790
DUES_DATA_DIR=$DATA
ENV
  )
  chown root:dues "$ENV_FILE"
  chmod 0640 "$ENV_FILE"
fi

# Unit files: replaced when they are what this script shipped last time,
# kept (with the new one beside them) when someone edited them.
install_units() {
  local unit shipped target last
  for unit in $UNITS; do
    shipped="$SRC/deploy/$unit"
    target="/etc/systemd/system/$unit"
    last="$ROOT/units/$unit"
    if [ ! -f "$target" ] || cmp -s "$target" "$shipped" ||
      { [ -f "$last" ] && cmp -s "$target" "$last"; }; then
      install -m 0644 "$shipped" "$target"
      install -m 0644 "$shipped" "$last"
      rm -f "$last.new"
    else
      install -m 0644 "$shipped" "$last.new"
      echo "Kept your edited $target; this release's version is $last.new. Put local changes in a drop-in (systemctl edit $unit) so updates can replace the unit." >&2
    fi
  done
  # A data directory elsewhere than /var/lib/dues: watch its request file
  # and let the units write there.
  if [ "$DATA" != /var/lib/dues ]; then
    install -d -m 0755 /etc/systemd/system/dues-update.path.d
    printf '[Path]\nPathChanged=\nPathChanged=%s/update/request.json\n' "$DATA" \
      >/etc/systemd/system/dues-update.path.d/10-data-dir.conf
    for unit in dues.service dues-backup.service dues-update.service dues-update-recover.service; do
      install -d -m 0755 "/etc/systemd/system/$unit.d"
      printf '[Service]\nReadWritePaths=%s\n' "$DATA" >"/etc/systemd/system/$unit.d/10-data-dir.conf"
    done
    chmod 0644 /etc/systemd/system/dues-update.path.d/10-data-dir.conf \
      /etc/systemd/system/dues*.service.d/10-data-dir.conf
  fi
  systemctl daemon-reload
}

point() { # point <link> <release dir>, in one rename
  ln -sfn "$2" "$1.new"
  mv -T "$1.new" "$1"
}

# An install from before this layout kept the release itself in
# /opt/dues/app: it becomes a release of its own, and app a link to it.
if [ -d "$ROOT/app" ] && [ ! -L "$ROOT/app" ]; then
  legacy="$ROOT/releases/legacy-$(date -u +%Y%m%dT%H%M%SZ)"
  mv "$ROOT/app" "$legacy"
  point "$ROOT/app" "$legacy"
  echo "Moved the release in $ROOT/app to $legacy"
fi

# The release.
active=""
fresh=0
[ ! -f "$ROOT/app/package.json" ] || active=$(json_field version "$ROOT/app/package.json")
if [ -z "$active" ]; then
  fresh=1
  # A data directory with databases but no release here: keep a copy of
  # them before anything opens them.
  if [ -f "$DATA/dues.db" ]; then
    copy="$DATA/backups/pre-install-$(date -u +%Y%m%dT%H%M%SZ)"
    install -d -o dues -g dues -m 0700 "$DATA/backups" "$copy"
    cp -a "$DATA"/dues.db* "$copy/"
    [ ! -d "$DATA/workspaces" ] || cp -a "$DATA/workspaces" "$copy/"
    chown -R dues:dues "$copy"
    echo "Copied the existing databases to $copy"
  fi
  dest="$ROOT/releases/$VERSION"
  rm -rf "$dest.partial"
  cp -R "$SRC" "$dest.partial"
  chown -R root:root "$dest.partial"
  chmod -R u=rwX,go=rX "$dest.partial"
  rm -rf "$dest"
  mv "$dest.partial" "$dest"
  point "$ROOT/app" "$dest"
  point "$ROOT/updater" "$dest"
  install_units
  systemctl enable --now dues.service
elif [ "$active" = "$VERSION" ]; then
  echo "$VERSION is already installed"
  [ -L "$ROOT/updater" ] || point "$ROOT/updater" "$(readlink -f "$ROOT/app")"
  install_units
  systemctl enable --now dues.service
else
  # An install from before the updater link: the running release is the
  # last one that passed.
  [ -L "$ROOT/updater" ] || point "$ROOT/updater" "$(readlink -f "$ROOT/app")"
  # The new release's updater does the update; its own unit keeps it alive
  # if this session ends, and ends the run should it die (the same
  # recovery as dues-update.service's). Units change only once it has
  # succeeded.
  updater="$SRC/server/updater.mjs"
  run=("$ROOT/node/bin/node" "$updater" systemd-local "$SRC")
  if command -v systemd-run >/dev/null; then
    systemd-run --quiet --wait --pipe --collect --unit="dues-install-$VERSION-$$" \
      --property=TimeoutStartSec=5h --property=TimeoutStopSec=2h \
      --setenv=UPDATER="$updater" \
      --property="ExecStopPost=/bin/sh -c '[ \"\$\$SERVICE_RESULT\" = success ] || [ \"\$\$(systemctl is-system-running)\" = stopping ] || exec $ROOT/node/bin/node \"\$\$UPDATER\" systemd-recover --live'" \
      "${run[@]}" ||
      die "the update to $VERSION did not complete; see the lines above and /var/lib/dues-update/status.json"
  else
    trap '' HUP
    "${run[@]}" ||
      die "the update to $VERSION did not complete; see the lines above and /var/lib/dues-update/status.json"
  fi
  install_units
fi

systemctl enable dues.service >/dev/null
systemctl enable --now dues-backup.timer dues-update.path >/dev/null
# Tells the app an updater is there, so admins get an Update button.
"$ROOT/node/bin/node" "$ROOT/updater/server/updater.mjs" register-systemd

host=$(env_value DUES_HOST)
port=$(env_value DUES_PORT)
host=${host:-127.0.0.1}
host=${host#[}
host=${host%]}
case "$host" in
  0.0.0.0) host=127.0.0.1 ;;
  ::) host="[::1]" ;;
  *:*) host="[$host]" ;;
esac
for _ in $(seq 1 30); do
  if curl -fsS -m 2 "http://$host:${port:-8790}/api/health" >/dev/null 2>&1; then
    echo "Dues $VERSION is running."
    # Only on a first install: the token file stays after the owner exists.
    if [ "$fresh" = 1 ] && [ -f "$DATA/setup-token" ]; then
      echo "Create the owner account with the setup token: sudo cat $DATA/setup-token"
    fi
    exit 0
  fi
  sleep 1
done
die "the server did not answer; see journalctl -u dues.service"
