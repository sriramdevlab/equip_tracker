# Run the CNC simulator from another Linux node

The Mac runs the dashboard, subscriber and broker. Only MQTT over TLS is exposed on the selected LAN address. The Linux node initiates the connection. No broker or web server is needed on Linux.

## Mac setup

Run `bash infrastructure/package-lan.sh 192.168.1.8` with the current LAN IPv4 address. Set the following in the root .env and restart with `bash run.sh`.

```dotenv
LOCAL_BROKER=true
LAN_MQTT_IP=192.168.1.8
SIMULATE=false
DEMO=true
```

The resulting cnc-simulator.tar.gz contains a publisher password and the public server certificate. Transfer privately, e.g. with scp. Never copy .lan/server.key. To rotate credentials move .lan to a private backup location and regenerate the package, then restart. Repackage and restart after an IP change or before certificate expiry (365 days).

## Linux setup

Use Python 3.9+ with venv and pip. On Debian/Ubuntu install python3-venv if needed. The first launch downloads paho-mqtt. In the folder containing the archive run

```sh
mkdir -p ~/cnc-simulator
tar xzf cnc-simulator.tar.gz -C ~/cnc-simulator
cd ~/cnc-simulator
bash start-linux.sh
```

Expect MQTT connection success and six samples every five seconds. Ctrl+C stops publishing. The package uses client ID `linux-cnc`. For a second publisher, use a unique client ID such as `linux-cnc-line2` and distinct machine IDs. Two connections with the same client ID disconnect each other. The TLS simulator may publish non-retained messages up to 16 KiB on `industrial/v1/demo/plant-1/<machine>/telemetry`. Machine IDs must match the payload's `machine_id` and contain 1–64 ASCII letters, digits, underscores or hyphens. Approve unknown machines under Add equipment → Discovered devices. Check the Mac terminal for “Publish denied” if the simulator disconnects after publishing. On the Mac visit http://localhost:5173. Machines time out after 20 seconds without samples.

If unsuccessful, verify the Mac IP using ipconfig getifaddr en0, check the two clocks, allow incoming Node connections on the Mac for the trusted LAN, and check Wi-Fi client isolation. From Linux test TCP connectivity with nc -vz 192.168.1.8 8883. Do not forward this port on your router.
