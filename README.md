# 📊 Dashboard Bot — AI Metric Anomaly Investigator

An agentic AI that automatically investigates why your metrics spiked or dropped. Give it an anomaly → watch it run SQL queries, slice dimensions, and surface a root-cause hypothesis.

## What it does

1. **Detects** anomalies using z-score on 7-day rolling baseline
2. **Visualises** 90-day trends with anomaly markers on an SVG chart
3. **Investigates** autonomously — Claude runs up to 6 SQL queries, slicing by country, platform, device, event type
4. **Hypothesises** — outputs a specific, data-backed root cause

## Setup

```bash
# Backend (port 8001)
cd backend
pip install -r requirements.txt
uvicorn main:app --port 8001 --reload
# DB auto-seeds on first run

# Frontend (port 3001)
cd frontend
npm install
npm run dev
```

Open http://localhost:3001 → Settings → paste Claude API key → Dashboard → click Investigate on any anomaly.

## Tech stack

- FastAPI + SQLite (72k mock events, 90 days)
- Agentic tool-use loop (Claude with `run_sql` + `get_metric_history` tools)
- Z-score anomaly detection
- React + inline SVG charts

