# shellcheck shell=sh
# What the scripts in this folder share. They run in the main folder.

PATH=$PATH:/usr/local/bin # cron leaves it out, and Docker is there on a Mac

fail() {
    echo "$(basename "$0"): $*" >&2
    exit 1
}

# Whether $1 as a whole matches the pattern $2.
matches() {
    [ "$(printf '%s\n' "$1" | wc -l)" -eq 1 ] && printf '%s\n' "$1" | LC_ALL=C grep -Eqx "$2"
}

need_docker() {
    command -v docker >/dev/null ||
        fail "Docker is not installed. On Linux, this installs it: sudo ./deploy/setup.sh
Elsewhere, see https://docs.docker.com/engine/install/"
    docker compose version >/dev/null 2>&1 ||
        fail "Docker Compose is missing. See https://docs.docker.com/compose/install/"
    docker info >/dev/null 2>&1 ||
        fail "cannot reach Docker. Start it. Or, if your user may not use it, put sudo in front of
the whole command, also before any settings: sudo UI_PORT=8091 ./deploy/install.sh"
}

need_env() {
    [ -e .env ] || fail "there is no .env. Run ./deploy/install.sh first."
    [ -r .env ] && [ -w .env ] || fail "your user may not change .env. Run this script with sudo."
    forget_old_file
    rename_old_settings
}

# compose.yaml was compose.center.yaml once, and .env had to say so. Docker Compose would
# still look for it there, also when it is run by hand.
forget_old_file() {
    old='^COMPOSE_FILE=compose\.center\.yaml[[:space:]]*$'
    grep -q "$old" .env || return 0
    text=$(sed "/$old/d" .env) && write_env "$text" || fail "could not write .env"
    echo "Removed COMPOSE_FILE=compose.center.yaml from .env, as the file is now compose.yaml."
}

# Settings that had another name once, as old:new.
renamed="CENTER_HOST:CONTROL_CENTER_HOST CENTER_BOXES_BIND:BOXES_BIND
CENTER_SSH_PORT:BOXES_SSH_PORT CENTER_WIREGUARD_ADDRESS:WIREGUARD_ADDRESS
CENTER_WIREGUARD_PORT:WIREGUARD_PORT CENTER_PORT:UI_PORT"

# Give old settings their new names, in the environment and in .env. Otherwise they would
# count for nothing, without a word. In the environment, the new name counts if both are set.
rename_old_settings() {
    text=$(cat .env)
    moved=
    for pair in $renamed; do
        old=${pair%:*}
        new=${pair#*:}

        eval "value=\${$old:-}"
        if [ -n "$value" ]; then
            echo "$old is now $new. Please use that name."
            eval "export $new=\"\${$new:-\$value}\""
        fi
        unset "$old"

        old_line="^[[:space:]]*(export[[:space:]]+)?${old}[[:space:]]*="
        new_line="^[[:space:]]*(export[[:space:]]+)?${new}[[:space:]]*="
        grep -Eq "$old_line" .env || continue
        change="s/(^|[^A-Za-z0-9_])$old([^A-Za-z0-9_]|\$)/\1$new\2/g"
        if grep -Eq "$new_line" .env; then
            was=$(value_now "$old")
            now=$(value_now "$new")
            if [ -z "$now" ]; then
                change="/$new_line/d; $change"
            elif [ -z "$was" ] || [ "$was" = "$now" ]; then
                change="/$old_line/d; $change"
            else
                fail "$old is now $new, but .env has both, with different values. Remove one of
them. Nothing was started or stopped."
            fi
        fi
        text=$(printf '%s\n' "$text" | sed -E "$change")
        moved="$moved $new"
    done
    [ -n "$moved" ] || return 0
    write_env "$text" || fail "could not write .env"
    echo "Some settings have new names, also in .env now, with the values they had:$moved"
}

# The value of $1 in .env as Compose reads it: the last one, without quotes or comment.
value_now() {
    value=$(sed -n -E "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*//p" .env |
        tail -n 1 | tr -d '\r')
    case $value in
    \"*\"*) value=${value#\"} && echo "${value%%\"*}" ;;
    \'*\'*) value=${value#\'} && echo "${value%%\'*}" ;;
    *) printf '%s\n' "$value" | sed -E 's/(^|[[:space:]]+)#.*//; s/[[:space:]]+$//' ;;
    esac
}

# Whether $1 can be CONTROL_CENTER_HOST: a name or an address, without https:// or a port. What
# has a $ may stand for something else, which only Compose knows.
is_host() {
    case $1 in
    '' | *'$'*) return 0 ;;
    esac
    matches "$1" '[A-Za-z0-9._-]+|[0-9A-Fa-f.]*:[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*'
}

# Whether $1 is what every machine and container calls itself, so that a box would look for
# the control center in its own container.
is_itself() {
    case $1 in
    localhost | 127.* | 0.0.0.0 | ::1 | ::) return 0 ;;
    esac
    return 1
}

not_itself="With localhost or 127.0.0.1, a box would look for the control center in itself.
To try it with a box in Docker on this same machine, give CONTROL_CENTER_HOST and BOXES_BIND
the address 172.17.0.1."

