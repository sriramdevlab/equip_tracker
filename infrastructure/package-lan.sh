#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
host=${1:?Supply Mac LAN IPv4 address}
python3 -c 'import sys,ipaddress; a=ipaddress.IPv4Address(sys.argv[1]); assert a.is_private and not a.is_unspecified' "$host"
mkdir -p .lan
if [[ ! -f .lan/password ]]; then openssl rand -hex 32 | tr -d '\n' > .lan/password; fi
if [[ ! -f .lan/server.crt || "$(cat .lan/host)" != "$host" ]] || ! openssl x509 -checkend 86400 -noout -in .lan/server.crt; then
 openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 365 -subj "/CN=$host" -addext "subjectAltName=IP:$host" -keyout .lan/server.key -out .lan/server.crt
 printf '%s' "$host" > .lan/host
fi
COPYFILE_DISABLE=1 tar -czf cnc-simulator.tar.gz simulator/*.py simulator/requirements.txt ingestion/*.py profiles/machines.json profiles/vf2.json -C simulator start-linux.sh -C ../.lan server.crt host password
chmod 600 cnc-simulator.tar.gz
