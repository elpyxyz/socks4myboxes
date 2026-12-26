#!/bin/sh
# Builds and starts the control center. If it is running already, this only restarts what
# the new build or a change to .env affects.
set -eu
cd "$(dirname "$0")/.."
. ./deploy/common.sh

need_docker
need_env
check_host
docker compose build
start || start_failed start
