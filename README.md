# 📊 Dashboard Bot — AI Metric Anomaly Investigator

An agentic AI that automatically investigates why your metrics spiked or dropped. Give it an anomaly → watch it run SQL queries, slice dimensions, and surface a root-cause hypothesis.

## What it does

1. **Detects** anomalies using z-score on 7-day rolling baseline
2. **Visualises** 90-day trends with anomaly markers on an SVG chart
3. **Investigates** autonomously — Claude runs up to 6 SQL queries, slicing by country, platform, device, event type
4. **Hypothesises** — outputs a specific, data-backed root cause

## 3 planted anomalies to find

| Day | Metric | What happened |
|-----|--------|---------------|
| Day 30 | Signups | iOS signups in India collapse 90% — App Store outage |
| Day 60 | Revenue | US desktop revenue spikes 3.5× — pricing bug / flash sale |
| Day 75 | Conversions | Android Brazil churn surges 5× — bad app update |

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

## Resume talking points

- "Multi-step agentic reasoning with tool use — Claude decides which SQL queries to run based on previous results"
- "Autonomous dimension slicing: country → platform → device → cross-slice"
- "Statistical anomaly detection using z-score on rolling 7-day baseline"
- "The agent has a budget of 6 tool calls and must form a hypothesis within that constraint — shows understanding of agentic loop design"
