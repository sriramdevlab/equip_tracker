import json, math, random, time, os, uuid
from ingestion.mqtt import client, connect

profiles = json.load(open("profiles/machines.json"))
boot = uuid.uuid4().hex
kind = os.getenv("PROFILE","cnc")
prefix = "industrial/v1/"+os.getenv("TENANT","demo")+"/"+os.getenv("FACTORY","plant-1")+"/"
count = int(os.getenv("COUNT","6"))

def sample(i, t):
    if kind == "haas-vf2":
        from simulator.twin import readings, reference
        scenario = os.getenv("SCENARIO", "normal")
        name = f"{kind}-{i:03}"
        return name, dict(schema_version="1.0", message_id=f"{boot}-{i}-{t}",
            device_id="sim-"+name, machine_id=name, machine_type=kind,
            timestamp=t, state="running", metrics=readings(reference()["sensors"], scenario, t))
    wave = math.sin(t/26+i)*.09 + math.cos(t/11)*.04
    state = "idle" if i==5 or int(t/120+i)%13==0 else "running"
    metrics = {k:round(v[0]*(1+wave+random.uniform(-.06,.06)),2) for k,v in profiles[kind].items()}
    if i==3 and "vibration_mm_s" in metrics:
        metrics["vibration_mm_s"] += 3
    if state=="idle":
        for key in metrics:
            if "rpm" in key: metrics[key]=0
    name = f"{kind}-{i:03}"
    return name,dict(schema_version="1.0",message_id=f"{boot}-{i}-{t}",device_id="sim-"+name,
        machine_id=name,machine_type=kind,timestamp=t,state=state,metrics=metrics)

if __name__=="__main__":
    c=client()
    print("Connecting to",os.getenv("MQTT_HOST","localhost"),os.getenv("MQTT_PORT","1883"))
    c.on_connect=lambda c,u,f,rc,p: print("MQTT connection:",rc)
    c.on_connect_fail=lambda c,u: print("Connection failed. Check IP, firewall, TLS certificate and time. Retrying...")
    connect(c)
    while not c.is_connected(): time.sleep(.2)
    start=int(time.time())
    t=start-int(os.getenv("BACKFILL","600"))
    while True:
        if c.is_connected():
            for i in range(1,count+1):
                name,data=sample(i,t)
                c.publish(prefix+name+"/telemetry",json.dumps(data),1).wait_for_publish(5)
            print("Sent batch:", count, "machines at", t)
        t+=5
        time.sleep(max(0,t-time.time()))
