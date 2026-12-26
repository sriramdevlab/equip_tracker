#include <WiFi.h>
#include <PubSubClient.h>
#include <time.h>
#include "secrets.h"

WiFiClient network;
PubSubClient mqtt(network);
unsigned long lastSent;
uint32_t seq = 0, boot;

void setup() {
  WiFi.begin(SSID_NAME, WIFI_PASS);
  WiFi.setAutoReconnect(true);
  configTime(0, 0, "pool.ntp.org");
  mqtt.setServer(MQTT_HOST, 1883);
  mqtt.setBufferSize(768);
  boot = esp_random();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) { delay(500); return; }
  if (!mqtt.connected() && !mqtt.connect("esp32-001", MQTT_USER, MQTT_PASS)) {
    delay(3000); return;
  }
  mqtt.loop();
  time_t now = time(nullptr);
  if (now < 1700000000 || millis() - lastSent < 5000) return;
  lastSent = millis();
  // Bench data only. Replace with calibrated machine readings and actual machine state.
  char payload[512];
  snprintf(payload, sizeof(payload),
    R"({"schema_version":"1.0","message_id":"esp-%u-%u","timestamp":%lld,"machine_id":"cnc-101","machine_type":"cnc","device_id":"esp32-001","state":"running","metrics":{"spindle_rpm":2850,"temperature_c":%.1f,"vibration_mm_s":3.1,"current_a":12}})",
    boot, ++seq, (long long)now, 55.0 + random(50)/10.0);
  mqtt.publish(MQTT_TOPIC, payload, false);
}
