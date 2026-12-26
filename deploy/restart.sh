#!/bin/sh
# Restarts the whole control center, also with a new build or changes to .env. The boxes
# connect again by themselves. You have to log in again.
set -eu
cd "$(dirname "$0")/.."
. ./deploy/common.sh

need_docker
need_env
check_host
docker compose build
start --force-recreate || start_failed restart
