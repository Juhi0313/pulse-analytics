import sqlite3, json, asyncio, httpx, os, math
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from pathlib import Path
from typing import Optional
from llm import LLMProvider, PROVIDERS

# ── Config from .env ─────────────────────────────────────────────────────────
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "groq")
LLM_API_KEY  = os.getenv("LLM_API_KEY", "")
LLM_MODEL    = os.getenv("LLM_MODEL", "")

app = FastAPI(title="Pulse Analytics API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
DB = "analytics.db"

def query(sql: str, params=()) -> list[dict]:
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(sql, params).fetchall()
    conn.close()
    return [dict(r) for r in rows]

TOOLS = [
    {"type":"function","function":{"name":"run_sql","description":"Read-only SQL SELECT on analytics DB. Tables: events(ts,date,hour,event_type,user_id,country,platform,device,revenue,referrer,feature), daily_metrics(date,signups,active_users,revenue,conversions,page_views,retention_d1,retention_d7,arpu,churn_rate). Always add LIMIT.","parameters":{"type":"object","properties":{"sql":{"type":"string"},"label":{"type":"string"}},"required":["sql","label"]}}},
    {"type":"function","function":{"name":"get_dimension_breakdown","description":"Breakdown of a metric by dimension for date range","parameters":{"type":"object","properties":{"metric":{"type":"string","enum":["signups","revenue","conversions","churn","active_users"]},"dimension":{"type":"string","enum":["country","platform","device","hour","referrer","feature"]},"start_date":{"type":"string"},"end_date":{"type":"string"}},"required":["metric","dimension","start_date","end_date"]}}},
    {"type":"function","function":{"name":"compare_periods","description":"Compare metric between two date periods","parameters":{"type":"object","properties":{"metric":{"type":"string"},"period_a_start":{"type":"string"},"period_a_end":{"type":"string"},"period_b_start":{"type":"string"},"period_b_end":{"type":"string"}},"required":["metric","period_a_start","period_a_end","period_b_start","period_b_end"]}}}
]

def execute_tool(name: str, args: dict) -> str:
    if name == "run_sql":
        sql = args.get("sql","")
        if any(w in sql.upper() for w in ["INSERT","UPDATE","DELETE","DROP","CREATE","ALTER"]):
            return "Error: read-only"
        try:
            rows = query(sql)
            return json.dumps(rows[:60], default=str) if rows else "[]"
        except Exception as e:
            return f"SQL error: {e}"
    if name == "get_dimension_breakdown":
        m,dim,s,e = args["metric"],args["dimension"],args["start_date"],args["end_date"]
        etype = {"signups":"signup","revenue":"purchase","conversions":"purchase","churn":"churn","active_users":"login"}.get(m,"signup")
        col = "SUM(revenue)" if m=="revenue" else "COUNT(*)"
        try:
            rows = query(f"SELECT {dim}, {col} as val FROM events WHERE date BETWEEN ? AND ? AND event_type=? GROUP BY {dim} ORDER BY val DESC LIMIT 20",(s,e,etype))
            return json.dumps(rows,default=str)
        except Exception as ex: return f"Error: {ex}"
    if name == "compare_periods":
        m = args["metric"]
        col = {"signups":"signups","active_users":"active_users","revenue":"revenue","conversions":"conversions","page_views":"page_views"}.get(m,"signups")
        try:
            a = query(f"SELECT AVG({col}) as avg, SUM({col}) as total FROM daily_metrics WHERE date BETWEEN ? AND ?",(args["period_a_start"],args["period_a_end"]))
            b = query(f"SELECT AVG({col}) as avg, SUM({col}) as total FROM daily_metrics WHERE date BETWEEN ? AND ?",(args["period_b_start"],args["period_b_end"]))
            return json.dumps({"period_a":a[0],"period_b":b[0]},default=str)
        except Exception as ex: return f"Error: {ex}"
    return "Unknown tool"

async def run_agent(metric, spike_date, spike_value, baseline, change_pct):
    llm = LLMProvider(LLM_PROVIDER, LLM_API_KEY, LLM_MODEL)
    system = """You are a senior data analyst investigating metric anomalies.
Investigate: 1) trend context 2) slice by country 3) slice by platform 4) cross-slice suspicious dims 5) check correlated metrics 6) state specific hypothesis with numbers.
Tables: events(ts,date,hour,event_type,user_id,country,platform,device,revenue,referrer,feature), daily_metrics(date,signups,active_users,revenue,conversions,page_views,retention_d1,retention_d7,arpu,churn_rate)
event_type values: signup, purchase, page_view, login, churn. Max 6 tool calls."""
    user_msg = f"Investigate: metric={metric}, date={spike_date}, value={spike_value:,.0f}, baseline={baseline:,.0f}, change={change_pct:+.1f}%"
    messages = [{"role":"system","content":system},{"role":"user","content":user_msg}]
    steps = []
    for _ in range(8):
        body = {"model":llm.model,"max_tokens":1200,"messages":messages,"tools":TOOLS,"tool_choice":"auto"}
        async with httpx.AsyncClient(timeout=90) as client:
            resp = await client.post(f"{llm.config['base_url']}/chat/completions",headers=llm._headers(),json=body)
        if resp.status_code != 200:
            steps.append({"type":"error","text":f"LLM error {resp.status_code}: {resp.text[:200]}"})
            break
        data = resp.json(); choice = data["choices"][0]; finish = choice.get("finish_reason","stop"); msg = choice["message"]
        messages.append({"role":"assistant","content":msg.get("content") or "","tool_calls":msg.get("tool_calls",[])})
        if msg.get("content"):
            steps.append({"type":"conclusion","text":msg["content"]})
        if finish=="tool_calls" or msg.get("tool_calls"):
            tool_msgs = []
            for tc in (msg.get("tool_calls") or []):
                fn = tc["function"]; args = json.loads(fn.get("arguments","{}"))
                result = execute_tool(fn["name"],args)
                step = {"type":"query","label":args.get("label",fn["name"]),"tool":fn["name"],"args":args,"result":[]}
                try: step["result"] = json.loads(result) if result.startswith(("[","{")) else result
                except: step["result"] = result
                steps.append(step)
                tool_msgs.append({"role":"tool","tool_call_id":tc["id"],"content":result})
            messages.extend(tool_msgs); yield steps; steps=[]; continue
        yield steps; steps=[]; break
    yield [{"type":"done"}]

def detect_anomalies(z_thresh=2.0):
    rows = query("SELECT * FROM daily_metrics ORDER BY date")
    if not rows: return []
    anomalies = []
    for m in ["signups","active_users","revenue","conversions","churn_rate"]:
        values = [(r["date"],r.get(m)) for r in rows if r.get(m) is not None]
        for i in range(7,len(values)):
            window = [v for _,v in values[i-7:i]]
            avg = sum(window)/len(window)
            std = (sum((x-avg)**2 for x in window)/len(window))**0.5
            date,val = values[i]
            if std>0:
                z = abs((val-avg)/std)
                if z>=z_thresh:
                    anomalies.append({"date":date,"metric":m,"value":round(val,2),"baseline":round(avg,2),"z_score":round(z,2),"change_pct":round((val-avg)/avg*100,1),"severity":"critical" if z>4 else "high" if z>3 else "medium"})
    anomalies.sort(key=lambda x:abs(x["z_score"]),reverse=True)
    return anomalies

@app.get("/api/config")
def get_config():
    return {"provider":LLM_PROVIDER,"model":LLM_MODEL or PROVIDERS.get(LLM_PROVIDER,{}).get("model",""),"key_set":bool(LLM_API_KEY)}

@app.get("/api/metrics")
def get_metrics(days:int=Query(90,ge=7,le=365)):
    return {"metrics":list(reversed(query("SELECT * FROM daily_metrics ORDER BY date DESC LIMIT ?",(days,))))}

@app.get("/api/metrics/summary")
def metrics_summary():
    rows = query("SELECT * FROM daily_metrics ORDER BY date DESC LIMIT 14")
    if not rows: return {}
    l,p = rows[0], rows[7] if len(rows)>7 else rows[-1]
    def pct(a,b): return round((a-b)/b*100,1) if b else 0
    return {k:{"value":round(l.get(k) or 0,2),"change":pct(l.get(k) or 0,p.get(k) or 1)} for k in ["signups","active_users","revenue","conversions","arpu","retention_d7","churn_rate"]}

@app.get("/api/anomalies")
def get_anomalies(z:float=Query(2.0)):
    return {"anomalies":detect_anomalies(z)}

@app.get("/api/breakdown")
def get_breakdown(dimension:str="country",metric:str="signups",start:str=Query(None),end:str=Query(None)):
    if not start or not end:
        rows = query("SELECT date FROM daily_metrics ORDER BY date DESC LIMIT 7")
        end = rows[0]["date"]; start = rows[-1]["date"]
    etype = {"signups":"signup","revenue":"purchase","conversions":"purchase","churn":"churn","page_views":"page_view","active_users":"login"}.get(metric,"signup")
    col = "SUM(revenue)" if metric=="revenue" else "COUNT(*)"
    rows = query(f"SELECT {dimension} as dim, {col} as value FROM events WHERE date BETWEEN ? AND ? AND event_type=? GROUP BY {dimension} ORDER BY value DESC LIMIT 15",(start,end,etype))
    return {"breakdown":rows,"dimension":dimension,"metric":metric,"start":start,"end":end}

@app.get("/api/funnel")
def get_funnel():
    rows = query("SELECT date FROM daily_metrics ORDER BY date DESC LIMIT 30")
    if not rows: return {"funnel":[]}
    e = rows[0]["date"]; s = rows[-1]["date"]
    def cnt(et): return query("SELECT COUNT(*) as n FROM events WHERE date BETWEEN ? AND ? AND event_type=?",(s,e,et))[0]["n"]
    pv,lg,sg,pu = cnt("page_view"),cnt("login"),cnt("signup"),cnt("purchase")
    return {"funnel":[{"stage":"Page Views","count":pv,"rate":100.0},{"stage":"Logins","count":lg,"rate":round(lg/pv*100,1) if pv else 0},{"stage":"Signups","count":sg,"rate":round(sg/pv*100,1) if pv else 0},{"stage":"Purchases","count":pu,"rate":round(pu/sg*100,1) if sg else 0}]}

@app.get("/api/cohorts")
def get_cohorts():
    return {"cohorts":list(reversed(query("SELECT date,retention_d1,retention_d7,arpu FROM daily_metrics ORDER BY date DESC LIMIT 12")))}

@app.get("/api/heatmap")
def get_heatmap(metric:str="signups"):
    etype = {"signups":"signup","revenue":"purchase","page_views":"page_view","logins":"login","churn":"churn"}.get(metric,"signup")
    col = "SUM(revenue)" if metric=="revenue" else "COUNT(*)"
    rows = query(f"SELECT CAST(strftime('%w',date) AS INTEGER) as dow, hour, {col} as value FROM events WHERE event_type=? GROUP BY dow,hour ORDER BY dow,hour",(etype,))
    return {"heatmap":rows}

@app.get("/api/geo")
def get_geo(metric:str="signups",days:int=30):
    etype = {"signups":"signup","revenue":"purchase","conversions":"purchase","churn":"churn"}.get(metric,"signup")
    col = "SUM(revenue)" if metric=="revenue" else "COUNT(*)"
    rows = query(f"SELECT country, {col} as value FROM events WHERE event_type=? GROUP BY country ORDER BY value DESC",(etype,))
    return {"geo":rows}

@app.get("/api/realtime")
def get_realtime():
    last = query("SELECT date FROM daily_metrics ORDER BY date DESC LIMIT 1")
    if not last: return {}
    today = last[0]["date"]
    return {
        "events_last_hour": query("SELECT COUNT(*) as n FROM events WHERE date=? AND hour>=(SELECT MAX(hour)-1 FROM events WHERE date=?)",(today,today))[0]["n"],
        "revenue_today":    round(query("SELECT COALESCE(SUM(revenue),0) as r FROM events WHERE date=? AND event_type='purchase'",(today,))[0]["r"],2),
        "active_now":       query("SELECT COUNT(DISTINCT user_id) as n FROM events WHERE date=?",(today,))[0]["n"],
        "signups_today":    query("SELECT COUNT(*) as n FROM events WHERE date=? AND event_type='signup'",(today,))[0]["n"],
        "as_of":            today
    }

class InvestigateRequest(BaseModel):
    metric: str; date: str; value: float; baseline: float; change_pct: float

@app.post("/api/investigate")
async def investigate(req:InvestigateRequest):
    async def stream():
        async for steps in run_agent(req.metric,req.date,req.value,req.baseline,req.change_pct):
            for step in steps:
                if step.get("type") != "done":
                    yield json.dumps(step) + "\n"
    return StreamingResponse(stream(), media_type="application/x-ndjson")

@app.get("/api/stats")
def stats():
    total = query("SELECT COUNT(*) as n FROM events")[0]["n"]
    days  = query("SELECT COUNT(*) as n FROM daily_metrics")[0]["n"]
    return {"total_events":total,"days":days,"anomaly_count":len(detect_anomalies())}

@app.on_event("startup")
def startup():
    if not Path(DB).exists():
        import seed; seed.seed()
