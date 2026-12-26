import os
import paho.mqtt.client as mqtt

def client():
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=os.getenv("MQTT_CLIENT_ID",""))
    if os.getenv("MQTT_USERNAME"):
        c.username_pw_set(os.environ["MQTT_USERNAME"], os.environ["MQTT_PASSWORD"])
    if os.getenv("MQTT_TLS") == "true":
        c.tls_set(ca_certs=os.getenv("MQTT_CA") or None)
    return c

def connect(c):
    c.connect_async(os.getenv("MQTT_HOST","127.0.0.1"), int(os.getenv("MQTT_PORT","1883")), 30)
    c.loop_start()
