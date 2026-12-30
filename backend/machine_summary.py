"""Render observed values without inferring lease terms or fault causes."""
import re

DEFAULT = "Generate a health report, explain anomalies and estimate remaining component life."
ENGINE = "Axon AI Engine"


def duration(seconds):
    hours, minutes = divmod(int(seconds)//60, 60)
    if hours:
        return f"{hours:,} h {minutes} min"
    return f"{minutes} min" if minutes else ("Under a minute" if seconds else "0 h")


def summary(data):
    run, idle = data["run"], data["idle"]
    lines = ["Summary", f'{data["machine"]} · {data["state"].capitalize()}',
             f"Recorded runtime · {duration(run)}"]
    if run + idle:
        lines.append(f'Utilisation · {data["utilization"]}% of recorded running and idle time')
    if data["state"] == "offline":
        lines.append("Offline. Readings and alerts reflect the last recorded state.")
    lines += ["", "Alerts"]
    if not data["alerts"]:
        lines.append("No recorded alerts." if data["metrics"] else "No sensor readings available.")
    for alert in data["alerts"]:
        if alert == "Unusual sensor pattern":
            alert += ". Compare recent readings with normal operation. The cause is unconfirmed."
        lines.append("- " + alert)
    lines += ["", "Estimated component life"]
    if not data["components"]:
        lines.append("No component wear rules configured.")
    for part in data["components"]:
        text = f'- {part["name"]} · {part["left"]:,.1f} equivalent hours remaining'
        if part.get("projected_hours") is not None:
            text += f' · about {part["projected_hours"]:,.1f} operating hours at recent load'
        lines.append(text)
    if data["components"]:
        lines.append("Wear estimates depend on operating conditions and are not failure dates.")
    return "\n".join(lines)


def clean_reply(text, model):
    text = text.replace(model, ENGINE)
    return re.sub(r"\b(?:ollama|qwen[\w.:-]*|llama[\w.:-]*)\b", ENGINE, text, flags=re.I)
