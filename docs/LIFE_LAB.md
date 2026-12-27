# Equipment life lab

Sign in as an administrator. Select **Equipment life lab**. The lab runs without registration, hardware or an AI download. It generates a time-aligned ten-minute window every five seconds. Changing modes replays the same clock under different operating assumptions. It does not change the MQTT publisher or write simulated rows to the fleet.

## Two-minute demonstration

1. Select Normal. The spindle bearing has 20,000 assumed equivalent hours less 14,600 already used. At 8 hours/day, its 5,400-hour budget corresponds to 675 days.
2. Choose Degraded. Vibration stays above the demo threshold. At a 2.1× wear factor, the same budget lasts about 2,571 operating hours. Compare the individual sensor plots and component rows.
3. Set daily use to 16 and review to 180 days. The bearing budget reaches zero before review. Try High duty to see a mixed exposure. Zero remaining budget calls for review, not a claim that a machine has failed.
4. Ask about the first component. Ollama selects calculated facts. When it is unavailable, the portal shows the rule summary. Pause and print the assessment.
5. A cost base is optional. The illustrative amount uses the lowest remaining budget fraction and excludes salvage, repairs and depreciation. Keep market evidence separate.

[Haas VF-2 specifications](https://www.haascnc.com/mx/Community/pre-install-guide/VF-2.html) document the standard 8,100 rpm spindle and 22.4 kW power. Signals are correlated synthetic waveforms. No other rating, initial age, threshold, component lifetime, maintenance instruction or acceleration factor in this demo is a manufacturer specification. No physical asset was measured.

## Additional equipment

Expand Equipment profiles. Paste a plain text manual excerpt to select candidate numeric lines. Only verbatim lines are returned. Review all units and assumptions, replace the template fields, use a unique key and save the profile. The same key creates another immutable version. The built-in haas-vf2 key is reserved. The admin controls approval. Use the device profile key and exact MQTT metric keys. For different opening counters, choose an appropriate version for the specific asset. Simulated channels interpolate between normal and stress. The maximum is a simulation cap. Each component has one above/below exposure rule.

Use a common life unit per profile. For a press this could be cycles and cycles per day. A profile cannot combine independent wear units or model a nonlinear damage law. The system does not infer lifetimes from a manual. A recent running sample, complete channels and at least 60 observed running seconds are required. Gaps over 20 seconds are excluded. During each assessment the opening wear is fixed, and the measured duty mix projects remaining life. Revise opening wear after service or a new meter reading. Do not treat the ten-minute window as total lifetime usage.

Optional component history entries use equivalent age and a boolean failed flag. False is right-censoring. Conditional Kaplan–Meier survival uses only observations beyond current wear and within follow-up support. Its reliability depends on comparable cohorts, accurate event labels and non-informative censoring. Optional sales use remaining_fraction (0 to 1) and price_inr. At least three comparable sales within ten percentage points of condition at review are required. Neither source is populated with invented observations. This prototype has no validated model of whole-machine failures or market value.

## Separate MQTT demonstration

From the project root on the broker host, with the normal Python environment installed, run one publisher only.

```sh
PROFILE=haas-vf2 COUNT=1 FACTORY=simulation BACKFILL=0 SCENARIO=heavy .venv/bin/python -m simulator.run
```

The Ubuntu systemd example in infrastructure/axon-vf2.service uses loopback only. Restart that unit after a simulator code change. Stop it with sudo systemctl disable --now axon-vf2 if no longer needed. This feed is separate from the remote simulator. Verify simulation / haas-vf2-001 and sim-haas-vf2-001 under Add equipment before approval. After approval allow at least one minute of new readings, then select the registered feed in the lab. The MQTT feed still represents simulated data.
