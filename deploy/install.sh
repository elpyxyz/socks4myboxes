#!/bin/sh
# Installs the control center with Docker Compose, from this checkout. Run it again to
# update, or after changing .env:
#
#   ./deploy/install.sh
#
# It first gets the newest version with git pull. If that fails, it stops and leaves
# everything as it was. To install the version that is already here instead:
#
#   ./deploy/install.sh --without-pull
#
# The first run creates .env. In a terminal, it asks for this server's name or address and
# for the password that you will log in with. Later runs keep both, the boxes and the rest
# of the data, and rebuild and restart what has changed.
#
# In a CI job, or another script, give the settings in the environment, by their names in
# .env.example. They go into .env, and replace what is there:
#
#   CONTROL_CENTER_HOST=control.example.com ./deploy/install.sh --without-pull
#
# There it asks nothing, and ends with a status other than 0 if anything fails. The
# password is not a setting: set it once on the server, as the last lines then say.
set -eu

cd "$(dirname "$0")/.."
. ./deploy/common.sh

pull=yes
for option in "$@"; do
    case $option in
    --without-pull) pull=no ;;
    *) fail "the only option is --without-pull" ;;
    esac
done

# With sudo, run git as the folder's owner. Otherwise root would own the new files, and
# git refuses to work in someone else's folder.
as_owner() {
    owner=$(ls -ld . | awk '{ print $3 }')
    if [ "$(id -u)" = 0 ] && [ "$owner" != root ] && command -v sudo >/dev/null; then
        sudo -H -u "$owner" "$@"
    else
        "$@"
    fi
}

# It would put the box's settings in the control center's .env.
[ -z "${CONTROL_CENTER_JOIN_CODE:-}" ] ||
    fail "this is the folder of the control center, and that command is for a box. Run it on
the box, in the folder of the proxy. Nothing has changed here."

# Get the newest version. Fails if there may be one that we could not get.
update() {
    if [ ! -e .git ]; then
        echo "Not looking for a newer version, because this folder is not a git checkout."
        return 0
    fi
    command -v git >/dev/null || fail "git is not installed. Install it, or use --without-pull."
    as_owner git rev-parse --git-dir >/dev/null || return 1
    if ! as_owner git rev-parse '@{upstream}' >/dev/null 2>&1; then
        echo "Not looking for a newer version, because this checkout follows no branch."
        return 0
    fi
    echo "Getting the newest version with git pull."
    as_owner git pull --ff-only
}

# Whether somebody is there to answer.
can_ask() {
    [ -t 0 ] && [ -t 1 ]
}

has_password() {
    docker compose exec -T api python -c '
import sys
from center.__main__ import DATABASE
from center.store import Store
sys.exit(0 if Store(DATABASE).password() else 3)' </dev/null
}

need_docker

if [ "$pull" = yes ]; then
    update || fail "could not update, so nothing has changed. Solve what git says above, or
install the version that is already here: ./deploy/install.sh --without-pull"
    # Go on with the new version of this script.
    exec ./deploy/install.sh --without-pull
fi

if [ ! -e .env ]; then
    (umask 077 && cp .env.example .env)
    # With sudo, let the person who ran it still edit the file.
    [ -z "${SUDO_UID:-}" ] || chown "$SUDO_UID:$SUDO_GID" .env
    echo "Created .env from .env.example."
fi

need_env
check_host
take_environment

if [ -z "$(value_now CONTROL_CENTER_HOST)" ] && can_ask; then
    echo "This server's name or address, as the internet knows it, such as control.example.com."
    echo "Leave it empty if boxes only come through an SSH tunnel of your own."
    while :; do
        printf 'CONTROL_CENTER_HOST: '
        read -r host || fail "no answer, so nothing was started"
        if ! is_host "$host"; then
            echo "Only a name or an address, without https:// or a port."
        elif is_itself "$host"; then
            echo "$not_itself"
        else
            break
        fi
    done
    [ -z "$host" ] || set_value CONTROL_CENTER_HOST "$host" || fail "could not write .env"
fi

./deploy/run.sh

password=yes
has_password || {
    [ $? = 3 ] || fail "could not look for the password. See: docker compose logs api"
    password=
}
if [ -z "$password" ] && can_ask; then
    echo
    echo "Choose the password that you will log in to the control center with."
    if docker compose exec api python -m center password; then password=yes; fi
fi

page=$(docker compose port center 8089)
boxes=$(docker compose port center 7443)
port=${page##*:}
host=$(value_now CONTROL_CENTER_HOST)

echo
echo "The control center is running."
echo "Page:     http://localhost:$port, on this server only. To open it on your own computer,"
echo "          first run this there, and leave it running:"
echo "          ssh -L $port:127.0.0.1:$port ${SUDO_USER:-$(id -un)}@${host:-your-server}"
case $boxes in
127.*) echo "Boxes:    come through WireGuard, SSH or a tunnel. For HTTPS, see BOXES_BIND in .env." ;;
*) echo "Boxes:    can also come over HTTPS, on TCP port 7443." ;;
esac
[ -n "$host" ] ||
    echo "Warning:  CONTROL_CENTER_HOST in .env is empty, so only boxes with a tunnel of your own can join."
if [ -n "$password" ]; then
    echo "Password: the one you set."
else
    echo "Password: none yet, so nobody can log in. Set it on this server, in this folder:"
    echo "          docker compose exec api python -m center password"
fi
if [ "$(id -u)" = 0 ] &&
    [ -n "$(find . ! -user root ! -name .env ! -path './.git*' 2>/dev/null | head -n 1)" ]; then
    echo "Warning:  this folder does not belong to root, but root runs its scripts and"
    echo "          containers. Whoever can change its files can become root. To prevent"
    echo "          that: sudo chown -R root: '$PWD'"
fi
