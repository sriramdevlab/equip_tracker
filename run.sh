#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ -f .env ]; then set -a; source .env; set +a; fi
# Avoid starting another broker, demo seeder and simulator on a repeat launch.
if curl -fsS --max-time 3 http://127.0.0.1:8000/openapi.json 2>/dev/null | grep -q '"/api/portfolio"'; then
 echo "Tracker API is already running on port 8000. Dashboard: http://localhost:5173"
 exit 0
fi
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
if [ "${LOCAL_OLLAMA:-false}" = true ] && [ -x .ollama-local/ollama ] && ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
 HOME="$PWD/.ollama-local" OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS="$PWD/.ollama-local/models" .ollama-local/ollama serve >.ollama-local/server.log 2>&1 &
fi
if [ "${LOCAL_BROKER:-true}" = true ]; then node frontend/broker.mjs & fi
.venv/bin/python -m uvicorn backend.main:app &
(cd frontend && exec node node_modules/vite/bin/vite.js) &
if [ "${SIMULATE:-true}" = true ]; then
 for attempt in {1..120}; do curl -sf http://127.0.0.1:8000/openapi.json >/dev/null && break; sleep 1; done
 curl -sf http://127.0.0.1:8000/openapi.json >/dev/null
 if [ -s "${DB_PATH:-monitor.db}" ] && [ "$(sqlite3 "${DB_PATH:-monitor.db}" "select count(*) from monitoring where kind='telemetry'")" != 0 ]; then export BACKFILL=0; fi
 sleep 1
 .venv/bin/python -m simulator.run &
fi
wait
