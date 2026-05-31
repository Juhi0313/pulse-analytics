import { useState, useEffect, useRef, useCallback, Component } from "react"

class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(e) { return { error: e } }
  render() {
    if (this.state.error) return (
      <div style={{background:"#0c0a0a",color:"#ff6b6b",padding:32,fontFamily:"monospace",whiteSpace:"pre-wrap",fontSize:12}}>
        <b>Render error — open DevTools Console for full stack trace</b>{"\n\n"}
        {String(this.state.error)}
      </div>
    )
    return this.props.children
  }
}

const API = "http://localhost:8001"

// ── Palette ───────────────────────────────────────────────────────────────────
const C = {
  bg:       "#080b0f",
  panel:    "#0c1017",
  border:   "#161d26",
  border2:  "#1e2a38",
  text:     "#c9d4e0",
  dim:      "#4a5a6a",
  dim2:     "#2a3540",
  accent:   "#1a9fff",
  green:    "#00c97a",
  red:      "#ff4d6a",
  amber:    "#f5a623",
  purple:   "#9b6dff",
  teal:     "#00b8a2",
  gridLine: "#111820",
}

const METRIC_META = {
  signups:      { label:"Signups",        color:C.accent,  fmt: v => v?.toLocaleString() },
  active_users: { label:"Active Users",   color:C.teal,    fmt: v => v?.toLocaleString() },
  revenue:      { label:"Revenue",        color:C.green,   fmt: v => v != null ? `$${Number(v).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:0})}` : "—" },
  conversions:  { label:"Conversions",    color:C.purple,  fmt: v => v?.toLocaleString() },
  page_views:   { label:"Page Views",     color:C.dim,     fmt: v => v?.toLocaleString() },
  arpu:         { label:"ARPU",           color:C.amber,   fmt: v => v != null ? `$${Number(v).toFixed(2)}` : "—" },
  retention_d7: { label:"D7 Retention",   color:"#6ec6ff", fmt: v => v != null ? `${(v*100).toFixed(1)}%` : "—" },
  churn_rate:   { label:"Churn Rate",     color:C.red,     fmt: v => v != null ? `${Number(v).toFixed(2)}%` : "—" },
}

const SEVERITY_COLOR = { critical: C.red, high: C.amber, medium:"#f5d020" }

function useInterval(fn, ms) {
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn }, [fn])
  useEffect(() => { const id = setInterval(() => ref.current(), ms); return () => clearInterval(id) }, [ms])
}

// ── Tiny sparkline ─────────────────────────────────────────────────────────
function Spark({ data, color, w=80, h=28 }) {
  if (!data?.length) return <svg width={w} height={h}/>
  const vals = data.map(d => d || 0)
  const mn = Math.min(...vals), mx = Math.max(...vals), rng = mx-mn||1
  const xs = i => (i/(vals.length-1))*(w-4)+2
  const ys = v => h-2-((v-mn)/rng)*(h-4)
  const pts = vals.map((v,i)=>`${xs(i)},${ys(v)}`).join(" ")
  return (
    <svg width={w} height={h} style={{display:"block"}}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" opacity={0.9}/>
    </svg>
  )
}

