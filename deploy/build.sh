#!/bin/sh
# Builds the images of the control center, without starting or restarting anything. Use
# run.sh afterwards. It needs no .env, so a CI job can use it as a check.
set -eu
cd "$(dirname "$0")/.."
. ./deploy/common.sh

need_docker
[ ! -e .env ] || need_env
docker compose build
