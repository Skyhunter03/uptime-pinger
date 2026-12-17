# uptime-pinger

Keeps the Sentrix API (Render free plan) from sleeping by requesting its
health endpoint every 5 minutes, 07:30–00:30 IST, with GitHub Actions.

- `ping.yml` — the ping, every 5 minutes.
- `stay-active.yml` — a monthly commit so GitHub keeps the schedule enabled.

Only public health URLs live here; no secrets.
