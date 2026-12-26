# Machine telemetry protocol 1.0

The ESP32, simulator or gateway publishes one UTF-8 JSON object per MQTT message. There is no HTTP device endpoint. The long-running Python subscriber uses MQTT 3.1.1 and subscribes at QoS 1 to `industrial/v1/+/+/+/telemetry`.

## Topic

`industrial/v1/{tenant}/{factory}/{machine}/telemetry`

Example for the included ESP32 sketch

`industrial/v1/demo/plant-1/cnc-101/telemetry`

Register the device in Devices first. Use exact case. Each identifier uses 1–64 ASCII letters, digits, underscores or hyphens. The broker must bind each publisher identity to its own exact topic. Tenant and factory come from this ACL-protected topic. Registration alone cannot authenticate a publisher.

## Example message

Replace the timestamp with the current Unix time in **seconds** and assign a fresh message ID for each new measurement.

```json
{
  "schema_version": "1.0",
  "message_id": "boot42-712",
  "timestamp": 1798258324,
  "device_id": "esp32-001",
  "machine_id": "cnc-101",
  "machine_type": "cnc",
  "state": "running",
  "metrics": {
    "spindle_rpm": 2850,
    "temperature_c": 64.5,
    "vibration_mm_s": 2.8,
    "current_a": 12.6
  }
}
```

All fields above the metrics entries are required, including metrics. Send a full snapshot of 1–64 finite numeric readings with identifier keys. No numeric strings, nulls or nested sensor objects. Maximum encoded payload 16 KiB. Unknown numeric sensor keys appear in machine details. Keep units consistent. The server checks the registered device ID, machine ID and profile. Allowed profiles are cnc, forklift, motor, compressor and generator. See profiles/machines.json for suggested sensors, nominal values and illustrative upper limits. State is one of running, idle, stopped or fault. Gateways can translate CAN, RS-485 or Modbus readings locally into this same envelope.

## Delivery and time

- Publish every five seconds, retain false. Prefer QoS 1. PubSubClient on ESP32 sends QoS 0 and may lose readings. MQTT acknowledgements confirm broker receipt only.
- Use a unique MQTT client ID per connection. Generate message IDs from a unique boot ID and sequence. Retry the same reading with its original ID and timestamp. First stored message wins per tenant/factory/machine/ID.
- Sync UTC clocks. Positive integer seconds only. Over five seconds into the future is rejected. Past readings can be replayed. Preserve acquisition time and publish one sample per machine per timestamp.
- No sample for 20 seconds means offline. No independent status or command topic is consumed in this MVP. Missing intervals over 20 seconds accrue no runtime or wear. Automatic disconnect buffering is not provided.
- Keep credentials out of payloads. Use TLS with broker certificate validation on untrusted networks. Use separate credentials for the subscriber and each publisher. Restrict the simulator wildcard to isolated test factories.

## Smoke test

After registering cnc-101 with device esp32-001 and profile cnc on the local demo broker, run this from the broker laptop.

```sh
now=$(date +%s)
mosquitto_pub -h 127.0.0.1 -q 1 -t industrial/v1/demo/plant-1/cnc-101/telemetry -m "{\"schema_version\":\"1.0\",\"message_id\":\"test-$now\",\"timestamp\":$now,\"device_id\":\"esp32-001\",\"machine_id\":\"cnc-101\",\"machine_type\":\"cnc\",\"state\":\"running\",\"metrics\":{\"temperature_c\":65}}"
```