// ── Line chart ─────────────────────────────────────────────────────────────
function LineChart({ data, metric, anomalyDates=[], height=160 }) {
  const [tooltip, setTooltip] = useState(null)
  const meta  = METRIC_META[metric] || { color:C.accent, fmt:v=>v }
  const vals  = data?.length ? data.map(d => d[metric] ?? 0) : []
  const dates = data?.length ? data.map(d => d.date) : []
  const W=900, H=height, pl=52, pr=12, pt=8, pb=24
  const mn=vals.length ? Math.min(...vals) : 0
  const mx=vals.length ? Math.max(...vals) : 1
  const rng=mx-mn||1
  const xs = i => pl+(vals.length>1 ? i/(vals.length-1) : 0)*(W-pl-pr)
  const ys = v => pt+(1-(v-mn)/rng)*(H-pt-pb)

  const handleMouseMove = useCallback((e) => {
    if (!vals.length) return
    const rect = e.currentTarget.getBoundingClientRect()
    const svgX  = (e.clientX - rect.left) * (W / rect.width)
    const idx   = Math.round((svgX - pl) / ((W-pl-pr)/(vals.length-1)))
    const clamped = Math.max(0, Math.min(vals.length-1, idx))
    setTooltip({ idx:clamped, x:xs(clamped), y:ys(vals[clamped]) })
  }, [vals])

  if (!data?.length) return <div style={{height,display:"flex",alignItems:"center",justifyContent:"center",color:C.dim,fontSize:11}}>No data</div>
  const pts = vals.map((v,i)=>`${xs(i)},${ys(v)}`).join(" ")
  const aIdxs = anomalyDates.map(d=>dates.indexOf(d)).filter(i=>i>=0)
  const nTicks = 5
  const tickVals = Array.from({length:nTicks},(_,i)=>mn+rng*(i/(nTicks-1)))

  return (
    <div style={{position:"relative"}}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{display:"block"}}
        onMouseMove={handleMouseMove} onMouseLeave={()=>setTooltip(null)}>
        {tickVals.map((v,i)=>{
          const y = ys(v)
          return <g key={i}>
            <line x1={pl} x2={W-pr} y1={y} y2={y} stroke={C.gridLine} strokeWidth={1}/>
            <text x={pl-6} y={y+4} textAnchor="end" fontSize={9} fill={C.dim}
              fontFamily="'IBM Plex Mono',monospace">
              {meta.fmt(Math.round(v))}
            </text>
          </g>
        })}
        {aIdxs.map(i=><line key={i} x1={xs(i)} x2={xs(i)} y1={pt} y2={H-pb} stroke={C.red} strokeWidth={1} strokeDasharray="3 3" opacity={0.6}/>)}
        <defs>
          <linearGradient id={`fill_${metric}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={meta.color} stopOpacity={0.15}/>
            <stop offset="100%" stopColor={meta.color} stopOpacity={0.01}/>
          </linearGradient>
        </defs>
        <polygon points={`${xs(0)},${H-pb} ${pts} ${xs(vals.length-1)},${H-pb}`}
          fill={`url(#fill_${metric})`}/>
        <polyline points={pts} fill="none" stroke={meta.color} strokeWidth={1.5}
          strokeLinecap="round" strokeLinejoin="round"/>
        {aIdxs.map(i=><circle key={i} cx={xs(i)} cy={ys(vals[i])} r={3.5}
          fill={C.red} stroke={C.bg} strokeWidth={1.5}/>)}
        {tooltip && <>
          <line x1={tooltip.x} x2={tooltip.x} y1={pt} y2={H-pb} stroke={C.border2} strokeWidth={1}/>
          <circle cx={tooltip.x} cy={tooltip.y} r={3.5} fill={meta.color} stroke={C.bg} strokeWidth={1.5}/>
        </>}
        {/* X axis date labels */}
        {[0, Math.floor(vals.length/4), Math.floor(vals.length/2), Math.floor(3*vals.length/4), vals.length-1].map(i=>(
          <text key={i} x={xs(i)} y={H-6} textAnchor="middle" fontSize={9} fill={C.dim}
            fontFamily="'IBM Plex Mono',monospace">{dates[i]?.slice(5)}</text>
        ))}
      </svg>
      {tooltip && (
        <div style={{position:"absolute",left:tooltip.x/W*100+"%",top:0,transform:"translateX(-50%)",
          background:C.panel,border:`1px solid ${C.border2}`,borderRadius:4,padding:"4px 8px",
          fontSize:10,color:C.text,fontFamily:"'IBM Plex Mono',monospace",pointerEvents:"none",whiteSpace:"nowrap",zIndex:10}}>
          <div style={{color:C.dim}}>{dates[tooltip.idx]}</div>
          <div style={{color:meta.color,fontWeight:600}}>{meta.fmt(vals[tooltip.idx])}</div>
        </div>
      )}
    </div>
  )
}

// ── Bar chart ──────────────────────────────────────────────────────────────
function BarChart({ data, labelKey="dim", valueKey="value", color=C.accent, height=160 }) {
  if (!data?.length) return <div style={{height,display:"flex",alignItems:"center",justifyContent:"center",color:C.dim,fontSize:11}}>No data</div>
  const maxV = Math.max(...data.map(d=>d[valueKey]||0))
  return (
    <div style={{height,overflowY:"auto",display:"flex",flexDirection:"column",gap:3}}>
      {data.slice(0,12).map((row,i)=>{
        const pct = maxV ? (row[valueKey]||0)/maxV*100 : 0
        return (
          <div key={i} style={{display:"flex",alignItems:"center",gap:8,minHeight:20}}>
            <div style={{width:28,textAlign:"right",fontSize:10,color:C.dim,fontFamily:"'IBM Plex Mono',monospace",flexShrink:0}}>{row[labelKey]}</div>
            <div style={{flex:1,height:14,background:C.dim2,borderRadius:1,overflow:"hidden"}}>
              <div style={{width:`${pct}%`,height:"100%",background:color,opacity:0.85,transition:"width 0.4s",borderRadius:1}}/>
            </div>
            <div style={{width:52,textAlign:"right",fontSize:10,color:C.text,fontFamily:"'IBM Plex Mono',monospace",flexShrink:0}}>
              {Number(row[valueKey]||0).toLocaleString()}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Funnel chart ───────────────────────────────────────────────────────────
function FunnelChart({ data }) {
  if (!data?.length) return null
  const maxCount = data[0]?.count || 1
  return (
    <div style={{display:"flex",flexDirection:"column",gap:6}}>
      {data.map((stage,i)=>{
        const pct = maxCount ? stage.count/maxCount*100 : 0
        const colors = [C.accent, C.teal, C.purple, C.green]
        return (
          <div key={i} style={{position:"relative"}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:3,fontSize:10,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>
              <span style={{color:C.text}}>{stage.stage}</span>
              <span>{stage.count?.toLocaleString()} <span style={{color:colors[i]}}>{stage.rate}%</span></span>
            </div>
            <div style={{height:10,background:C.dim2,borderRadius:1}}>
              <div style={{width:`${pct}%`,height:"100%",background:colors[i],opacity:0.8,borderRadius:1,transition:"width 0.5s"}}/>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Heatmap ────────────────────────────────────────────────────────────────
function Heatmap({ data }) {
  if (!data?.length) return <div style={{color:C.dim,fontSize:11}}>No data</div>
  const days = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]
  const maxV = Math.max(...data.map(d=>d.value||0))
  const grid = {}
  data.forEach(d=>{ grid[`${d.dow}_${d.hour}`] = d.value || 0 })
  return (
    <div style={{overflowX:"auto"}}>
      <div style={{display:"grid",gridTemplateColumns:`24px repeat(24,1fr)`,gap:1,minWidth:520}}>
        <div/>
        {Array.from({length:24},(_,h)=>(
          <div key={h} style={{fontSize:8,color:C.dim,textAlign:"center",fontFamily:"'IBM Plex Mono',monospace",paddingBottom:2}}>{h}</div>
        ))}
        {days.map((day,dow)=>[
          <div key={day} style={{fontSize:9,color:C.dim,display:"flex",alignItems:"center",fontFamily:"'IBM Plex Mono',monospace"}}>{day}</div>,
          ...Array.from({length:24},(_,h)=>{
            const v = grid[`${dow}_${h}`]||0
            const intensity = maxV ? v/maxV : 0
            return (
              <div key={h} title={`${day} ${h}:00 — ${v.toLocaleString()}`}
                style={{height:12,borderRadius:1,background:intensity>0 ? `rgba(26,159,255,${0.1+intensity*0.9})` : C.dim2,cursor:"default"}}/>
            )
          })
        ])}
      </div>
    </div>
  )
}

// ── Cohort table ───────────────────────────────────────────────────────────
function CohortTable({ data }) {
  if (!data?.length) return null
  return (
    <table style={{width:"100%",borderCollapse:"collapse",fontSize:10,fontFamily:"'IBM Plex Mono',monospace"}}>
      <thead>
        <tr>{["Date","D1 Ret","D7 Ret","ARPU"].map((h,i)=>(
          <th key={h} style={{textAlign:i===0?"left":"right",padding:"4px 8px",color:C.dim,fontWeight:600,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{h}</th>
        ))}</tr>
      </thead>
      <tbody>
        {data.map((row,i)=>{
          const r1c = row.retention_d1 > 0.75 ? C.green : row.retention_d1 > 0.6 ? C.amber : C.red
          const r7c = row.retention_d7 > 0.45 ? C.green : row.retention_d7 > 0.35 ? C.amber : C.red
          return (
            <tr key={i} style={{borderBottom:`1px solid ${C.gridLine}`}}>
              <td style={{padding:"4px 8px",color:C.dim}}>{row.date?.slice(5)}</td>
              <td style={{padding:"4px 8px",textAlign:"right",color:r1c}}>{row.retention_d1 != null ? `${(row.retention_d1*100).toFixed(1)}%` : "—"}</td>
              <td style={{padding:"4px 8px",textAlign:"right",color:r7c}}>{row.retention_d7 != null ? `${(row.retention_d7*100).toFixed(1)}%` : "—"}</td>
              <td style={{padding:"4px 8px",textAlign:"right",color:C.text}}>{row.arpu != null ? `$${Number(row.arpu).toFixed(2)}` : "—"}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ── Investigation step ─────────────────────────────────────────────────────
function InvestigationStep({ step, idx }) {
  const [open, setOpen] = useState(true)
  if (step.type === "conclusion") return (
    <div style={{background:"#0a160f",border:`1px solid #1a3d28`,borderRadius:4,padding:"12px 16px",marginBottom:8}}>
      <div style={{fontSize:10,color:C.green,fontWeight:700,marginBottom:6,letterSpacing:"0.08em",fontFamily:"'IBM Plex Mono',monospace"}}>ROOT CAUSE HYPOTHESIS</div>
      <div style={{fontSize:12,color:"#a0d4b8",lineHeight:1.8,whiteSpace:"pre-wrap",fontFamily:"'IBM Plex Mono',monospace"}}>{step.text}</div>
    </div>
  )
  if (step.type === "error") return (
    <div style={{background:"#160a0a",border:`1px solid #3d1a1a`,borderRadius:4,padding:"10px 14px",marginBottom:8,fontSize:12,color:C.red,fontFamily:"'IBM Plex Mono',monospace"}}>{step.text}</div>
  )
  if (step.type === "query") {
    const rows = Array.isArray(step.result) ? step.result : []
    return (
      <div style={{border:`1px solid ${C.border}`,borderRadius:4,marginBottom:6,overflow:"hidden"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"7px 12px",background:C.panel,cursor:"pointer"}} onClick={()=>setOpen(o=>!o)}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <span style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace",background:C.dim2,borderRadius:2,padding:"1px 5px"}}>Q{idx}</span>
            <span style={{fontSize:11,color:C.text,fontFamily:"'IBM Plex Mono',monospace"}}>{step.label}</span>
          </div>
          <span style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>{rows.length} rows {open?"▲":"▼"}</span>
        </div>
        {open && <>
          {step.sql && <div style={{fontSize:10,color:C.dim,background:"#050810",padding:"8px 12px",borderTop:`1px solid ${C.border}`,fontFamily:"'IBM Plex Mono',monospace",whiteSpace:"pre-wrap",lineHeight:1.6}}>{step.sql}</div>}
          {rows.length>0 && (
            <div style={{overflowX:"auto",borderTop:`1px solid ${C.border}`}}>
              <table style={{borderCollapse:"collapse",fontSize:10,fontFamily:"'IBM Plex Mono',monospace",width:"100%"}}>
                <thead><tr>{Object.keys(rows[0]).map(k=><th key={k} style={{textAlign:"left",padding:"4px 10px",color:C.dim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",fontWeight:600}}>{k}</th>)}</tr></thead>
                <tbody>{rows.slice(0,10).map((row,i)=>(
                  <tr key={i} style={{borderBottom:`1px solid ${C.gridLine}`}}>
                    {Object.values(row).map((v,j)=><td key={j} style={{padding:"3px 10px",color:C.text}}>{String(v)}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>}
      </div>
    )
  }
  return null
}

// ── Section header ─────────────────────────────────────────────────────────
function SectionHeader({ title, action }) {
  return (
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
      <div style={{fontSize:9,fontWeight:700,color:C.dim,letterSpacing:"0.1em",textTransform:"uppercase",fontFamily:"'IBM Plex Mono',monospace"}}>{title}</div>
      {action}
    </div>
  )
}

function Panel({ children, style, className, onClick }) {
  return <div className={className} onClick={onClick} style={{background:C.panel,border:`1px solid ${C.border}`,borderRadius:4,padding:"14px 16px",...style}}>{children}</div>
}

// ── Main App ───────────────────────────────────────────────────────────────
export default function App() {
  const [metrics,      setMetrics]     = useState([])
  const [summary,      setSummary]     = useState({})
  const [anomalies,    setAnomalies]   = useState([])
  const [breakdown,    setBreakdown]   = useState({breakdown:[]})
  const [funnel,       setFunnel]      = useState([])
  const [cohorts,      setCohorts]     = useState([])
  const [heatmap,      setHeatmap]     = useState([])
  const [platformBreakdown, setPlatformBreakdown] = useState([])
  const [geo,          setGeo]         = useState([])
  const [realtime,     setRealtime]    = useState({})
  const [config,       setConfig]      = useState({})
  const [stats,        setStats]       = useState({})

  const [activeMetric, setActiveMetric]       = useState("signups")
  const [brkDim,       setBrkDim]             = useState("country")
  const [brkMetric,    setBrkMetric]          = useState("signups")
  const [heatMetric,   setHeatMetric]         = useState("signups")
  const [view,         setView]               = useState("overview") // overview | anomalies | investigation | cohorts | heatmap
  const [investigating,setInvestigating]      = useState(null)
  const [steps,        setSteps]              = useState([])
  const [loadingInv,   setLoadingInv]         = useState(false)
  const [zThresh,      setZThresh]            = useState(2.0)
  const [loading,      setLoading]            = useState(true)
  const stepsEndRef = useRef()

  useEffect(() => { fetchAll() }, [])
  useEffect(() => { if(steps.length) stepsEndRef.current?.scrollIntoView({behavior:"smooth"}) }, [steps])

  async function fetchAll() {
    setLoading(true)
    try {
      const [m,s,a,f,co,cfg,st] = await Promise.all([
        fetch(`${API}/api/metrics?days=90`).then(r=>r.json()),
        fetch(`${API}/api/metrics/summary`).then(r=>r.json()),
        fetch(`${API}/api/anomalies`).then(r=>r.json()),
        fetch(`${API}/api/funnel`).then(r=>r.json()),
        fetch(`${API}/api/cohorts`).then(r=>r.json()),
        fetch(`${API}/api/config`).then(r=>r.json()),
        fetch(`${API}/api/stats`).then(r=>r.json()),
      ])
      setMetrics(m.metrics||[])
      setSummary(s||{})
      setAnomalies(a.anomalies||[])
      setFunnel(f.funnel||[])
      setCohorts(co.cohorts||[])
      setConfig(cfg)
      setStats(st)
    } catch(e){ console.error(e) }
    setLoading(false)
  }

  useEffect(() => {
    fetch(`${API}/api/breakdown?dimension=${brkDim}&metric=${brkMetric}`).then(r=>r.json()).then(d=>setBreakdown(d)).catch(()=>{})
  }, [brkDim, brkMetric])

  useEffect(() => {
    fetch(`${API}/api/heatmap?metric=${heatMetric}`).then(r=>r.json()).then(d=>setHeatmap(d.heatmap||[])).catch(()=>{})
    fetch(`${API}/api/breakdown?dimension=platform&metric=${heatMetric}`).then(r=>r.json()).then(d=>setPlatformBreakdown(d.breakdown||[])).catch(()=>{})
  }, [heatMetric])

  useEffect(() => {
    fetch(`${API}/api/geo?metric=${activeMetric}`).then(r=>r.json()).then(d=>setGeo(d.geo||[])).catch(()=>{})
  }, [activeMetric])

  useInterval(() => {
    fetch(`${API}/api/realtime`).then(r=>r.json()).then(setRealtime).catch(()=>{})
  }, 15000)
  useEffect(() => {
    fetch(`${API}/api/realtime`).then(r=>r.json()).then(setRealtime).catch(()=>{})
  }, [])

  async function investigate(anomaly) {
    setInvestigating(anomaly); setSteps([]); setLoadingInv(true); setView("investigation")
    try {
      const r = await fetch(`${API}/api/investigate`,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({metric:anomaly.metric,date:anomaly.date,value:anomaly.value,baseline:anomaly.baseline,change_pct:anomaly.change_pct})})
      const reader = r.body.getReader()
      const decoder = new TextDecoder()
      let buf = ""
      while (true) {
        const {done, value} = await reader.read()
        if (done) break
        buf += decoder.decode(value, {stream: true})
        const lines = buf.split("\n")
        buf = lines.pop()
        for (const line of lines) {
          if (!line.trim()) continue
          try { const step = JSON.parse(line); setSteps(prev => [...prev, step]) } catch {}
        }
      }
    } catch(e){ setSteps([{type:"error",text:"Investigation failed — check backend"}]) }
    setLoadingInv(false)
  }

  const anomalyDates = anomalies.filter(a=>a.metric===activeMetric).map(a=>a.date)
  const meta = METRIC_META[activeMetric] || {label:activeMetric,color:C.accent,fmt:v=>v}

  const summaryKeys = ["signups","active_users","revenue","conversions","arpu","retention_d7","churn_rate"]

  return (
    <ErrorBoundary>
    <div style={{fontFamily:"'IBM Plex Sans','DM Sans',sans-serif",minHeight:"100vh",background:C.bg,color:C.text,fontSize:12}}>
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:${C.border2};border-radius:2px}
        button{cursor:pointer;font-family:inherit}
        a{color:inherit;text-decoration:none}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes fadein{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
        .kpi-card{transition:border-color 0.15s,background 0.15s,transform 0.1s!important}
        .kpi-card:hover{background:#111820!important;transform:translateY(-1px)}
        .kpi-card:active{transform:translateY(0px)}
      `}</style>

      {/* Top bar */}
      <div style={{height:40,borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0 20px",background:C.panel,position:"sticky",top:0,zIndex:100}}>
        <div style={{display:"flex",alignItems:"center",gap:20}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <div style={{width:6,height:6,borderRadius:"50%",background:C.green,animation:"blink 2s infinite"}}/>
            <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:12,fontWeight:600,color:C.text,letterSpacing:"0.02em"}}>PULSE</span>
            <span style={{fontSize:9,color:C.dim,letterSpacing:"0.1em"}}>ANALYTICS</span>
          </div>
          <div style={{width:1,height:16,background:C.border}}/>
          <nav style={{display:"flex",gap:1}}>
            {[["overview","Overview"],["anomalies","Anomalies"],["investigation","Investigation"],["cohorts","Retention"],["heatmap","Heatmap"]].map(([id,label])=>(
              <button key={id} onClick={()=>setView(id)}
                style={{padding:"0 12px",height:28,borderRadius:2,border:"none",background:view===id?C.border2:"transparent",
                  color:view===id?C.text:C.dim,fontSize:10,fontWeight:view===id?600:400,
                  letterSpacing:"0.05em",fontFamily:"'IBM Plex Mono',monospace",transition:"all 0.1s"}}>
                {label.toUpperCase()}
              </button>
            ))}
          </nav>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:20}}>
          {/* Realtime ticker */}
          {realtime.as_of && (
            <div style={{display:"flex",gap:16,fontFamily:"'IBM Plex Mono',monospace",fontSize:10}}>
              <span style={{color:C.dim}}>TODAY</span>
              <span style={{color:C.green}}>{realtime.revenue_today != null ? `$${Number(realtime.revenue_today).toLocaleString()}` : "—"}</span>
              <span style={{color:C.dim}}>ACTIVE</span>
              <span style={{color:C.accent}}>{realtime.active_now?.toLocaleString()}</span>
              <span style={{color:C.dim}}>SIGNUPS</span>
              <span style={{color:C.teal}}>{realtime.signups_today?.toLocaleString()}</span>
            </div>
          )}
        </div>
      </div>

      <div style={{padding:"16px 20px",minHeight:"calc(100vh - 40px)"}}>

        {/* ── OVERVIEW ──────────────────────────────────────────────────── */}
        {view === "overview" && (
          <div style={{animation:"fadein 0.2s"}}>

            {/* KPI row */}
            <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:8,marginBottom:16}}>
              {summaryKeys.map(k => {
                const m  = METRIC_META[k]
                const s  = summary[k]
                const up = s?.change >= 0
                const isChurn = k === "churn_rate"
                const good = isChurn ? !up : up
                return (
                  <Panel key={k} className="kpi-card" onClick={()=>setActiveMetric(k)}
                    style={{padding:"10px 12px",cursor:"pointer",border:`1px solid ${activeMetric===k?m?.color+"80":C.border}`,boxShadow:activeMetric===k?`0 0 0 1px ${m?.color}30`:"none"}}>
                    <div style={{fontSize:9,color:C.dim,letterSpacing:"0.08em",marginBottom:6,fontFamily:"'IBM Plex Mono',monospace"}}>{m?.label?.toUpperCase()}</div>
                    <div style={{fontSize:16,fontWeight:600,color:m?.color,fontFamily:"'IBM Plex Mono',monospace",lineHeight:1}}>
                      {s?.value != null ? m?.fmt(s.value) : "—"}
                    </div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:6}}>
                      <span style={{fontSize:9,color:good?C.green:C.red,fontFamily:"'IBM Plex Mono',monospace"}}>
                        {s?.change != null ? `${s.change>0?"+":""}${s.change}%` : ""}
                      </span>
                      <Spark data={metrics.slice(-14).map(d=>d[k])} color={m?.color} w={50} h={20}/>
                    </div>
                  </Panel>
                )
              })}
            </div>

            {/* Main chart + breakdown */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 280px",gap:12,marginBottom:12}}>
              <Panel>
                <SectionHeader title={`${meta.label} — 90 day`}
                  action={<span style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>{anomalyDates.length} anomalies marked</span>}/>
                <LineChart data={metrics} metric={activeMetric} anomalyDates={anomalyDates} height={180}/>
              </Panel>

              <Panel>
                <SectionHeader title="Conversion Funnel"/>
                <FunnelChart data={funnel}/>
                <div style={{marginTop:14,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                  <SectionHeader title="Geo Distribution"/>
                  <BarChart data={geo.slice(0,8)} labelKey="country" color={meta.color} height={120}/>
                </div>
              </Panel>
            </div>

            {/* Breakdown + stats row */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 320px",gap:12}}>
              <Panel>
                <SectionHeader title="Breakdown"
                  action={
                    <div style={{display:"flex",gap:4}}>
                      {["country","platform","device","referrer","feature"].map(d=>(
                        <button key={d} onClick={()=>setBrkDim(d)}
                          style={{fontSize:9,padding:"2px 6px",borderRadius:2,border:`1px solid ${brkDim===d?C.accent:C.border}`,
                            background:brkDim===d?C.accent+"20":"transparent",color:brkDim===d?C.accent:C.dim,
                            fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.04em"}}>
                          {d.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  }/>
                <div style={{display:"flex",gap:4,marginBottom:10}}>
                  {["signups","revenue","conversions","active_users"].map(m=>(
                    <button key={m} onClick={()=>setBrkMetric(m)}
                      style={{fontSize:9,padding:"2px 6px",borderRadius:2,border:`1px solid ${brkMetric===m?METRIC_META[m]?.color:C.border}`,
                        background:brkMetric===m?METRIC_META[m]?.color+"20":"transparent",color:brkMetric===m?METRIC_META[m]?.color:C.dim,
                        fontFamily:"'IBM Plex Mono',monospace"}}>
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>
                <BarChart data={breakdown.breakdown} color={METRIC_META[brkMetric]?.color||C.accent} height={160}/>
              </Panel>

              <Panel>
                <SectionHeader title="Anomaly Feed"
                  action={<span style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>{anomalies.length} detected</span>}/>
                <div style={{display:"flex",flexDirection:"column",gap:5,maxHeight:210,overflowY:"auto"}}>
                  {anomalies.slice(0,8).map((a,i)=>{
                    const sc = SEVERITY_COLOR[a.severity]||C.amber
                    const mc = METRIC_META[a.metric]?.color||C.accent
                    return (
                      <div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 8px",background:C.bg,borderRadius:3,border:`1px solid ${C.border}`,cursor:"pointer"}}
                        onClick={()=>investigate(a)}>
                        <div style={{width:3,height:30,background:sc,borderRadius:1,flexShrink:0}}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{display:"flex",gap:6,alignItems:"center"}}>
                            <span style={{fontSize:9,color:mc,fontFamily:"'IBM Plex Mono',monospace",fontWeight:600}}>{METRIC_META[a.metric]?.label}</span>
                            <span style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>{a.date}</span>
                          </div>
                          <div style={{fontSize:10,color:a.change_pct<0?C.red:C.green,fontFamily:"'IBM Plex Mono',monospace",marginTop:1}}>
                            {a.change_pct>0?"+":""}{a.change_pct}% <span style={{color:C.dim}}>z={a.z_score}</span>
                          </div>
                        </div>
                        <div style={{fontSize:9,color:sc,fontFamily:"'IBM Plex Mono',monospace",textTransform:"uppercase",letterSpacing:"0.06em"}}>{a.severity}</div>
                      </div>
                    )
                  })}
                </div>
              </Panel>

              <Panel>
                <SectionHeader title="System"/>
                <div style={{display:"flex",flexDirection:"column",gap:6,fontFamily:"'IBM Plex Mono',monospace"}}>
                  {[
                    ["Events indexed",     stats.total_events?.toLocaleString()],
                    ["Days of data",       stats.days],
                    ["Anomalies detected", stats.anomaly_count],
                    ["Key status",         config.key_set ? "CONFIGURED" : "NOT SET"],
                  ].map(([k,v])=>(
                    <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",borderBottom:`1px solid ${C.gridLine}`}}>
                      <span style={{fontSize:9,color:C.dim}}>{k}</span>
                      <span style={{fontSize:9,color:k==="Key status"?(config.key_set?C.green:C.red):C.text}}>{v||"—"}</span>
                    </div>
                  ))}
                </div>

              </Panel>
            </div>
          </div>
        )}

        {/* ── ANOMALIES ──────────────────────────────────────────────────── */}
        {view === "anomalies" && (
          <div style={{animation:"fadein 0.2s"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
              <div style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:11,color:C.dim}}>
                {anomalies.length} anomalies detected — z-score threshold:
                <input type="range" min={1.5} max={4} step={0.1} value={zThresh}
                  onChange={e=>{setZThresh(+e.target.value); fetch(`${API}/api/anomalies?z=${e.target.value}`).then(r=>r.json()).then(d=>setAnomalies(d.anomalies||[]))}}
                  style={{marginLeft:8,verticalAlign:"middle",accentColor:C.accent}}/>
                <span style={{color:C.accent,marginLeft:6}}>{zThresh.toFixed(1)}</span>
              </div>
            </div>

            <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:8,marginBottom:16}}>
              {["critical","high","medium"].map(sev=>{
                const count = anomalies.filter(a=>a.severity===sev).length
                return (
                  <Panel key={sev} style={{padding:"10px 14px"}}>
                    <div style={{fontSize:9,color:SEVERITY_COLOR[sev],fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.1em",marginBottom:4}}>{sev.toUpperCase()}</div>
                    <div style={{fontSize:22,fontWeight:700,color:SEVERITY_COLOR[sev],fontFamily:"'IBM Plex Mono',monospace"}}>{count}</div>
                  </Panel>
                )
              })}
              <Panel style={{padding:"10px 14px"}}>
                <div style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.1em",marginBottom:4}}>TOTAL</div>
                <div style={{fontSize:22,fontWeight:700,color:C.text,fontFamily:"'IBM Plex Mono',monospace"}}>{anomalies.length}</div>
              </Panel>
              <Panel style={{padding:"10px 14px"}}>
                <div style={{fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.1em",marginBottom:4}}>MAX Z-SCORE</div>
                <div style={{fontSize:22,fontWeight:700,color:C.amber,fontFamily:"'IBM Plex Mono',monospace"}}>{anomalies[0]?.z_score||"—"}</div>
              </Panel>
            </div>

            <Panel>
              <table style={{width:"100%",borderCollapse:"collapse",fontFamily:"'IBM Plex Mono',monospace",fontSize:10}}>
                <thead>
                  <tr style={{borderBottom:`1px solid ${C.border2}`}}>
                    {["Severity","Metric","Date","Value","Baseline","Change","Z-Score",""].map(h=>(
                      <th key={h} style={{textAlign:"left",padding:"6px 12px",color:C.dim,fontWeight:600,letterSpacing:"0.06em",fontSize:9}}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {anomalies.map((a,i)=>{
                    const mc = METRIC_META[a.metric]?.color||C.accent
                    const sc = SEVERITY_COLOR[a.severity]||C.amber
                    return (
                      <tr key={i} style={{borderBottom:`1px solid ${C.gridLine}`,transition:"background 0.1s"}}
                        onMouseEnter={e=>e.currentTarget.style.background=C.panel}
                        onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <td style={{padding:"7px 12px"}}><span style={{color:sc,background:sc+"15",border:`1px solid ${sc}30`,borderRadius:2,padding:"1px 6px",fontSize:9,letterSpacing:"0.06em"}}>{a.severity.toUpperCase()}</span></td>
                        <td style={{padding:"7px 12px",color:mc}}>{METRIC_META[a.metric]?.label||a.metric}</td>
                        <td style={{padding:"7px 12px",color:C.dim}}>{a.date}</td>
                        <td style={{padding:"7px 12px",color:C.text,textAlign:"right"}}>{METRIC_META[a.metric]?.fmt(a.value)||a.value}</td>
                        <td style={{padding:"7px 12px",color:C.dim,textAlign:"right"}}>{METRIC_META[a.metric]?.fmt(a.baseline)||a.baseline}</td>
                        <td style={{padding:"7px 12px",color:a.change_pct<0?C.red:C.green,textAlign:"right"}}>{a.change_pct>0?"+":""}{a.change_pct}%</td>
                        <td style={{padding:"7px 12px",color:C.amber,textAlign:"right"}}>{a.z_score}</td>
                        <td style={{padding:"7px 12px"}}>
                          <button onClick={()=>investigate(a)}
                            style={{fontSize:9,padding:"3px 10px",borderRadius:2,border:`1px solid ${C.accent}40`,background:`${C.accent}10`,color:C.accent,fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.06em"}}>
                            INVESTIGATE
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </Panel>
          </div>
        )}

        {/* ── INVESTIGATION ─────────────────────────────────────────────── */}
        {view === "investigation" && (
          <div style={{animation:"fadein 0.2s",display:"grid",gridTemplateColumns:"320px 1fr",gap:12,alignItems:"start"}}>
            <div>
              {investigating ? (
                <Panel>
                  <SectionHeader title="Active Investigation"/>
                  <div style={{fontFamily:"'IBM Plex Mono',monospace"}}>
                    <div style={{fontSize:9,color:C.dim,marginBottom:4}}>METRIC</div>
                    <div style={{fontSize:13,fontWeight:600,color:METRIC_META[investigating.metric]?.color||C.accent,marginBottom:10}}>
                      {METRIC_META[investigating.metric]?.label||investigating.metric}
                    </div>
                    <div style={{display:"flex",flexDirection:"column",gap:6}}>
                      {[["Date",investigating.date],["Value",METRIC_META[investigating.metric]?.fmt(investigating.value)||investigating.value],["Baseline",METRIC_META[investigating.metric]?.fmt(investigating.baseline)||investigating.baseline],["Change",`${investigating.change_pct>0?"+":""}${investigating.change_pct}%`],["Z-Score",investigating.z_score],["Severity",(investigating.severity||"").toUpperCase()]].map(([k,v])=>(
                        <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",borderBottom:`1px solid ${C.gridLine}`}}>
                          <span style={{fontSize:9,color:C.dim}}>{k}</span>
                          <span style={{fontSize:9,color:C.text}}>{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <LineChart data={metrics.filter(m=>{const d=new Date(m.date),a=new Date(investigating.date); return Math.abs(d-a)<14*86400000})} metric={investigating.metric} anomalyDates={[investigating.date]} height={80}/>
                </Panel>
              ) : (
                <Panel>
                  <div style={{color:C.dim,fontSize:10,fontFamily:"'IBM Plex Mono',monospace",lineHeight:1.8}}>
                    Select an anomaly from the Anomalies view to begin investigation.<br/><br/>
                    The AI agent will run up to 6 SQL queries, slicing by country, platform, and device to identify the root cause.
                  </div>
                </Panel>
              )}
              {!investigating && (
                <Panel style={{marginTop:12}}>
                  <SectionHeader title="Recent Anomalies"/>
                  <div style={{display:"flex",flexDirection:"column",gap:4}}>
                    {anomalies.slice(0,5).map((a,i)=>(
                      <button key={i} onClick={()=>investigate(a)}
                        style={{textAlign:"left",padding:"6px 8px",borderRadius:2,border:`1px solid ${C.border}`,background:"transparent",color:C.text,display:"flex",justifyContent:"space-between",alignItems:"center",fontFamily:"'IBM Plex Mono',monospace",fontSize:9}}>
                        <span style={{color:METRIC_META[a.metric]?.color||C.accent}}>{METRIC_META[a.metric]?.label}</span>
                        <span style={{color:C.dim}}>{a.date}</span>
                        <span style={{color:a.change_pct<0?C.red:C.green}}>{a.change_pct>0?"+":""}{a.change_pct}%</span>
                      </button>
                    ))}
                  </div>
                </Panel>
              )}
            </div>

            <div>
              {loadingInv && (
                <Panel style={{marginBottom:8}}>
                  <div style={{display:"flex",alignItems:"center",gap:10,color:C.accent,fontFamily:"'IBM Plex Mono',monospace",fontSize:10}}>
                    <div style={{width:8,height:8,borderRadius:"50%",background:C.accent,animation:"blink 0.8s infinite"}}/>
                    Agent running SQL queries...
                  </div>
                </Panel>
              )}
              {steps.length === 0 && !loadingInv && !investigating && (
                <Panel>
                  <div style={{color:C.dim,fontSize:10,fontFamily:"'IBM Plex Mono',monospace"}}>Investigation results will appear here.</div>
                </Panel>
              )}
              {steps.map((step,i)=><InvestigationStep key={i} step={step} idx={i+1}/>)}
              <div ref={stepsEndRef}/>
            </div>
          </div>
        )}

        {/* ── COHORTS / RETENTION ───────────────────────────────────────── */}
        {view === "cohorts" && (
          <div style={{animation:"fadein 0.2s"}}>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <Panel>
                <SectionHeader title="Retention Cohorts"/>
                <CohortTable data={cohorts}/>
              </Panel>
              <Panel>
                <SectionHeader title="D7 Retention Trend"/>
                <LineChart data={metrics} metric="retention_d7" height={160}/>
              </Panel>
              <Panel>
                <SectionHeader title="ARPU Trend"/>
                <LineChart data={metrics} metric="arpu" height={160}/>
              </Panel>
              <Panel>
                <SectionHeader title="Churn Rate"/>
                <LineChart data={metrics} metric="churn_rate" anomalyDates={anomalies.filter(a=>a.metric==="churn_rate").map(a=>a.date)} height={160}/>
              </Panel>
            </div>
          </div>
        )}

        {/* ── HEATMAP ───────────────────────────────────────────────────── */}
        {view === "heatmap" && (
          <div style={{animation:"fadein 0.2s"}}>
            <Panel>
              <SectionHeader title="Activity Heatmap — Day × Hour"
                action={
                  <div style={{display:"flex",gap:4}}>
                    {["signups","revenue","page_views","logins","churn"].map(m=>(
                      <button key={m} onClick={()=>setHeatMetric(m)}
                        style={{fontSize:9,padding:"2px 8px",borderRadius:2,border:`1px solid ${heatMetric===m?C.accent:C.border}`,
                          background:heatMetric===m?C.accent+"20":"transparent",color:heatMetric===m?C.accent:C.dim,
                          fontFamily:"'IBM Plex Mono',monospace",letterSpacing:"0.04em"}}>
                        {m.toUpperCase()}
                      </button>
                    ))}
                  </div>
                }/>
              <Heatmap data={heatmap}/>
              <div style={{marginTop:10,display:"flex",alignItems:"center",gap:8,fontSize:9,color:C.dim,fontFamily:"'IBM Plex Mono',monospace"}}>
                <span>Low</span>
                <div style={{display:"flex",gap:1}}>
                  {[0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1].map(v=>(
                    <div key={v} style={{width:16,height:10,borderRadius:1,background:`rgba(26,159,255,${v})`}}/>
                  ))}
                </div>
                <span>High</span>
              </div>
            </Panel>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginTop:12}}>
              <Panel>
                <SectionHeader title="Breakdown by Platform"/>
                <BarChart data={platformBreakdown} color={C.accent} height={160}/>
              </Panel>
              <Panel>
                <SectionHeader title="Breakdown by Country"/>
                <BarChart data={geo.slice(0,10)} labelKey="country" color={C.teal} height={160}/>
              </Panel>
            </div>
          </div>
        )}

      </div>
    </div>
    </ErrorBoundary>
  )
}
