"""Read-only component analysis. The model cannot write to the registry."""
import json
from . import ollama
import httpx


def life_report(machine, rule, question):
    reading = machine["metrics"].get(rule["metric"])
    projection = rule["projected_hours"]
    summary = [
        f'{rule["name"]} has {rule["left"]:,.2f} equivalent hours left '
        f'({rule["percent"]}% of {rule["rated"]:,.0f} rated hours).',
        f'Initial use was {rule["used"]:,.2f} h. The rule charges {rule["factor"]}× '
        f'after {rule["duration"]} continuous running seconds above {rule["threshold"]} '
        f'on {rule["metric"]}.'
    ]
    if projection is None:
        summary.append("Projection paused. Check connectivity and collect at least 60 running seconds with this sensor.")
    else:
        summary.append(f'{rule["accelerated_seconds"]} of {rule["observed_seconds"]} observed running seconds '
                       f'qualified for extra wear in the last hour. At this mix, expect about '
                       f'{projection:,.1f} more operating hours. A different workload changes this estimate.')
    if rule["percent"] <= rule["warn"]:
        summary.append("Below the configured life warning. Schedule an inspection and check replacement records.")
    if machine["state"] != "offline" and reading is not None and reading > rule["threshold"]:
        summary.append("Latest reading exceeds the wear threshold. Verify the reading and review the component trend.")
    if not question.strip():
        return {"source":"Rule analysis","answer":" ".join(summary)}

    facts = {"life": summary[0], "wear": summary[1], "projection": summary[2],
             "inspection": " ".join(summary[3:]) or "Review the sensor trend and maintenance history before changing the wear rule.",
             "reading": f'Latest {rule["metric"]} reading is {reading}. Machine state: {machine["state"]}.',
             "assumptions": "This is an estimate from configured wear rules. It cannot establish an exact failure date."}
    if rule["accelerated_seconds"]:
        facts["wear"] += " Sustained readings above this limit qualified for accelerated wear."
    return select_facts(facts, question)


def select_facts(facts, question, required=()):
    messages = [
        {"role":"system","content":(
            "Select the relevant facts to answer the question. For faster wear select wear, "
            "reading and projection. For timing select life and projection. For advice select inspection. "
            "Return only a JSON list of fact keys. Facts: "+json.dumps(facts))},
        {"role":"user","content":question}
    ]
    schema = {"type":"array","items":{"type":"string","enum":list(facts)},"minItems":1,"maxItems":4}
    try:
        with httpx.Client(timeout=120) as client:
            reply = ollama.chat(client,messages,schema=schema)
            keys = json.loads(reply["content"])
            if isinstance(keys,list) and keys and all(k in facts for k in keys):
                ordered = list(dict.fromkeys([*required, *keys]))
                if "wear" in ordered and "projection" not in ordered:
                    ordered.append("projection")
                return {"source":"Ollama","answer":" ".join(facts[k] for k in ordered)}
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError):
        pass
    return {"source":"Rule analysis · Ollama unavailable or response incomplete",
            "answer":" ".join(facts.values())}
