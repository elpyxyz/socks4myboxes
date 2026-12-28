#!/bin/sh
# Updates and rolls back real installations in Docker, with new versions that work, that
# change the database, and that do not build or start. The versions come from a copy of
# this repository. Each case has containers and ports of its own, so all run at the same
# time, next to a control center that is there already. GitHub's checks run it.
#
#   ./tests/update.sh [works | database | broken]
set -eu

cd "$(dirname "$0")/.."
folder=$(mktemp -d)
if [ $# = 0 ]; then
    trap 'rm -rf "$folder"' EXIT
    ./deploy/build.sh # once, so that the cases find most of it done
    for case in works database broken; do
        ./tests/update.sh "$case" >"$folder/$case" 2>&1 &
        eval "$case=$!"
    done
    failed=
    for case in works database broken; do
        eval "wait \$$case" || failed="$failed $case"
        echo "=== $case"
        cat "$folder/$case"
    done
    [ -z "$failed" ] || echo "These failed:$failed" >&2
    [ -z "$failed" ]
    exit
fi
case $1 in
works) number=1 ;;
database) number=2 ;;
broken) number=3 ;;
*) exit 2 ;;
esac
export COMPOSE_PROJECT_NAME="socks4myboxes-test-$1"
origin=$folder/origin
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.com

fail() {
    echo "tests/update.sh: $*" >&2
    exit 1
}

clean_up() {
    docker compose down -v --remove-orphans --rmi all
    rm -rf "$folder"
}

# Commit what is in the origin as version $1.
release() {
    echo "$1" >"$origin/center/release"
    git -C "$origin" add -A
    git -C "$origin" commit -q -m "Version $1"
    git -C "$origin" tag "v$1.0.0"
}

# Whether version $1 is checked out, running and healthy.
expect_version() {
    [ "$(git log -1 --format=%s)" = "Version $1" ] || fail "the checkout is not at version $1"
    for service in api gate records authority tunnel ssh; do
        [ "$(docker compose exec -T "$service" cat center/release)" = "$1" ] ||
            fail "$service does not run version $1"
    done
    curl -sS --fail -o /dev/null http://127.0.0.1:1809$number/api/health
}

add_box() {
    docker compose exec -T api python -c '
import sys
from center.store import Store
Store("/data/center.db").add_box(sys.argv[1], "https", "", 0)' "$1"
}

# Whether these are the boxes in the database $1.
expect_boxes() {
    boxes=$(docker compose exec -T api python -c '
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
print(*(name for name, in db.execute("SELECT name FROM boxes ORDER BY name")))' "$1")
    [ "$boxes" = "$2" ] || fail "the boxes in $1 are '$boxes', not '$2'"
}

# GitHub, which has seen all tests pass.
mkdir "$folder/bin"
cat >"$folder/bin/curl" <<END
#!/bin/sh
case "\$*" in
*https://api.github.com/*) echo '{ "total_count": 1 }' ;;
*) PATH='$PATH' exec curl "\$@" ;;
esac
END
chmod +x "$folder/bin/curl"
PATH=$folder/bin:$PATH

git clone -q --no-tags . "$origin"
git -C "$origin" checkout -q -B main
release 1
git clone -q -b main "$origin" "$folder/checkout"
cd "$folder/checkout"
# auto-update.sh wants a repository on GitHub. Git goes to the copy instead.
git remote set-url origin https://github.com/test/test.git
git config "url.$origin.insteadOf" https://github.com/test/test.git
trap clean_up EXIT
trap 'exit 1' INT TERM

if ./deploy/update.sh; then fail "it updated what is not installed"; fi
CONTROL_CENTER_HOST=control.example.com BOXES_BIND=127.0.1.$number UI_PORT=1809$number \
    BOXES_SSH_PORT=1222$number WIREGUARD_PORT=5192$number ./deploy/install.sh --without-pull
if ./deploy/rollback.sh; then fail "it went back without an update"; fi
add_box first
cp .env "$folder/env"
key=$(docker compose exec -T authority sha256sum /authority/ca.key)

case $1 in
works)
    # From an installation whose images are gone, and that is stopped halfway.
    docker compose build
    docker compose stop gate records
    # At a release, not on a branch.
    git checkout -q --detach
    git branch -q -D main
    release 2
    ./deploy/update.sh
    expect_version 2
    add_box second
    ./deploy/update.sh # to nothing newer, which must not lose the way back
    ./deploy/rollback.sh
    expect_version 1
    expect_boxes /data/center.db "first second"
    if ./deploy/rollback.sh; then fail "it went back twice"; fi

    # By itself: not what somebody went back from, nor what is not released.
    ./deploy/auto-update.sh now
    expect_version 1
    release 3
    release 4
    git -C "$origin" tag -d v4.0.0
    ./deploy/auto-update.sh now
    expect_version 3
    ./deploy/auto-update.sh now
    expect_version 3

    ./deploy/update.sh # to version 4
    ./deploy/update.sh # to nothing newer, which must not be in the way of the next update
    release 5
    ./deploy/update.sh
    expect_version 5
    ;;
database)
    # One more step in the list of versions.
    python3 - "$origin/center/database.py" <<'END'
import sys
path = sys.argv[1]
text = open(path).read()
end = text.index("\n)\n", text.index("VERSIONS = ("))
new = '\n    ("CREATE TABLE new (x INTEGER) STRICT",),'
open(path, "w").write(text[:end] + new + text[end:])
END
    release 2
    ./deploy/update.sh
    expect_version 2
    add_box second
    ./deploy/rollback.sh
    expect_version 1
    expect_boxes /data/center.db first
    expect_boxes /data/undone-update.db "first second"
    ;;
broken)
    echo "raise SystemExit(1)" >"$origin/center/__main__.py"
    release 2
    if ./deploy/update.sh; then fail "it did not say that the update failed"; fi
    expect_version 1
    expect_boxes /data/center.db first
    ./deploy/auto-update.sh now # which leaves it out from now on
    expect_version 1

    echo "RUN false" >>"$origin/center/Dockerfile"
    release 3
    before=$(docker compose ps -q)
    if ./deploy/auto-update.sh now; then fail "it did not say that the update failed"; fi
    [ "$before" = "$(docker compose ps -q)" ] || fail "a build that failed restarted something"
    docker compose exec -T api python -c '
import sqlite3
texts = [text for text, in sqlite3.connect("/data/center.db").execute(
    "SELECT text FROM logs WHERE event = \"Update failed\" ORDER BY number")]
assert [text[:7] for text in texts] == ["v3.0.0 "], texts' ||
        fail "the dashboard does not say that the update failed"

    expect_version 1

    # Once it is solved, the way back is still to what ran. Without a copy of the database
    # there would be none, so then it does not start the new version.
    git -C "$origin" checkout -q v1.0.0 -- center
    release 4
    docker compose exec -T api mkdir -p /data/before-update.db.new/full
    if ./deploy/update.sh; then fail "it updated without a way back"; fi
    [ "$before" = "$(docker compose ps -q)" ] || fail "a copy that failed restarted something"
    expect_version 1
    docker compose exec -T api rm -r /data/before-update.db.new
    ./deploy/update.sh
    expect_version 4
    ./deploy/rollback.sh
    expect_version 1
    ;;
esac

cmp .env "$folder/env"
[ "$key" = "$(docker compose exec -T authority sha256sum /authority/ca.key)" ] ||
    fail "the key that lets boxes in has changed"
echo "Everything worked."
