
"use client";

import { useEffect, useMemo, useState } from "react";

const INITIAL_WORLD = {
  name: "The Great World",
  year: -4570000000,
  era: "Early Planetary Formation",
  lifeStatus: "No confirmed life",
  environment: "Volcanic oceans and early atmosphere",
  history: [],
  species: [],
  discoveries: [],
  regions: [
    { id: 1, name: "Northern Volcanic Basin", type: "Volcanic", population: 0, description: "A region of active volcanism and mineral-rich waters." },
    { id: 2, name: "Equatorial Ocean", type: "Ocean", population: 0, description: "A warm, chemically active ocean." },
    { id: 3, name: "Southern Highlands", type: "Highlands", population: 0, description: "Newly forming elevated terrain." },
    { id: 4, name: "Eastern Mineral Coast", type: "Coast", population: 0, description: "A mineral-rich coastal environment." },
    { id: 5, name: "Western Deep Ocean", type: "Ocean", population: 0, description: "A deep ocean basin." },
  ],
};

const TABS = [
  "Overview",
  "Map",
  "History",
  "Species",
  "Discoveries",
  "Regions",
];

function formatYear(year) {
  const n = Math.abs(Number(year) || 0).toLocaleString("en-US");
  return year < 0 ? `${n} BC` : `${n} AD`;
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function Home() {
  const [world, setWorld] = useState(INITIAL_WORLD);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState("Overview");
  const [command, setCommand] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedRegion, setSelectedRegion] = useState(1);
  const [yearsToAdvance, setYearsToAdvance] = useState("100000");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("worldforge-save-v2");
      if (saved) {
        const parsed = JSON.parse(saved);
        setWorld({ ...INITIAL_WORLD, ...parsed });
        setMessages(parsed.messages || []);
      }
    } catch (e) {
      console.error("Could not load save:", e);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const save = { ...world, messages };
    localStorage.setItem("worldforge-save-v2", JSON.stringify(save));
  }, [world, messages, loaded]);

  const selected = useMemo(
    () => world.regions.find((r) => r.id === selectedRegion),
    [world.regions, selectedRegion]
  );

  function updateWorldFromAI(update) {
    if (!update || typeof update !== "object") return;

    setWorld((old) => {
      const next = { ...old };

      if (typeof update.year === "number") next.year = update.year;
      if (update.era) next.era = update.era;
      if (update.lifeStatus) next.lifeStatus = update.lifeStatus;
      if (update.environment) next.environment = update.environment;

      if (Array.isArray(update.history)) {
        next.history = [...old.history, ...update.history].slice(-500);
      }

      if (Array.isArray(update.discoveries)) {
        next.discoveries = [...old.discoveries, ...update.discoveries].slice(-500);
      }

      if (Array.isArray(update.species)) {
        const combined = [...old.species];
        for (const item of update.species) {
          const index = combined.findIndex((s) => s.name === item.name);
          if (index >= 0) combined[index] = { ...combined[index], ...item };
          else combined.push(item);
        }
        next.species = combined;
      }

      if (Array.isArray(update.regions)) {
        next.regions = old.regions.map((region) => {
          const changed = update.regions.find((r) => r.name === region.name);
          return changed ? { ...region, ...changed } : region;
        });
      }

      return next;
    });
  }

  async function sendCommand(textOverride) {
    const text = (textOverride ?? command).trim();
    if (!text || busy) return;

    setError("");
    setBusy(true);
    setCommand("");

    const userMessage = { id: makeId(), role: "user", content: text };
    const updatedMessages = [...messages, userMessage];
    setMessages(updatedMessages);

    const assistantId = makeId();
    setMessages((old) => [
      ...old,
      { id: assistantId, role: "assistant", content: "" },
    ]);

    try {
      const response = await fetch("/api/species", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "conversation",
          world,
          messages: updatedMessages.slice(-24).map(({ role, content }) => ({ role, content })),
          userMessage: text,
        }),
      });

      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.error || `Server error ${response.status}`);
      }

      if (!response.body) throw new Error("The AI did not return a response stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completeText = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const event of events) {
          const line = event.split("\n").find((part) => part.startsWith("data:"));
          if (!line) continue;

          try {
            const data = JSON.parse(line.slice(5).trim());
            if (data.error) throw new Error(data.error);

            if (data.text) {
              completeText += data.text;
              setMessages((old) =>
                old.map((m) =>
                  m.id === assistantId ? { ...m, content: completeText } : m
                )
              );
            }

            if (data.update) updateWorldFromAI(data.update);
          } catch (e) {
            if (e.message && !e.message.includes("JSON")) throw e;
          }
        }
      }

      if (!completeText.trim()) {
        throw new Error("The AI returned an empty response. Check Ollama.");
      }

      setMessages((old) =>
        old.map((m) =>
          m.id === assistantId ? { ...m, content: completeText } : m
        )
      );
    } catch (e) {
      setError(e.message || "Something went wrong.");
      setMessages((old) => old.filter((m) => m.id !== assistantId));
    } finally {
      setBusy(false);
    }
  }

  function advanceTime() {
    const amount = Number(yearsToAdvance);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a valid number of years.");
      return;
    }
    sendCommand(`Advance the simulation by ${amount.toLocaleString("en-US")} years. Simulate geological, chemical, atmospheric, and biological developments only when supported by the existing history.`);
  }

  function resetWorld() {
    if (!confirm("Delete your saved world and start a new simulation?")) return;
    localStorage.removeItem("worldforge-save-v2");
    setWorld(INITIAL_WORLD);
    setMessages([]);
    setTab("Overview");
    setError("");
  }

  if (!loaded) {
    return <main className="loading">WORLD FORGE<br />Loading simulation...</main>;
  }

  return (
    <main className="game">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">W</div>
          <div>
            <strong>WORLDFORGE</strong>
            <small>PLANETARY HISTORY SIMULATOR</small>
          </div>
        </div>

        <div className="top-status">
          <span className="live-dot" /> LOCAL AI
          <span className="top-divider" />
          <span>{formatYear(world.year)}</span>
        </div>
      </header>

      <div className="game-layout">
        <aside className="sidebar">
          <div className="side-label">SIMULATION</div>

          {TABS.map((name) => (
            <button
              key={name}
              className={`nav-button ${tab === name ? "active" : ""}`}
              onClick={() => setTab(name)}
            >
              <span className="nav-symbol">
                {({
                  Overview: "◈",
                  Map: "◎",
                  History: "◷",
                  Species: "♧",
                  Discoveries: "✧",
                  Regions: "⌖",
                })[name]}
              </span>
              {name}
            </button>
          ))}

          <div className="sidebar-bottom">
            <div className="side-label">WORLD</div>
            <strong>{world.name}</strong>
            <small>{world.era}</small>
            <button className="reset-button" onClick={resetWorld}>New world</button>
          </div>
        </aside>

        <section className="main-area">
          <div className="page-heading">
            <div>
              <div className="eyebrow">PLANETARY SIMULATION</div>
              <h1>{tab}</h1>
              <p>{world.name} · {formatYear(world.year)}</p>
            </div>
            <div className="era-chip">{world.era}</div>
          </div>

          {tab === "Overview" && (
            <>
              <div className="overview-grid">
                <div className="hero-card">
                  <div className="hero-content">
                    <div className="eyebrow">CURRENT WORLD</div>
                    <h2>{world.name}</h2>
                    <div className="hero-year">{formatYear(world.year)}</div>
                    <p>{world.environment}</p>
                    <span className="status-chip">{world.lifeStatus}</span>
                  </div>
                  <div className="planet-art">
                    <div className="planet-glow" />
                    <div className="planet" />
                  </div>
                </div>

                <div className="stat-card">
                  <div className="eyebrow">KNOWN SPECIES</div>
                  <div className="stat-number">{world.species.length}</div>
                  <small>Recorded organisms</small>
                  <div className="stat-line" />
                  <div className="eyebrow">DISCOVERIES</div>
                  <div className="stat-number">{world.discoveries.length}</div>
                  <small>Recorded discoveries</small>
                </div>
              </div>

              <div className="section-title">
                <h2>World management</h2>
                <span>SIMULATION RECORDS</span>
              </div>

              <div className="management-grid">
                {[
                  ["Regions", world.regions.length, "Geographic areas"],
                  ["History", world.history.length, "Recorded events"],
                  ["Species", world.species.length, "Known organisms"],
                  ["Discoveries", world.discoveries.length, "Scientific findings"],
                ].map(([name, count, description]) => (
                  <button key={name} className="management-card" onClick={() => setTab(name)}>
                    <div className="management-icon">◇</div>
                    <strong>{name}</strong>
                    <span>{description}</span>
                    <b>{count}</b>
                  </button>
                ))}
              </div>

              <div className="section-title">
                <h2>Recent history</h2>
                <button onClick={() => setTab("History")}>View all →</button>
              </div>
              <div className="event-list">
                {world.history.length ? world.history.slice(-4).reverse().map((event, i) => (
                  <div className="event-row" key={i}>
                    <span className="event-dot" />
                    <div><strong>{event.title || event.name || "Historical event"}</strong><p>{event.description || event.content || ""}</p></div>
                    <small>{event.date || ""}</small>
                  </div>
                )) : <div className="empty-state">No historical events recorded yet. Issue your first simulation order below.</div>}
              </div>
            </>
          )}

          {tab === "Map" && (
            <div className="panel">
              <div className="map-header">
                <div><h2>Planetary regions</h2><p>Select a region to inspect its environment.</p></div>
                <span className="status-chip">SCHEMATIC MAP</span>
              </div>
              <div className="world-map">
                {world.regions.map((region, i) => (
                  <button
                    key={region.id}
                    className={`map-region region-${i} ${selectedRegion === region.id ? "selected" : ""}`}
                    onClick={() => setSelectedRegion(region.id)}
                  >
                    <span>{region.name}</span>
                    <small>{region.type}</small>
                  </button>
                ))}
              </div>
              {selected && <div className="region-detail">
                <div className="eyebrow">SELECTED REGION</div>
                <h2>{selected.name}</h2>
                <p>{selected.description}</p>
                <div className="detail-stats"><span>Type: {selected.type}</span><span>Population: {selected.population.toLocaleString()}</span></div>
              </div>}
            </div>
          )}

          {tab === "History" && (
            <div className="panel">
              <h2>Historical timeline</h2>
              <p className="muted">A record of developments across the life of your planet.</p>
              {world.history.length ? [...world.history].reverse().map((event, i) => (
                <div className="timeline-item" key={i}>
                  <div className="timeline-marker" />
                  <div><small>{event.date || "Undated event"}</small><h3>{event.title || event.name || "Historical event"}</h3><p>{event.description || event.content || ""}</p></div>
                </div>
              )) : <div className="empty-state">Your planet's history will appear here as events are simulated.</div>}
            </div>
          )}

          {tab === "Species" && (
            <div className="panel">
              <h2>Species database</h2>
              <p className="muted">Organisms established in the simulation.</p>
              {world.species.length ? world.species.map((species, i) => (
                <div className="record-card" key={i}>
                  <h3>{species.name}</h3>
                  <p>{species.description || species.summary || "No description recorded."}</p>
                  <div className="detail-stats"><span>Habitat: {species.habitat || "Unknown"}</span><span>Diet: {species.diet || "Unknown"}</span></div>
                </div>
              )) : <div className="empty-state">No confirmed species. Chemical evolution comes first.</div>}
            </div>
          )}

          {tab === "Discoveries" && (
            <div className="panel">
              <h2>Scientific discoveries</h2>
              <p className="muted">Chemistry, geology, molecular systems, and biological breakthroughs.</p>
              {world.discoveries.length ? [...world.discoveries].reverse().map((item, i) => (
                <div className="record-card" key={i}>
                  <div className="eyebrow">{item.category || "DISCOVERY"}</div>
                  <h3>{item.name || item.title}</h3>
                  <p>{item.description || item.properties || ""}</p>
                </div>
              )) : <div className="empty-state">No discoveries recorded yet.</div>}
            </div>
          )}

          {tab === "Regions" && (
            <div className="panel">
              <h2>Regional administration</h2>
              {world.regions.map((region) => (
                <button key={region.id} className="record-card region-record" onClick={() => { setSelectedRegion(region.id); setTab("Map"); }}>
                  <div className="eyebrow">{region.type}</div>
                  <h3>{region.name}</h3>
                  <p>{region.description}</p>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="right-panel">
          <div className="right-heading">
            <div><div className="eyebrow">WORLD CONTROL</div><h2>Simulation</h2></div>
            <span className={busy ? "busy-indicator" : "ready-indicator"} />
          </div>

          <div className="date-card">
            <small>SIMULATION DATE</small>
            <strong>{formatYear(world.year)}</strong>
            <span>{world.era}</span>
          </div>

          <div className="advance-box">
            <label>Advance time</label>
            <select value={yearsToAdvance} onChange={(e) => setYearsToAdvance(e.target.value)}>
              <option value="100">100 years</option>
              <option value="1000">1,000 years</option>
              <option value="10000">10,000 years</option>
              <option value="100000">100,000 years</option>
              <option value="1000000">1 million years</option>
              <option value="10000000">10 million years</option>
            </select>
            <button className="advance-button" disabled={busy} onClick={advanceTime}>
              {busy ? "Simulating..." : "▶ Advance simulation"}
            </button>
          </div>

          <div className="command-heading">
            <div className="eyebrow">AI COMMAND</div>
            <span>GEMMA LOCAL</span>
          </div>

          <div className="chat-history">
            {messages.length === 0 && (
              <div className="chat-welcome">
                <div className="ai-avatar">W</div>
                <strong>WorldForge AI</strong>
                <p>Issue an order to shape your planet's history. I will simulate its consequences while respecting established discoveries.</p>
              </div>
            )}
            {messages.slice(-12).map((message) => (
              <div className={`chat-message ${message.role}`} key={message.id}>
                <small>{message.role === "user" ? "YOUR ORDER" : "WORLDFORGE AI"}</small>
                <p>{message.content || (busy ? "Simulating..." : "")}</p>
              </div>
            ))}
            {busy && <div className="typing"><span /> <span /> <span /> AI IS SIMULATING</div>}
          </div>

          {error && <div className="error-box">{error}</div>}

          <form className="command-form" onSubmit={(e) => { e.preventDefault(); sendCommand(); }}>
            <textarea
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Issue an order... e.g. Simulate the formation of new organic molecules in the volcanic pools."
              rows={4}
              disabled={busy}
            />
            <button disabled={busy || !command.trim()} type="submit">
              {busy ? "Processing..." : "Issue order →"}
            </button>
          </form>

          <div className="quick-orders">
            <small>QUICK ORDERS</small>
            <button disabled={busy} onClick={() => sendCommand("Describe the current geological and chemical conditions of the planet in detail.")}>Inspect planet chemistry</button>
            <button disabled={busy} onClick={() => sendCommand("Simulate the next plausible geological developments without advancing time.")}>Simulate geology</button>
            <button disabled={busy} onClick={() => sendCommand("Review all known evidence and determine whether any system qualifies as living. Do not invent life without evidence.")}>Assess origin of life</button>
          </div>
        </aside>
      </div>

      <footer className="footer">
        <span>WORLDFORGE 2.0</span>
        <span>LOCAL SIMULATION · SAVE STORED IN THIS BROWSER</span>
      </footer>
    </main>
  );
}
