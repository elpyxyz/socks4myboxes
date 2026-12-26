#!/bin/sh
# Stops the control center until you use run.sh, also after a reboot. The boxes, the
# password, the keys and the rest of the data are kept.
set -eu
cd "$(dirname "$0")/.."
. ./deploy/common.sh

need_docker
[ ! -e .env ] || need_env
docker compose down --remove-orphans
