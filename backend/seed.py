import sqlite3, random, math
from datetime import datetime, timedelta

DB = "analytics.db"

def seed():
    conn = sqlite3.connect(DB)
    c = conn.cursor()
    c.executescript("""
    DROP TABLE IF EXISTS events;
    CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT, date TEXT, hour INTEGER,
        event_type TEXT, user_id TEXT,
        country TEXT, platform TEXT, device TEXT,
        revenue REAL DEFAULT 0, referrer TEXT, feature TEXT
    );
    DROP TABLE IF EXISTS daily_metrics;
    CREATE TABLE daily_metrics (
        date TEXT PRIMARY KEY,
        signups INTEGER, active_users INTEGER,
        revenue REAL, conversions INTEGER, page_views INTEGER,
        retention_d1 REAL, retention_d7 REAL, arpu REAL, churn_rate REAL
    );
    """)

    countries = ["IN","US","GB","DE","BR","JP","AU","CA","FR","SG"]
    platforms = ["web","ios","android"]
    etypes    = ["signup","purchase","page_view","login","churn"]
    referrers = ["organic","paid_search","social","email","referral","direct"]
    features  = ["dashboard","reports","api","billing","settings","onboarding"]
    base = datetime(2024, 10, 1)
    rows = []

    for d in range(90):
        dt = base + timedelta(days=d)
        date_str = dt.strftime("%Y-%m-%d")
        volume = int(800 + 200*math.sin(d*0.15) + random.gauss(0,30))
        ios_in_mult = 0.08 if d==30 else 1.0
        us_rev_mult = 3.8  if d==60 else 1.0
        br_churn_n  = 6    if d==75 else 1

        for _ in range(volume):
            hour     = random.choices(range(24), weights=[1,1,1,1,1,2,3,4,5,6,6,6,5,5,6,6,6,5,5,4,3,3,2,1])[0]
            ts       = (dt+timedelta(hours=hour,minutes=random.randint(0,59))).isoformat()
            country  = random.choices(countries,[25,20,10,8,7,6,5,5,4,10])[0]
            platform = random.choices(platforms,[40,35,25])[0]
            device   = "mobile" if platform in("ios","android") else random.choice(["desktop","tablet"])
            etype    = random.choices(etypes,[15,10,50,20,5])[0]
            referrer = random.choices(referrers,[30,25,20,12,8,5])[0]
            feature  = random.choice(features)

            if d==30 and platform=="ios" and country=="IN" and etype=="signup":
                if random.random() > ios_in_mult: continue
            if d==75 and platform=="android" and country=="BR" and etype=="churn":
                for _ in range(br_churn_n):
                    rows.append((ts,date_str,hour,etype,f"u{random.randint(1,50000)}",country,platform,device,0,referrer,feature))
            rev = 0
            if etype=="purchase":
                rev = round(random.uniform(12,250) * (us_rev_mult if d==60 and country=="US" and device=="desktop" else 1.0), 2)
            rows.append((ts,date_str,hour,etype,f"u{random.randint(1,50000)}",country,platform,device,rev,referrer,feature))

    c.executemany("INSERT INTO events(ts,date,hour,event_type,user_id,country,platform,device,revenue,referrer,feature) VALUES(?,?,?,?,?,?,?,?,?,?,?)",rows)
    c.execute("""INSERT INTO daily_metrics SELECT date,
        SUM(CASE WHEN event_type='signup' THEN 1 ELSE 0 END),
        COUNT(DISTINCT user_id), SUM(revenue),
        SUM(CASE WHEN event_type='purchase' THEN 1 ELSE 0 END),
        SUM(CASE WHEN event_type='page_view' THEN 1 ELSE 0 END),
        NULL,NULL,NULL,NULL FROM events GROUP BY date""")

    for row in conn.execute("SELECT * FROM daily_metrics ORDER BY date").fetchall():
        d,au = row[0], row[2] or 1
        rv   = row[3] or 0
        ch   = conn.execute("SELECT COUNT(*) FROM events WHERE date=? AND event_type='churn'",(d,)).fetchone()[0]
        conn.execute("UPDATE daily_metrics SET retention_d1=?,retention_d7=?,arpu=?,churn_rate=? WHERE date=?",(
            round(min(0.92,max(0.55,0.72+random.gauss(0,0.04))),3),
            round(min(0.65,max(0.28,0.42+random.gauss(0,0.04))),3),
            round(rv/au,2), round(ch/au*100,2), d))

    conn.commit(); conn.close()
    print(f"Seeded {len(rows)} events across 90 days (3 anomalies planted)")

if __name__ == "__main__":
    seed()
