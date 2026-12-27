# Axon equipment portal

Start with the [portal guide](docs/PORTAL.md) for account setup, assignments, buyback and scheduled reviews.

React, TypeScript, Vite, Tailwind, a shadcn-style Radix button and Recharts. FastAPI hosts a Paho MQTT subscriber in the same process. Devices only speak MQTT. The authenticated portal uses HTTP for management and reads fleet snapshots every five seconds. SQLite and the loopback broker provide a standalone development mode.

## Local launch

Use Node 20.19+ and Python 3.9–3.12 with curl and sqlite3. Run from the repository root.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
npm ci --prefix frontend
bash run.sh
```

Open http://localhost:5173 and http://127.0.0.1:8000/docs. Ctrl+C stops the processes. Create the first local Axon administrator on the welcome screen. Select Monitoring for the sensor dashboard. The first run seeds six registered CNC devices and streams ten minutes of synthetic history over MQTT followed by live readings. CNC-003 simulates elevated vibration. SQLite persists in monitor.db. Set DB_PATH to another file for a fresh demo.

Click a machine to view trends and edit upper sensor limits. Under Maintenance, edit a component or add one. Give each component a unique name. The name is the lookup key, so changing it creates a separate component. Reset for replacement sets the initial wear to zero and starts a new calculation at the reset time when saved. Record the replacement details separately in the service log.

## LAN broker and Linux simulator

See [the wire protocol](docs/MQTT_PROTOCOL.md). The bundled development broker binds only to loopback. For separate computers install Mosquitto on the broker host or supply an existing EMQX endpoint. For a dedicated Linux Mosquitto installation, infrastructure/mosquitto.conf is an example listener and infrastructure/equip.acl contains example permissions. Put the ACL at /etc/mosquitto/equip.acl and configure the listener once. Create the dedicated password file with mosquitto_passwd -c only when the file is new, then add the remaining accounts without -c. Give the broker read access. Restart the broker and allow the port only from the test LAN. The sample listener and ESP32 sketch are plaintext for isolated bench use. Configure TLS before production use.

On the dashboard laptop copy .env.example to .env, set LOCAL_BROKER=false, SIMULATE=false, MQTT_HOST to the broker IP, MQTT_USERNAME=ingestion and MQTT_PASSWORD to its own password. Keep DEMO=true for the six simulator registrations. Run bash run.sh. For EMQX Cloud use the assigned endpoint, MQTT_TLS=true, MQTT_PORT=8883 and MQTT_CA if required.

On the Linux node copy simulator/, ingestion/ and profiles/ together. From their parent directory run

```sh
python3 -m venv .venv
.venv/bin/pip install -r simulator/requirements.txt
export MQTT_HOST=192.168.1.10 MQTT_PORT=1883 MQTT_USERNAME=simulator
read -rs MQTT_PASSWORD
export MQTT_PASSWORD
BACKFILL=0 .venv/bin/python -m simulator.run
```

The simulator also accepts TENANT, FACTORY, PROFILE, COUNT and BACKFILL in seconds. Defaults are demo, plant-1, cnc, 6 and 600. For another profile register matching IDs first, e.g. motor-001 with device sim-motor-001. Run only one publisher per machine. Valid MQTT messages from unknown machines appear under **Add equipment → Discovered devices** for admins within the next portfolio refresh (15 seconds). Verify the factory, equipment ID, device ID and machine type before clicking **Approve**. Registration hides all candidates for that factory and machine. Only subsequent matching readings enter monitoring. Manual registration remains available. For a clean hardware installation set DEMO=false, SIMULATE=false and use a separate DB_PATH.

## ESP32

Install the ESP32 Arduino core and PubSubClient. Open firmware/cnc/cnc.ino, copy secrets.example.h to secrets.h and fill in Wi-Fi and broker details. Register plant-1 / cnc-101 / esp32-001 / cnc. Flash the sketch and ensure NTP is reachable. Change all matching identifiers and broker permissions for additional boards. The sketch generates bench readings. Replace those with calibrated measurements and actual machine state before field use.

## Supabase and portal integration

Apply database/migrations/001_monitoring.sql and then 002_portal.sql in a new Supabase project. For an existing project apply only pending migrations. Create a user in Auth and assign tenant membership in SQL using their actual UUID.

```sql
insert into public.memberships(tenant,user_id,role) values ('demo','YOUR-AUTH-USER-UUID','admin');
```

Set all three SUPABASE variables in the root .env. Put only the public URL, anon key and tenant in frontend/.env using frontend/.env.example. Restart. Supabase mode has no automatic device seeds. Register machines in Devices. Factories are identifiers on registrations. Direct monitoring reads are revoked. FastAPI checks roles and assignments before accessing data with the service key. Keep the service key exclusively on the server. Local SQLite login is for loopback development only.

Mount frontend/src/Monitoring.tsx under your portal's Monitoring route with token and tenant props. Include its styles and adapt the standalone sidebar and global CSS to the portal shell. Proxy /api to FastAPI. For Cloudflare Pages build frontend/dist with npm run build --prefix frontend, copy infrastructure/worker.js into dist/_worker.js and set API_ORIGIN to the HTTPS origin of an authenticated Supabase-mode API. Run a single persistent FastAPI worker on a private server with broker access. Pages does not host the subscriber.

## Calculation and AI behavior

Runtime and idle time sum observed intervals up to 20 seconds using the prior state. Utilization is running divided by running plus idle. Stopped, fault and unobserved time are excluded. Fleet averages cover online machines. Charts show the last 120 messages. Health starts at 100 and loses 18 per current alert. Isolation Forest compares a reading to the preceding same-state readings in the latest 240 samples when at least 40 are available.

Remaining hours equal rated hours less initial use and accumulated equivalent running hours, floored at zero. For uninterrupted running above the upper threshold, seconds beyond the configured duration accrue at the chosen multiplier. Changing a rule recalculates its history since the configured start. At one hour above threshold with a 10-minute duration and 1.5 multiplier, equivalent wear is 85 minutes. These configurable estimates and health scores are illustrative, not validated failure forecasts.

Optionally run Ollama locally with a tool-capable model, e.g. ollama pull llama3.2 and ollama serve if the daemon is not running. Ask for a report or a proposed rule. Review before applying. The model can request the selected machine summary and draft a rule. The backend computes life. Without Ollama the assistant falls back to a deterministic summary. Only use a trusted Ollama endpoint since machine data and maintenance notes are sent to it.

## Verification and limits

```sh
.venv/bin/python -m pytest -q
npm run build --prefix frontend
```

Designed for small pilot fleets. The API replays raw telemetry on refresh and stores it indefinitely. Add persisted rollups, retention, queueing, login rate limiting, password recovery and load tests before production. The current UI covers device registration and factory filtering. Tenant provisioning uses SQL. No command/control, failure-trained RUL model or automated work orders are included.

For the bundled broker with a separate Linux publisher, see [Linux simulator setup](docs/LINUX_SIMULATOR.md).

## Digital twin and residual life assistant

Open Maintenance or a machine detail page. Choose a component tab or a highlighted CNC spindle bearing or pump. The diagram is schematic and uses component names to identify these two locations. Every configured component is accessible by tab.

The life gauge shows the percentage of the original equivalent-hour budget left. The wear gauge uses the last hour of observed running intervals with a sensor reading. Rate equals 1 plus the fraction of seconds qualifying for extra wear times (multiplier minus 1). Projected running hours equal equivalent hours left divided by that rate. Offline machines and components with less than 60 observed running seconds show no projection. This short-window scenario is workload-sensitive and does not establish a failure date.

Explain calculation uses the local calculation. Ask uses Ollama to select relevant verified statements from the component calculation and falls back to a labeled rule summary if unavailable. The answer is a snapshot. Refresh it after conditions change. To use a trusted model host, set OLLAMA_URL and OLLAMA_MODEL in the Mac root .env and restart. The model receives the question and selected component evidence. It cannot save changes through this endpoint.

### Local Ollama on the development Mac

This workspace uses a project-local Intel-compatible Ollama CLI (0.11.10), stored under the ignored .ollama-local directory. The service listens on loopback. The root .env settings are

```dotenv
LOCAL_OLLAMA=true
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:0.6b
```

Start with `bash run.sh`. If Ollama is already listening, the launcher reuses it. The CLI and model files are machine-local and excluded from Git. For a new machine, install Ollama separately, run `ollama pull qwen3:0.6b` and set LOCAL_OLLAMA=false to use your existing service. Keep simulator hosts independent of the AI runtime.

Open Maintenance and select a component. Ask uses Ollama, while Explain calculation always returns the deterministic breakdown. The machine report uses the same Ollama model. The status indicator checks model availability every 30 seconds. Readiness means the configured model is installed. To test actual inference against the local demo run `.venv/bin/python tests/ollama_smoke.py`. The 0.6B model is compact and may make factual mistakes. Verify numerical claims against the dashboard and review proposed rules before applying them.

See [Equipment life lab](docs/LIFE_LAB.md) for the VF-2 demonstration and custom equipment profiles.
