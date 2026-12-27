# shellcheck shell=sh disable=SC2034 # the other scripts use what is set here
# What the scripts in this folder do differently for the control center than for the proxy,
# which has its own project.sh. Read it after common.sh.

project=socks4myboxes
title="The control center"
database_service=api
database=/data/center.db
# Services that the rest works without. Here none.
optional_services=
# When it looks for new releases. The boxes do an hour later, as this has to know what newer
# boxes send.
updates_at=03:00

# For setup.sh: what the machine needs besides git, curl and Docker, as program:package, and
# what it says at the end. The tools for WireGuard are in the container of the tunnel.
more_programs=
without_wireguard="The control center does not run without it."
setup_note="If your provider has a firewall, let in UDP port 51820 there, for WireGuard."

# For rollback.sh, if an older database comes back.
restored_note="Check the lists of boxes and devices: those that you removed since are back, and
those that you added since have to be added again. Your password is the old one."

# Give .env what this version needs of it.
update_env() {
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

# Set what compose.yaml insists on, for building and stopping without .env.
without_env() { :; }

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

# End if the settings cannot work, while the old containers still run.
check_settings() {
    check_host
    # Only in the environment, for the first password. See after_start.
    [ -z "${UI_PASSWORD:-}" ] || [ "${#UI_PASSWORD}" -ge 12 ] ||
        fail "UI_PASSWORD, the password that you will log in with, needs at least 12 characters.
Nothing was started or stopped. Make one with: openssl rand -hex 16"
}

# Start everything. Always all containers: most of them share the network of the center's,
# and would lose it if only that one was replaced. --remove-orphans stops containers that
# older versions had and this one does not.
# shellcheck disable=SC2120 # other scripts pass options
start_all() { start --remove-orphans "$@"; }

stop_all() { docker compose down --remove-orphans; }

# For update.sh, once the new version runs.
after_update() { :; }

# For auto-update.sh, if it could not install release $1, or not even look for one if that is
# empty. If the control center does not run, there is no page to show it on either.
update_failed() {
    docker compose exec -T api python -m center update-failed "$1" </dev/null ||
        echo "This is not in the logs of the dashboard." >&2
}

# The rest is for install.sh.

more_options=
# Take option $1, or fail if there is none like that.
take_option() { return 1; }

# Before anything changes.
before_install() {
    # It would put the box's settings in the control center's .env.
    [ -z "${CONTROL_CENTER_JOIN_CODE:-}" ] ||
        fail "this is the folder of the control center, and that command is for a box. Run it on
the box, in the folder of the proxy. Nothing has changed here."
}

# Once .env is there with the settings from the environment.
before_start() {
    [ -z "$(value_now CONTROL_CENTER_HOST)" ] && can_ask || return 0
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
}

# Set the first password, unless there is one: UI_PASSWORD from the environment, or else a
# random one if somebody is there to read it. The control center keeps only its hash, so it
# does not go into .env. Sets password to what to say about it.
set_first_password() {
    status=0
    docker compose exec -T api python -m center password --is-set </dev/null || status=$?
    case $status in
    0)
        password="the one you set."
        return
        ;;
    3) ;;
    *) fail "could not look for the password. See: docker compose logs api" ;;
    esac
    password="none yet, so nobody can log in. Set it on this server, in this folder:
          docker compose exec api python -m center password"
    first=${UI_PASSWORD:-}
    [ -n "$first" ] || ! can_ask || first=$(random_password)
    [ -n "$first" ] || return 0
    # Not as an argument, which others on this machine could see.
    printf '%s\n' "$first" | docker compose exec -T api python -m center password --first ||
        return 0
    if [ -n "${UI_PASSWORD:-}" ]; then
        password="the one in UI_PASSWORD. Only its hash is kept."
    else
        password="$first
          Write it down: it is shown only now, and only its hash is kept."
    fi
}

# Once it runs, say how to use it.
after_start() {
    set_first_password
    page=$(docker compose port center 8089)
    boxes=$(docker compose port center 7443)
    port=${page##*:}
    host=$(value_now CONTROL_CENTER_HOST)

    echo
    echo "$title is running."
    echo "Page:     http://localhost:$port, on this server only. To open it on your own computer,"
    echo "          first run this there, and leave it running:"
    echo "          ssh -L $port:127.0.0.1:$port ${SUDO_USER:-$(id -un)}@${host:-your-server}"
    case $boxes in
    127.*) echo "Boxes:    come through WireGuard, SSH or a tunnel. For HTTPS, see BOXES_BIND in .env." ;;
    *) echo "Boxes:    can also come over HTTPS, on TCP port 7443." ;;
    esac
    [ -n "$host" ] ||
        echo "Warning:  CONTROL_CENTER_HOST in .env is empty, so only boxes with a tunnel of your own can join."
    echo "Password: $password"
}
