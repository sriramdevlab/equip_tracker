#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then python3 -m venv .venv; fi
.venv/bin/python -c 'import paho.mqtt.client as m; assert m.CallbackAPIVersion' 2>/dev/null || .venv/bin/python -m pip install -r simulator/requirements.txt
export MQTT_HOST="$(cat host)" MQTT_USERNAME=simulator MQTT_PASSWORD="$(cat password)"
export MQTT_TLS=true MQTT_CA="$PWD/server.crt" MQTT_PORT=8883 MQTT_CLIENT_ID=linux-cnc
export BACKFILL=0 PROFILE=cnc COUNT=6 TENANT=demo FACTORY=plant-1
exec .venv/bin/python -u -m simulator.run
