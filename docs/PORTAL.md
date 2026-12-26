# Axon leasing portal

## Local accounts

Run bash run.sh and open http://localhost:5173. On the first visit choose your own Axon administrator email and password. Local setup closes once the first account exists. Keep the server on loopback. Password verifiers, organisation profiles, device records, assignment events and reviews persist in monitor.db. Back up this database with the SQLite backup command. Local sessions expire in 12 hours or on backend restart.

An Axon administrator can create and update Customers and Financiers. One profile maps to one login in this version. Onboarding provisions an account using the supplied password. No email is sent. Test the restricted view in a private window. Customers and financiers see only their currently assigned equipment, including meter hours, hours in the active lease, health, remaining life, status, dates and the buyback projection. They cannot edit equipment, query raw monitoring data, see other organisations or use administrative AI endpoints.

## Operating workflow

1. Create profiles in Customers and Financiers. Register assets in Add equipment. The machine type accepts custom identifiers.
2. Select a portfolio row and open Equipment settings. Record a serial number, manufacturer-rated life and the meter at the beginning of recorded history. Avoid counting hours already covered by telemetry twice. Unknown ratings leave residual life blank.
3. Automatically detect numeric readings or configure an explicit list of sensor keys and optional upper alert limits. An empty explicit list enables runtime-only monitoring. A missing configured sensor or offline state suppresses health. Sensor configuration filters analytics, while raw data remains stored. Use Monitoring to edit individual component rules.
4. Assign the lessee and financier independently. The standard lease term is five calendar years. February 29 rolls to February 28 in a non-leap year. The lease date refers to the start of a UTC calendar day. Changing customer or financier revokes the previous party's access on the next API request. Existing views refresh every 15 seconds. Prior assignments remain in the admin ledger.
5. The buyback forecast subtracts remaining calendar days times planned running hours per calendar day from current remaining hours. It is optional and uses a user assumption. The total meter combines the initial reading with observed running intervals of at most 20 seconds. Telemetry gaps can understate usage. Confirm the physical meter and service history before resale.
6. For buyback, clear both parties and select Bought back. If declined, clear the customer and select Marketplace review. Clear financier access before marking Sold. The marketplace list is an internal review queue. It does not publish listings, record financial transactions or automatically decide ownership.

## Scheduled analysis

The FastAPI process runs a review when a machine has no snapshot or its latest snapshot is at least one hour old. Change REVIEW_INTERVAL_SECONDS in .env to adjust the interval (minimum 60 seconds). A scan runs every minute. Leave the Mac awake and the backend running. A missed interval triggers a fresh review after startup. Run review on the Life reviews tab for an immediate assessment after configuration changes.

Each review preserves the hour budget, component estimates, health and findings. The dashboard shows the 12 most recent reviews. Ollama prioritizes supported findings when multiple findings exist. If unavailable, deterministic rules continue. Machine life measures the remaining rated hour budget. Component estimates use separate wear rules. Neither is a certified condition appraisal or resale valuation.

## Modules and deployment

- backend/identity.py handles login, role verification and organisation provisioning.
- backend/portfolio.py handles equipment settings, assignments and filtered read models.
- backend/reviews.py handles the single-process review worker. Use one API worker for this pilot.
- frontend/src/portal contains the portfolio, onboarding, assignments and reviews. Monitoring remains a separate admin module.
- For Supabase, apply migration 002 before giving partners access. It removes direct authenticated monitoring reads. Set an explicit admin role on the verified Axon membership. Existing memberships with a null role are denied. Use the backend to provision partner accounts. Keep service credentials on the server.

The local implementation is designed for a small pilot. Before external deployment, test Supabase in staging, implement recovery and user lifecycle controls, replace full-history replay with incremental hour counters and replace in-process locks with transactional database updates for multiple workers.
