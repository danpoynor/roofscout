"use client";

import { useEffect, useState } from "react";

const LS_LEADS = "roofscout.leads";
const LS_CONTRACTORS = "roofscout.contractors";

const SAMPLE_ADDRESSES = [
  "1900 Travis Heights Blvd, Austin, TX 78704",
  "2800 Bridle Path, Austin, TX 78703",
  "6100 Shoal Creek Blvd, Austin, TX 78757",
];

function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private windows. The page still works.
  }
}

function money(n) {
  return "$" + Math.round(n).toLocaleString("en-US");
}
function scoreColor(score) {
  if (score >= 75) return "var(--good)";
  if (score >= 50) return "var(--warn)";
  return "var(--bad)";
}

export default function Home() {
  const [tab, setTab] = useState("scan");
  const [input, setInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState([]);
  const [leads, setLeads] = useState([]);
  const [contractors, setContractors] = useState([]);
  const [hydrated, setHydrated] = useState(false);
  const [aiMode, setAiMode] = useState(null);

  useEffect(() => {
    setLeads(load(LS_LEADS, []));
    setContractors(load(LS_CONTRACTORS, []));
    setHydrated(true);
    fetch("/api/analyze")
      .then((r) => r.json())
      .then(setAiMode)
      .catch(() => setAiMode(null));
  }, []);
  useEffect(() => {
    if (hydrated) save(LS_LEADS, leads);
  }, [leads, hydrated]);
  useEffect(() => {
    if (hydrated) save(LS_CONTRACTORS, contractors);
  }, [contractors, hydrated]);

  function parseInput() {
    return input
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function runScan(addresses) {
    if (!addresses || addresses.length === 0) {
      setError("Enter at least one address.");
      return;
    }
    setError("");
    setScanning(true);
    for (let i = 0; i < addresses.length; i++) {
      const a = addresses[i];
      setProgress(`Scanning ${i + 1} of ${addresses.length}: ${a}`);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: a }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Scan failed");
        setResults((prev) => [data, ...prev]);
        if (data.mode) setAiMode({ mode: data.mode, model: data.model });
      } catch (e) {
        setResults((prev) => [
          { id: `err-${Date.now()}-${i}`, inputAddress: a, error: e.message },
          ...prev,
        ]);
      }
    }
    setProgress("");
    setScanning(false);
  }

  // Called from the neighborhood view when the user picks a circled roof.
  function scanAddress(addr) {
    setInput(addr);
    setTab("scan");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    runScan([addr]);
  }

  function saveLead(r) {
    if (leads.some((l) => l.id === r.id)) return;
    const a = r.analysis;
    setLeads((prev) => [
      {
        id: r.id,
        address: r.matchedAddress,
        inputAddress: r.inputAddress,
        score: a.roof_condition_score,
        priority: a.lead_priority,
        condition: a.condition_label,
        service: a.recommended_service,
        job: a.estimated_job_range_usd,
        proposal: a.homeowner_proposal,
        pitch: a.contractor_pitch,
        imageryUrl: r.imageryUrl,
        status: "New",
        savedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  }
  function markSent(id) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, status: "Sent" } : l)));
  }
  function removeLead(id) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }
  function exportCsv() {
    const header = ["Address", "Roof score", "Priority", "Condition", "Service", "Job low", "Job high", "Status", "Saved"];
    const rows = leads.map((l) => [
      l.address,
      l.score,
      l.priority,
      l.condition,
      l.service,
      l.job ? l.job.low : "",
      l.job ? l.job.high : "",
      l.status,
      l.savedAt,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "roofscout-leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const modeLabel = !aiMode
    ? "AI: checking"
    : aiMode.mode === "live"
    ? `AI: Live (${aiMode.model})`
    : "AI: Demo mode";

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <div className="logo">
            <span className="logo-mark" aria-hidden="true">
              ▲
            </span>
            RoofScout
          </div>
          <nav className="tabs" aria-label="Sections">
            <button className={`tab ${tab === "scan" ? "active" : ""}`} onClick={() => setTab("scan")}>
              Scan
            </button>
            <button
              className={`tab ${tab === "neighborhood" ? "active" : ""}`}
              onClick={() => setTab("neighborhood")}
            >
              Neighborhood
            </button>
            <button className={`tab ${tab === "leads" ? "active" : ""}`} onClick={() => setTab("leads")}>
              Leads{leads.length > 0 && <span className="count">{leads.length}</span>}
            </button>
            <button
              className={`tab ${tab === "contractors" ? "active" : ""}`}
              onClick={() => setTab("contractors")}
            >
              Contractors
            </button>
          </nav>
          <span className="mode-pill">{modeLabel}</span>
        </div>
      </header>

      <main className="main">
        {tab === "scan" && (
          <>
            <section className="hero">
              <p className="kicker">For roofing contractors</p>
              <h1>Find Roofs That Need Work Before the Homeowner Calls Anyone.</h1>
              <p>
                RoofScout pulls overhead imagery for any US address, scores the roof&apos;s condition with
                AI, and hands you a ready to send lead with a draft letter to the homeowner.
              </p>
            </section>

            <section className="card scan-form">
              <h2>Scan Addresses</h2>
              <p className="hint">One address per line. Include city, state, and ZIP for best results.</p>
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={"123 Main St, Austin, TX 78704\n456 Oak Ave, Austin, TX 78745"}
                disabled={scanning}
              />
              <div className="chips">
                {SAMPLE_ADDRESSES.map((a) => (
                  <button
                    key={a}
                    className="chip"
                    type="button"
                    disabled={scanning}
                    onClick={() => setInput((v) => (v.trim() ? v.trimEnd() + "\n" + a : a))}
                  >
                    + {a}
                  </button>
                ))}
              </div>
              <div className="row">
                <button className="btn accent" onClick={() => runScan(parseInput())} disabled={scanning}>
                  {scanning ? "Scanning" : "Scan roofs"}
                </button>
                {scanning && (
                  <div className="progress">
                    <span className="spinner" /> {progress}
                  </div>
                )}
              </div>
              {error && <div className="error">{error}</div>}

              <div className="steps">
                <div className="step">
                  <span className="n">1</span>
                  <b>Geocode</b>
                  <span>Address becomes a rooftop coordinate.</span>
                </div>
                <div className="step">
                  <span className="n">2</span>
                  <b>Pull Imagery</b>
                  <span>Overhead satellite tile of the property.</span>
                </div>
                <div className="step">
                  <span className="n">3</span>
                  <b>AI Assessment</b>
                  <span>Claude scores the roof and drafts the outreach.</span>
                </div>
                <div className="step">
                  <span className="n">4</span>
                  <b>Deliver the Lead</b>
                  <span>Contractor gets the address, score, and pitch.</span>
                </div>
              </div>
            </section>

            {results.map((r) =>
              r.error ? (
                <section className="card" key={r.id}>
                  <h2>{r.inputAddress}</h2>
                  <div className="error">{r.error}</div>
                </section>
              ) : (
                <ResultCard key={r.id} r={r} saved={leads.some((l) => l.id === r.id)} onSave={() => saveLead(r)} />
              )
            )}
          </>
        )}

        {tab === "neighborhood" && <NeighborhoodTab onScanAddress={scanAddress} />}

        {tab === "leads" && (
          <section className="card">
            <h2>Lead Pipeline</h2>
            <p className="hint">
              Saved scans become leads. Send a lead to a contractor in your network, or export the list.
            </p>
            {leads.length === 0 ? (
              <p>No leads yet. Scan an address and save the result.</p>
            ) : (
              <>
                <div className="row" style={{ marginBottom: 12 }}>
                  <button className="btn secondary small" onClick={exportCsv}>
                    Export CSV
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Address</th>
                        <th>Roof score</th>
                        <th>Priority</th>
                        <th>Service</th>
                        <th>Est. job</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <b>{l.inputAddress}</b>
                            <div className="caption">{l.address}</div>
                          </td>
                          <td style={{ color: scoreColor(l.score), fontWeight: 700 }}>
                            {l.score}
                            <div className="caption">{l.condition}</div>
                          </td>
                          <td>
                            <span className={`badge ${l.priority}`}>{l.priority}</span>
                          </td>
                          <td>{l.service}</td>
                          <td>{l.job ? `${money(l.job.low)} to ${money(l.job.high)}` : "n/a"}</td>
                          <td>
                            <span className={`status ${l.status}`}>
                              {l.status === "Sent" ? "Sent to contractor" : "New"}
                            </span>
                          </td>
                          <td>
                            <div className="row" style={{ marginTop: 0 }}>
                              {l.status !== "Sent" && (
                                <button className="btn small" onClick={() => markSent(l.id)}>
                                  Send to contractor
                                </button>
                              )}
                              <button className="btn small danger" onClick={() => removeLead(l.id)}>
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {tab === "contractors" && <ContractorsTab contractors={contractors} setContractors={setContractors} />}
      </main>

      <footer className="footer">
        Built by Dan Poynor with Claude Code for Stanford Continuing Studies TECH 41, Building AI Products Through
        Rapid Prototyping. Imagery from Esri World Imagery. Geocoding by OpenStreetMap Nominatim and the US Census
        Geocoder. Roof assessment by Claude. Prototype only. Assessments from overhead imagery are estimates and
        are not a substitute for an on site inspection.
      </footer>
    </>
  );
}

function ResultCard({ r, saved, onSave }) {
  const a = r.analysis;
  const [proposal, setProposal] = useState(a.homeowner_proposal || "");
  const [copied, setCopied] = useState(false);
  const score = Math.max(0, Math.min(100, Number(a.roof_condition_score) || 0));
  const circ = 2 * Math.PI * 45;
  const offset = circ * (1 - score / 100);

  async function copy() {
    try {
      await navigator.clipboard.writeText(proposal);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked. The text is still selectable.
    }
  }

  return (
    <section className="card">
      <h2>{r.inputAddress}</h2>
      <p className="hint">
        {r.mode === "live" ? `Analyzed by ${r.model}` : "Demo analysis (no API key configured)"}
        {" · "}
        {r.geocoder} ({r.precision === "rooftop" ? "rooftop match" : "street level match"})
      </p>
      <div className="result">
        <div>
          <div className="result-image">
            <img src={r.imageDataUrl} alt={`Overhead view of ${r.matchedAddress}`} />
            <div className="crosshair" aria-hidden="true" />
          </div>
          <div className="caption">
            <b>Matched:</b> {r.matchedAddress}
            <br />
            {a.target_description}
          </div>
        </div>

        <div>
          <div className="score-row">
            <svg className="ring" viewBox="0 0 110 110" role="img" aria-label={`Roof condition score ${score} of 100`}>
              <circle cx="55" cy="55" r="45" fill="none" stroke="#e6ebf0" strokeWidth="10" />
              <circle
                cx="55"
                cy="55"
                r="45"
                fill="none"
                stroke={scoreColor(score)}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={offset}
                transform="rotate(-90 55 55)"
              />
              <text x="55" y="52" textAnchor="middle">
                {score}
              </text>
              <text x="55" y="68" textAnchor="middle" className="sub">
                ROOF SCORE
              </text>
            </svg>
            <div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{a.condition_label}</div>
              <div className="badges">
                <span className={`badge ${a.lead_priority}`}>{a.lead_priority} lead</span>
                <span className="badge outline">{a.recommended_service}</span>
                <span className="badge outline">Confidence: {a.confidence}</span>
              </div>
            </div>
          </div>

          <div className="facts">
            <div className="fact">
              <span>Material</span>
              {a.roof_material_guess || "Unknown"}
            </div>
            <div className="fact">
              <span>Estimated age</span>
              {a.estimated_age_range || "Unknown"}
            </div>
            <div className="fact">
              <span>Roof area</span>
              {a.estimated_roof_area_sqft ? `${a.estimated_roof_area_sqft.toLocaleString("en-US")} sq ft` : "n/a"}
            </div>
            <div className="fact">
              <span>Estimated job</span>
              {a.estimated_job_range_usd
                ? `${money(a.estimated_job_range_usd.low)} to ${money(a.estimated_job_range_usd.high)}`
                : "n/a"}
            </div>
          </div>

          <div className="section">
            <h4>What the Imagery Shows</h4>
            <ul className="list">
              {(a.observations || []).map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          </div>
          <div className="section">
            <h4>Issues Worth a Visit</h4>
            {a.visible_issues && a.visible_issues.length > 0 ? (
              <ul className="list">
                {a.visible_issues.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            ) : (
              <p className="hint" style={{ margin: 0 }}>
                None visible from above.
              </p>
            )}
          </div>
          <div className="section">
            <h4>For the Contractor</h4>
            <div className="pitch">{a.contractor_pitch}</div>
          </div>
        </div>
      </div>

      <div className="section">
        <h4>Homeowner Proposal (Editable)</h4>
        <textarea className="proposal" value={proposal} onChange={(e) => setProposal(e.target.value)} />
        <div className="row">
          <button className="btn" onClick={onSave} disabled={saved}>
            {saved ? "Saved to leads" : "Save as lead"}
          </button>
          <button className="btn secondary" onClick={copy}>
            {copied ? "Copied" : "Copy proposal"}
          </button>
        </div>
      </div>
    </section>
  );
}

function NeighborhoodTab({ onScanAddress }) {
  const [address, setAddress] = useState("6100 Shoal Creek Blvd, Austin, TX 78757");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  async function run() {
    if (address.trim().length < 6) {
      setError("Enter a street address.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/neighborhood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: address.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Neighborhood scan failed");
      setResult(data);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  }

  return (
    <>
      <section className="card">
        <h2>Scan a Neighborhood</h2>
        <p className="hint">
          Enter one address. RoofScout pulls a wider view, about 650 feet across, and asks Claude to circle the
          rooftops that look like they need attention. Each circle is matched to a street address so you can run a
          detailed scan on it.
        </p>
        <div className="row" style={{ marginTop: 0 }}>
          <input
            className="addr-input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="123 Main St, Austin, TX 78704"
            disabled={loading}
          />
          <button className="btn accent" onClick={run} disabled={loading}>
            {loading ? "Scanning" : "Scan neighborhood"}
          </button>
          {loading && (
            <div className="progress">
              <span className="spinner" /> Pulling imagery and reviewing every rooftop, about 20 seconds
            </div>
          )}
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      {result && (
        <section className="card">
          <h2>{result.inputAddress}</h2>
          <p className="hint">
            {result.mode === "live" ? `Analyzed by ${result.model}` : "Demo analysis (no API key configured)"}
            {" · "}
            {result.flagged.length} of about {result.roofs_seen_estimate} roofs flagged
          </p>
          <div className="hood">
            <div>
              <div className="hood-image">
                <img src={result.imageDataUrl} alt={`Overhead view of the neighborhood around ${result.matchedAddress}`} />
                {result.flagged.map((f, i) => (
                  <div
                    key={i}
                    className={`marker ${f.priority}`}
                    style={{ left: `${f.x_pct}%`, top: `${f.y_pct}%` }}
                    aria-hidden="true"
                  >
                    <span>{i + 1}</span>
                  </div>
                ))}
              </div>
              <div className="caption">
                <b>Centered on:</b> {result.matchedAddress}
              </div>
            </div>
            <div>
              <div className="summary">{result.summary}</div>
              {result.flagged.length === 0 ? (
                <p className="hint" style={{ marginTop: 10 }}>
                  No roofs stood out in this view.
                </p>
              ) : (
                <ol className="flag-list">
                  {result.flagged.map((f, i) => (
                    <li key={i}>
                      <div className="flag-head">
                        <span className={`flag-num ${f.priority}`}>{i + 1}</span>
                        <span className={`badge ${f.priority}`}>{f.priority}</span>
                        <span style={{ fontWeight: 700, color: scoreColor(f.score) }}>Score {f.score}</span>
                      </div>
                      <div style={{ fontSize: 14 }}>{f.roof_description}</div>
                      <div className="caption">{f.reason}</div>
                      <div className="caption">
                        {f.address ? f.address.full : `${f.lat.toFixed(5)}, ${f.lng.toFixed(5)}`}
                      </div>
                      {f.address && f.address.exact && (
                        <div className="row" style={{ marginTop: 6 }}>
                          <button className="btn small" onClick={() => onScanAddress(f.address.full)}>
                            Scan this roof
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function ContractorsTab({ contractors, setContractors }) {
  const [form, setForm] = useState({ company: "", name: "", email: "", trade: "Roofing", zips: "" });
  const [done, setDone] = useState(false);

  function submit(e) {
    e.preventDefault();
    if (!form.company || !form.email) return;
    setContractors((prev) => [{ ...form, id: `c-${Date.now()}`, joinedAt: new Date().toISOString() }, ...prev]);
    setForm({ company: "", name: "", email: "", trade: "Roofing", zips: "" });
    setDone(true);
    setTimeout(() => setDone(false), 4000);
  }

  return (
    <>
      <section className="card">
        <h2>Contractor Waitlist</h2>
        <p className="hint">
          RoofScout delivers pre qualified leads to contractors in the service areas they choose. Join the
          waitlist to get leads in your ZIP codes when we launch in your market.
        </p>
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="company">Company</label>
              <input id="company" required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="name">Contact name</label>
              <input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="trade">Trade</label>
              <select id="trade" value={form.trade} onChange={(e) => setForm({ ...form, trade: e.target.value })}>
                <option>Roofing</option>
                <option>Patio and shade structures</option>
                <option>Parking lot paving and striping</option>
                <option>Pools</option>
                <option>Landscaping</option>
                <option>Solar</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="zips">Service area ZIP codes</label>
              <input id="zips" placeholder="78704, 78745, 78748" value={form.zips} onChange={(e) => setForm({ ...form, zips: e.target.value })} />
            </div>
          </div>
          <div className="row">
            <button className="btn accent" type="submit">
              Join the waitlist
            </button>
          </div>
          {done && <div className="success">You are on the list. We will reach out when leads are available in your area.</div>}
        </form>
      </section>

      <section className="card">
        <h2>How RoofScout Makes Money</h2>
        <div className="two-col">
          <div>
            <h3>Option A: Pay Per Lead</h3>
            <p className="hint" style={{ margin: 0 }}>
              Contractors buy Hot and Warm leads one at a time or by monthly subscription for a territory. Lowest
              friction to start. Quotes stay approximate because each contractor prices their own work.
            </p>
          </div>
          <div>
            <h3>Option B: Partner Contractors</h3>
            <p className="hint" style={{ margin: 0 }}>
              Sign contractors to agreed price schedules per market, the way a paving franchise works. RoofScout can
              then send homeowners near exact quotes, and the contractor gets a job that is already priced and
              pre sold. Higher margin, slower to set up.
            </p>
          </div>
        </div>
        <div className="section">
          <h3>Same Engine, More Trades</h3>
          <ul className="plain-list">
            <li>Patio and deck shade structures for homes with sun exposed backyards.</li>
            <li>Commercial parking lots that need repaving and restriping, with space counts from imagery.</li>
            <li>Pool installs and remodels, landscaping, and rooftop solar.</li>
          </ul>
        </div>
      </section>

      {contractors.length > 0 && (
        <section className="card">
          <h2>Waitlist ({contractors.length})</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Contact</th>
                  <th>Trade</th>
                  <th>ZIPs</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {contractors.map((c) => (
                  <tr key={c.id}>
                    <td>{c.company}</td>
                    <td>
                      {c.name}
                      <div className="caption">{c.email}</div>
                    </td>
                    <td>{c.trade}</td>
                    <td>{c.zips}</td>
                    <td>{new Date(c.joinedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