# End before anything restarts if boxes and devices could not use CONTROL_CENTER_HOST.
check_host() {
    host=${CONTROL_CENTER_HOST:-$(value_now CONTROL_CENTER_HOST)}
    is_host "$host" ||
        fail "CONTROL_CENTER_HOST has to be a name or an address only, such as control.example.com,
without https:// or a port. Nothing was started or stopped."
    ! is_itself "$host" || fail "CONTROL_CENTER_HOST cannot be $host. $not_itself
Nothing was started or stopped."
}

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

# Write $1 to .env, in place, so that it keeps its owner and permissions.
write_env() {
    printf '%s\n' "$1" >.env && [ "$(cat .env)" = "$1" ]
}

# Set $1 to $2 in .env, on the line where it is or on a new one.
set_value() {
    text=$(NAME=$1 VALUE=$2 awk '
        BEGIN { name = ENVIRON["NAME"]; line = name "=" ENVIRON["VALUE"] }
        $0 ~ "^[ \t]*(export[ \t]+)?" name "[ \t]*=" { if (!done++) print line; next }
        { print }
        END { if (!done) print line }' .env) && [ -n "$text" ] && write_env "$text"
}

# Put the settings that are in the environment in .env, where later runs find them.
# Compose would otherwise use them for this run only. An empty one counts as not set,
# because that is what many CI systems make of a missing variable.
take_environment() {
    taken=
    for name in $(sed -n 's/^\([A-Z_]*\)=.*/\1/p' .env.example); do
        eval "value=\${$name:-}"
        if [ -z "$value" ]; then
            unset "$name"
            continue
        fi
        case $value in
        *"'"* | *"
"*) fail "$name cannot have a ' or a line break" ;;
        *[!A-Za-z0-9.,:/_-]*) value="'$value'" ;; # Compose changes nothing between these
        esac
        set_value "$name" "$value" || fail "could not write .env"
        taken="$taken $name"
    done
    [ -z "$taken" ] || echo "Put these from the environment in .env:$taken"
}

# Start what is not running or has changed. Always all containers: most of them share the
# network of the center's, and would lose it if only that one was replaced.
# --remove-orphans stops containers that older versions had and this one does not.
# shellcheck disable=SC2120 # restart.sh passes an option
start() {
    docker compose up -d --wait --wait-timeout 180 --remove-orphans "$@"
}

# End because the containers did not start. A CI job's machine may be gone before
# somebody can look at the logs, so show them there.
start_failed() {
    if [ ! -t 1 ]; then
        docker compose ps -a >&2 || true
        docker compose logs --no-color --tail 50 >&2 || true
    fi
    fail "the $1 failed. The reason is above, or in: docker compose logs"
}

# update.sh marks two commits, the versions before and after the last update, which
# rollback.sh reads. As refs, git also keeps the commits.
before_ref=refs/deploy/before-update
after_ref=refs/deploy/after-update
# The version that somebody went back from last, or that did not start. auto-update.sh
# does not install it again.
skip_ref=refs/deploy/skip

# What a release is called, such as v0.3.0 or v0.3.0-alpha.
# shellcheck disable=SC2034 # update.sh and auto-update.sh use it
version_pattern='v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?'

commit_at() { as_owner git rev-parse -q --verify "$1^{commit}"; }

# Whether version $2 has everything that version $1 has.
is_in() { as_owner git merge-base --is-ancestor "$1" "$2"; }

# The name of the image of service $1.
image_of() { docker compose config --images | grep -- "-$1\$"; }

forget_update() {
    as_owner git update-ref -d "$before_ref" && as_owner git update-ref -d "$after_ref"
}

# Go back to the version before the last update, and start it. That version cannot read
# a database that the update has changed the format of. Only then the copy from before
# the update comes back, and the newer database stays next to it.
roll_back() {
    # This keeps changes of your own, or fails and does nothing if they are in the way.
    as_owner git reset -q --keep "$before_ref" || return
    as_owner git update-ref "$skip_ref" "$after_ref" || return
    services=$(docker compose config --services) || return
    missing=
    for service in $services; do
        image=$(image_of "$service") || return
        docker tag "$image:before-update" "$image" 2>/dev/null || missing="$missing $service"
    done
    # Somebody may have removed the old images.
    # shellcheck disable=SC2086 # it is a list
    [ -z "$missing" ] || docker compose build $missing || return
    # All of it, so that nothing uses the database. The volumes stay.
    docker compose down --remove-orphans || return
    docker compose run --rm -T --no-deps --entrypoint python api - <<'END' || return
import contextlib, os, sqlite3

os.umask(0o077)
old, now, undone = "/data/before-update.db", "/data/center.db", "/data/undone-update.db"

def open_db(path):
    return contextlib.closing(sqlite3.connect(path))

def version(db):
    return db.execute("PRAGMA user_version").fetchone()

if os.path.exists(old):
    with open_db(old) as before, open_db(now) as current:
        if version(before) != version(current):
            with open_db(undone) as kept:
                current.backup(kept)
            before.backup(current)
            print("The old version cannot read the new database, so the one from before the update")
            print("is back. What changed since then is only in", undone)
            print("Check the lists of boxes and devices: those that you removed since are back, and")
            print("those that you added since have to be added again. Your password is the old one.")
END
    start && forget_update
}
