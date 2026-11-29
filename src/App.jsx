import React, { useEffect, useRef, useState } from 'react';
import { useExperiment, useFlagsmith } from '@flagsmith/flagsmith/react';
import { ACTIONS, scenarios } from './scenarios.js';
import { CONVERSION_EVENT, SUBMISSION_EVENT, evaluateDecision, getOrAssignPrimaryScenario } from './decision.js';
import results from './results.json';
import { feedbackUrl, liveDemoEnabled } from './config.js';

const FLAG_NAME = 'canary_release_advisor';

function readLocalDecisions(visitorId) {
  try {
    return JSON.parse(window.localStorage.getItem(`canary-decisions-v2-${visitorId}`) || '{}');
  } catch {
    return {};
  }
}

function TrendChart({ values, tone, label }) {
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${100 - value}`).join(' ');
  const area = `0,100 ${points} 100,100`;
  return (
    <svg className={`trend trend--${tone}`} viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${label} trend over the last 30 minutes`}>
      <line x1="0" y1="24" x2="100" y2="24" />
      <line x1="0" y1="50" x2="100" y2="50" />
      <line x1="0" y1="76" x2="100" y2="76" />
      <polygon points={area} />
      <polyline points={points} pathLength="100" />
    </svg>
  );
}

function MetricCard({ metric }) {
  return (
    <article className="metric-card">
      <div className="metric-top"><span>{metric.label}</span><span className={`metric-dot metric-dot--${metric.tone}`} /></div>
      <div className="metric-value">{metric.value}<span>{metric.unit}</span></div>
      <div className={`metric-delta metric-delta--${metric.tone}`}>{metric.delta}</div>
      <TrendChart values={metric.series} tone={metric.tone} label={metric.label} />
      <div className="chart-axis"><span>30 MIN AGO</span><span>NOW</span></div>
    </article>
  );
}

function WireBox({ compact = false }) {
  return (
    <div className={`wire-box ${compact ? 'wire-box--compact' : ''}`} aria-hidden="true">
      <span className="wire-box__face wire-box__face--front" />
      <span className="wire-box__face wire-box__face--back" />
      <span className="wire-box__face wire-box__face--right" />
      <span className="wire-box__face wire-box__face--left" />
      <span className="wire-box__face wire-box__face--top" />
      <span className="wire-box__face wire-box__face--bottom" />
      <span className="wire-box__core" />
    </div>
  );
}

function SignalOrbit() {
  return (
    <div className="signal-orbit" aria-hidden="true">
      <div className="signal-orbit__ring signal-orbit__ring--outer" />
      <div className="signal-orbit__ring signal-orbit__ring--inner" />
      <div className="signal-orbit__axis signal-orbit__axis--horizontal" />
      <div className="signal-orbit__axis signal-orbit__axis--vertical" />
      <div className="signal-orbit__center"><WireBox compact /></div>
      <span className="signal-orbit__node signal-orbit__node--top">REQUESTS</span>
      <span className="signal-orbit__node signal-orbit__node--right">ERRORS</span>
      <span className="signal-orbit__node signal-orbit__node--bottom">P95 LATENCY</span>
      <span className="signal-orbit__node signal-orbit__node--left">DEPLOY</span>
      <span className="signal-orbit__caption">SIGNAL RELATIONSHIP / PREPARED SCENARIO</span>
    </div>
  );
}

function Advisor({ scenario }) {
  return (
    <section className="advisor-panel" aria-label="Rule-based advisor evidence">
      <div className="advisor-panel__top"><span className="advisor-symbol">✦</span><span>RULE-BASED ADVISOR</span><span className="advisor-live">SCENARIO RULES</span></div>
      <div className="advisor-panel__body">
        <div className="advisor-panel__label">EVIDENCE SUMMARY</div>
        <div className="advisor-panel__headline">{scenario.advisor.headline}</div>
        <p>{scenario.advisor.rationale}</p>
        <div className="advisor-evidence-title">Supporting evidence</div>
        <ul>{scenario.advisor.evidence.map((evidence) => <li key={evidence}>{evidence}</li>)}</ul>
        <div className="advisor-note">Prepared guidance based on this scenario’s explicit rules. No live model is used.</div>
      </div>
    </section>
  );
}

function Comparison({ scenario }) {
  const { comparison, samples } = scenario;
  return <section className="comparison" data-reveal><div className="panel-title">ROLLOUT GUARDRAILS · {samples.window} observation</div>
    <p>Escalate if canary errors exceed stable by 0.5 percentage points or p95 exceeds stable by 50 ms for two checkpoints. Check representative sample and traffic mix before increasing.</p>
    <div className="comparison-samples"><span>Canary: {samples.canary} requests</span><span>Stable: {samples.stable} requests</span></div>
    <div className="comparison-table"><div>Checkpoint</div><div>−20m</div><div>−15m</div><div>−10m</div><div>−5m</div><div>Now</div>
      {[["Canary errors %", comparison.canaryErrors], ["Stable errors %", comparison.stableErrors], ["Canary p95 ms", comparison.canaryLatency], ["Stable p95 ms", comparison.stableLatency]].map(([label, values]) => <React.Fragment key={label}><strong>{label}</strong>{values.map((value, index) => <span key={index}>{value}</span>)}</React.Fragment>)}
    </div>
    {scenario.segments && <details className="segments"><summary>Inspect regional and endpoint segments</summary><div className="segment-grid"><strong>Segment</strong><strong>Canary errors</strong><strong>Stable errors</strong><strong>Canary requests</strong>{scenario.segments.map((row) => <React.Fragment key={row.name}><span>{row.name}</span><span>{row.canary}</span><span>{row.stable}</span><span>{row.requests}</span></React.Fragment>)}</div></details>}
  </section>;
}

function DecisionExperience({ visitorId }) {
  const flagsmith = useFlagsmith();
  const flag = useExperiment(FLAG_NAME);
  const [primaryId] = useState(() => getOrAssignPrimaryScenario(window.localStorage, visitorId, scenarios.map((item) => item.id)));
  const [scenarioId, setScenarioId] = useState(() => getOrAssignPrimaryScenario(window.localStorage, visitorId, scenarios.map((item) => item.id)));
  const [choice, setChoice] = useState(null);
  const [decisions, setDecisions] = useState(() => readLocalDecisions(visitorId));
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const enteredAt = useRef(performance.now());
  const submitted = useRef(new Set(Object.keys(decisions)));
  const scenario = scenarios.find((item) => item.id === scenarioId);
  const decision = decisions[scenarioId];
  const primaryComplete = Boolean(decisions[primaryId]);
  const isPrimary = scenarioId === primaryId;
  const variant = flag?.value === 'advisor' ? 'advisor' : 'control';
  const completed = Object.values(decisions);
  const correctCount = completed.filter((item) => item.correct).length;
  const orderedScenarios = [...scenarios].sort((a, b) => a.id === primaryId ? -1 : b.id === primaryId ? 1 : 0);

  useEffect(() => {
    enteredAt.current = performance.now();
    setChoice(null);
  }, [scenarioId]);

  useEffect(() => {
    if (flag) return undefined;
    const timer = window.setTimeout(() => setLoadingTimedOut(true), 12000);
    return () => window.clearTimeout(timer);
  }, [flag]);

  useEffect(() => {
    if (flag) void flagsmith.flushEvents();
  }, [flag?.value, flagsmith]);

  useEffect(() => {
    if (!flag) return undefined;
    const panels = document.querySelectorAll('[data-reveal]');
    if (!('IntersectionObserver' in window)) {
      panels.forEach((panel) => panel.classList.add('is-visible'));
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    panels.forEach((panel) => observer.observe(panel));
    return () => observer.disconnect();
  }, [flag?.value]);

  useEffect(() => {
    const flush = () => { void flagsmith.flushEvents(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flagsmith]);

  function submitDecision() {
    if (!choice || submitted.current.has(scenario.id) || !flag) return;
    const result = evaluateDecision(scenario, choice, decisions[scenario.id], performance.now() - enteredAt.current);
    if (result.duplicate) return;
    submitted.current.add(scenario.id);
    const next = { ...decisions, [scenario.id]: result.decision };
    window.localStorage.setItem(`canary-decisions-v2-${visitorId}`, JSON.stringify(next));
    setDecisions(next);
    if (isPrimary) {
      flagsmith.trackEvent(SUBMISSION_EVENT, { metadata: { scenario: scenario.id, choice, correct: result.decision.correct, elapsedMs: result.decision.elapsedMs } });
      flagsmith.trackEvent(`${SUBMISSION_EVENT}_${scenario.id}_${choice}`);
      flagsmith.trackEvent('rollout_decision_seconds', { value: result.decision.elapsedMs / 1000 });
    }
    if (isPrimary && result.shouldTrack) {
      flagsmith.trackEvent(CONVERSION_EVENT);
    }
    if (isPrimary) void flagsmith.flushEvents();
  }

  if (!flag) {
    return (
      <div className="loading-screen">
        <div className="loading-mark">◈</div>
        <h1>{loadingTimedOut ? 'Cannot load the experiment' : 'Connecting to the control room'}</h1>
        <p>{loadingTimedOut ? 'Check your connection and any content blocker, then reload the page.' : 'Identifying this visitor and loading a consistent variation…'}</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">◈</div><div><strong>CANARY</strong><span>CONTROL ROOM</span></div></div>
        <div className="sidebar-label">WORKSPACE</div>
        <div className="sidebar-link sidebar-link--active"><span>▦</span> Decision lab <span className="sidebar-link__arrow">↗</span></div>
        <button className="sidebar-link" onClick={() => window.location.hash = 'results'}><span>◷</span> Results & methodology</button>
        {liveDemoEnabled(import.meta.env) && <button className="sidebar-link" onClick={() => window.location.hash = 'live'}><span>◉</span> Live checkout demo</button>}
        <div className="sidebar-bottom"><div className="status-dot" /> <div><strong>EXPERIMENT VARIANT LOADED</strong><span>Flagsmith · configured environment</span></div></div>
      </aside>

      <main className="main">
        <header className="topbar"><div className="breadcrumb">WORKSPACE <span>/</span> DECISION LAB</div><div className="topbar-right"><span className="topbar-dot" /> Connected to Flagsmith <span className="topbar-divider" /> Visitor {visitorId.slice(-8)}</div></header>
        <div className="content">
          <section className="intro motion-hero">
            <div className="motion-hero__grid" aria-hidden="true" />
            <div className="motion-hero__copy">
              <div className="eyebrow"><span className="eyebrow-line" /> RELEASE OPERATIONS SIMULATOR <span className="hero-index">/ 001—003</span></div>
              <h1>Make the<br /><em>right call.</em></h1>
              <p>One randomly assigned release is your scored trial. Make the call, then explore the other cases as practice.</p>
              <a className="hero-link" href="#scenario-picker">ENTER THE DECISION LAB <span>↗</span></a>
            </div>
            <div className="motion-hero__art" aria-hidden="true">
              <div className="hero-orbit hero-orbit--outer" />
              <div className="hero-orbit hero-orbit--middle" />
              <div className="hero-orbit hero-orbit--inner" />
              <div className="hero-ray hero-ray--one" />
              <div className="hero-ray hero-ray--two" />
              <div className="hero-ray hero-ray--three" />
              <div className="hero-ray hero-ray--four" />
              <div className="hero-cube"><WireBox /></div>
              <span className="hero-coordinate hero-coordinate--top">SYS / 48.210</span>
              <span className="hero-coordinate hero-coordinate--bottom">OBSERVE · EVALUATE · DECIDE</span>
            </div>
            <div className="motion-hero__bottom">
              <div className="hero-status"><span className="hero-status__pulse" /> FLAGSMITH ASSIGNED VIEW <span className="hero-status__divider">/</span> PREPARED SCENARIOS</div>
              <div className="score-card"><span>YOUR SESSION</span><strong>{correctCount}<small> / {completed.length || 0}</small></strong><div>correct decisions</div></div>
            </div>
          </section>

          <section className="scenario-picker" id="scenario-picker" aria-label="Prepared release scenarios" data-reveal>
            <div className="section-title"><span>01</span> {primaryComplete ? 'PRACTICE SCENARIOS' : 'YOUR ASSIGNED TRIAL'} <div className="section-line" /><small>{primaryComplete ? 'EXPLORE THE OTHER CASES' : 'SUBMIT TO UNLOCK PRACTICE'}</small></div>
            <div className="scenario-tabs">{orderedScenarios.map((item) => <button key={item.id} type="button" disabled={!primaryComplete && item.id !== primaryId} className={`scenario-tab ${item.id === scenarioId ? 'scenario-tab--active' : ''}`} onClick={() => setScenarioId(item.id)}><span className="scenario-tab__num">{item.number}</span><span className="scenario-tab__text"><strong>{item.label}</strong><small>{item.id === primaryId ? 'PRIMARY SCORED TRIAL' : primaryComplete ? 'PRACTICE · NOT SCORED' : 'Unlocks after trial'}</small></span><span className="scenario-tab__glyph" aria-hidden="true"><i /><i /><i /></span><span className={`scenario-tab__status ${decisions[item.id] ? (decisions[item.id].correct ? 'is-correct' : 'is-wrong') : ''}`}>{decisions[item.id] ? (decisions[item.id].correct ? '✓' : '×') : '→'}</span></button>)}</div>
            <div className="scenario-rail" aria-hidden="true">{orderedScenarios.map((item) => <span key={item.id} className={`${item.id === scenarioId ? 'is-active' : ''} ${decisions[item.id] ? 'is-complete' : ''}`} />)}</div>
          </section>

          <section className="briefing" data-reveal>
            <div className="briefing-top" key={scenario.id}>
              <div className="briefing-copy">
                <div className="eyebrow eyebrow--subtle">SCENARIO {scenario.number} <span>·</span> {scenario.eyebrow}</div>
                <h2>{scenario.title}</h2>
                <p>{scenario.description}</p>
                <div className="deploy-badge"><span>DEPLOYED</span><strong>{scenario.deployed}</strong><small>{scenario.release}</small></div>
              </div>
              <SignalOrbit />
            </div>
            <div className="context-strip"><span>◉ &nbsp; DEPLOYMENT CONTEXT</span><p>{scenario.context}</p></div>
          </section>

          <section className="signals" data-reveal><div className="section-title"><span>02</span> SCENARIO SIGNALS <div className="section-line" /><small>PREPARED INCIDENT · CANARY VS STABLE</small></div><div className="metric-grid" key={scenario.id}>{scenario.metrics.map((metric) => <MetricCard key={metric.label} metric={metric} />)}</div></section>

          <Comparison scenario={scenario} />
          <div className={`evidence-grid ${variant === 'advisor' ? 'evidence-grid--advisor' : 'evidence-grid--control'}`} data-reveal><section className="history-panel"><div className="panel-title">DEPLOYMENT HISTORY <span>↗</span></div><div className="timeline">{scenario.history.map((item) => <div className="timeline-row" key={item.time}><span className="timeline-dot" /><div className="timeline-time">{item.time}</div><div><strong>{item.event}</strong><p>{item.detail}</p></div></div>)}</div></section>{variant === 'advisor' && <Advisor scenario={scenario} />}</div>

          <section className="decision-panel" data-reveal><div className="section-title"><span>03</span> YOUR DECISION <div className="section-line" /></div><div className="decision-inner"><div className="decision-heading"><div><h2>What would you do?</h2><p>Choose the action you would take as the on-call engineer.</p></div><span className="decision-variant">{isPrimary ? 'SCORED TRIAL' : 'PRACTICE'} · {variant === 'advisor' ? 'ADVISOR VIEW' : 'METRICS VIEW'}</span></div><div className="action-grid">{ACTIONS.map((action) => <button key={action.id} type="button" disabled={Boolean(decision)} onClick={() => setChoice(action.id)} className={`action-button ${choice === action.id ? 'action-button--selected' : ''} ${decision?.action === action.id ? 'action-button--submitted' : ''}`}><span>{action.icon}</span><strong>{action.label}</strong><small>{choice === action.id ? 'Selected' : 'Select action'}</small></button>)}</div><div className="decision-footer"><span>One submission per scenario · Only the assigned trial sends experiment events</span><button className="submit-button" disabled={!choice || Boolean(decision)} onClick={submitDecision}>{decision ? 'Decision submitted' : 'Submit decision'} <span>→</span></button></div>{decision && <div className={`result-box ${decision.correct ? 'result-box--correct' : 'result-box--wrong'}`} role="status"><div><strong>{decision.correct ? 'Good call.' : 'The stronger call was different.'}</strong><span>{(decision.elapsedMs / 1000).toFixed(1)}s to decide</span></div><p>{scenario.explanation}</p>{isPrimary && feedbackUrl(import.meta.env) && <p><a href={feedbackUrl(import.meta.env)} target="_blank" rel="noreferrer">Tell us why you made this call (short feedback form) ↗</a></p>}</div>}</div></section>

          <section className="session-panel" data-reveal><div className="section-title"><span>04</span> LOCAL SESSION DATA <div className="section-line" /></div><div className="session-table"><div className="session-table__head"><span>SCENARIO</span><span>YOUR CHOICE</span><span>RESULT</span><span>TIME</span></div>{scenarios.map((item) => { const row = decisions[item.id]; return <div className="session-table__row" key={item.id}><strong>{item.label} {item.id === primaryId ? '· scored' : '· practice'}</strong><span>{row ? ACTIONS.find((action) => action.id === row.action)?.label : '—'}</span><span className={row ? (row.correct ? 'text-good' : 'text-bad') : ''}>{row ? (row.correct ? 'Correct' : 'Incorrect') : 'Pending'}</span><span>{row ? `${(row.elapsedMs / 1000).toFixed(1)}s` : '—'}</span></div>; })}</div><p className="session-note">Prepared scenarios and local session data are for this demo. Only the first assigned scenario contributes to the experiment. For that trial, your choice, whether it was correct and the time taken are sent to Flagsmith under a random browser ID.</p></section>
          <footer className="footer"><span>CANARY CONTROL ROOM</span><span>Built for thoughtful release decisions · Scenario rules, not a live model</span></footer>
        </div>
      </main>
    </div>
  );
}

function pageFromHash() {
  if (window.location.hash === '#results') return 'results';
  return window.location.hash === '#live' && liveDemoEnabled(import.meta.env) ? 'live' : 'trial';
}

export default function App({ visitorId }) {
  const [page, setPage] = useState(pageFromHash);
  useEffect(() => { const update = () => setPage(pageFromHash()); window.addEventListener('hashchange', update); return () => window.removeEventListener('hashchange', update); }, []);
  return page === 'results' ? <ResultsPage /> : page === 'live' ? <LivePage /> : <DecisionExperience visitorId={visitorId} />;
}

function LivePage() {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [adminToken, setAdminToken] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [confirmPause, setConfirmPause] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/live/metrics', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Metrics request failed (${response.status})`);
        const data = await response.json();
        if (active) { setMetrics(data); setError(''); }
      } catch (cause) { if (active) { setError(cause.message); setMetrics(null); } }
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const pct = (value) => value == null ? '—' : `${(value * 100).toFixed(1)}%`;
  const lastAge = metrics?.lastRequestAt ? Math.max(0, Math.floor((Date.now() - new Date(metrics.lastRequestAt).getTime()) / 1000)) : null;
  const stale = lastAge === null || lastAge > 10;
  const status = !metrics || stale ? 'No recent checkout traffic' : metrics.assessment?.label || 'Waiting for signals';
  async function recordDecision(action, executePause = false) {
    setSaving(true);
    setFeedback('');
    try {
      const response = await fetch('/api/live/decisions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ action, note, executePause }) });
      if (!response.ok) throw new Error((await response.json()).error || 'Could not save decision');
      setFeedback(executePause ? 'Flagsmith pause flag was enabled and verified. New checkout requests should route to stable.' : `${action} recorded with a snapshot of the current measurements.`);
      setNote('');
      setConfirmPause(false);
      const refreshed = await fetch('/api/live/metrics', { cache: 'no-store' });
      if (refreshed.ok) setMetrics(await refreshed.json());
    } catch (cause) { setFeedback(cause.message); }
    finally { setSaving(false); }
  }
  return <main className="results-page live-page"><a href="#">← Decision experiment</a><div className="eyebrow">MEASURED API REQUESTS · GENERATED SHOPPERS</div><h1>Checkout release control room</h1><p>A tiny checkout service routes shoppers to stable or canary. Each completed HTTP request produces a real result and measured response time. Generated shoppers exercise the API; no payments take place. This view does not submit Flagsmith advisor experiment events.</p>
    {error ? <p role="alert">Metrics unavailable: {error}. Start the checkout API and traffic generator.</p> : metrics ? <><div className="live-status" role="status"><strong>{status}</strong><span>Assignment: {metrics.flagControl.pause === true ? 'Flagsmith emergency pause active' : metrics.flagControl.pause === null ? 'Flagsmith pause status unavailable; serving stable' : metrics.assignmentSource === 'flagsmith' ? 'Flagsmith targeted checkout_canary' : metrics.assignmentSource === 'flagsmith-unavailable' ? 'Flagsmith unavailable; sending shoppers to stable' : metrics.assignmentSource === 'flagsmith-pending' ? 'Waiting for first Flagsmith evaluation' : 'Local sticky rollout'} · {metrics.assignmentSource === 'local-sticky' ? `Local canary share ${metrics.rollout}%` : 'Flagsmith controls exposure'} · Fault mode: {metrics.mode}</span><span>Last request: {lastAge === null ? 'none in the current window' : `${lastAge}s ago`} · Updated: {new Date(metrics.generatedAt).toLocaleTimeString()} · Rolling {metrics.windowSeconds}s</span><span>Guardrails ({metrics.flagControl.guardrailSource}): at least {metrics.flagControl.guardrails.minCanary} canary requests; error difference {(metrics.flagControl.guardrails.errorDelta * 100).toFixed(1)} percentage points; p95 difference {metrics.flagControl.guardrails.latencyDeltaMs} ms.</span></div><div className="results-grid">{['stable', 'canary'].map((version) => <article key={version}><h2>{version === 'stable' ? 'Stable version' : 'Canary version'}</h2><p>Requests: {metrics[version].requests}</p><p>Failed: {metrics[version].errors}</p><p>Error rate: {pct(metrics[version].errorRate)}</p><p>p95 response: {metrics[version].p95Ms ?? '—'} ms</p></article>)}</div><section className="live-segments"><h2>Who received the release?</h2><table><thead><tr><th>Region</th><th>Stable requests</th><th>Canary requests</th></tr></thead><tbody>{metrics.segments.map((row) => <tr key={row.region}><td>{row.region}</td><td>{row.stable}</td><td>{row.canary}</td></tr>)}</tbody></table><p>Generated shoppers carry region and tier traits. Configure Flagsmith segments to target these groups; this table shows observed requests, not your segment rules.</p></section>
    <div className="live-columns"><section><h2>Incident timeline</h2><p>Fault, rollout and operator actions appear here. History resets when the service restarts.</p><ol className="live-timeline">{metrics.timeline.map((event, index) => <li key={`${event.at}-${index}`}><time>{new Date(event.at).toLocaleTimeString()}</time><strong>{event.message}</strong></li>)}</ol></section><section><h2>Decision and control</h2><p>Record a call with a measurement snapshot. Only the separately confirmed pause action changes Flagsmith.</p><label>Local admin token<input type="password" autoComplete="off" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} placeholder="CHECKOUT_ADMIN_TOKEN" /></label><label>Reason (optional)<textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What did you observe?" /></label><div className="live-actions">{ACTIONS.map((action) => <button type="button" key={action.id} disabled={saving || !adminToken} onClick={() => recordDecision(action.id)}>{action.label} · record only</button>)}</div><div className="pause-control"><h3>Emergency pause</h3><p>Enables the configured `checkout_pause` flag in Flagsmith. New checkout requests go to stable; requests already counted remain in this one-minute window. This does not redeploy code or change the advisor experiment.</p><label><input type="checkbox" checked={confirmPause} onChange={(event) => setConfirmPause(event.target.checked)} /> I reviewed the impact and approve pausing this checkout canary.</label><button type="button" disabled={!confirmPause || !adminToken || saving || !metrics.canApplyPause || metrics.flagControl.pause === true} onClick={() => recordDecision('rollback', true)}>{metrics.flagControl.pause ? 'Canary paused' : 'Confirm pause in Flagsmith'}</button>{!metrics.canApplyPause && <p>Configure the server-side Flagsmith management token and pause flag IDs to enable this action.</p>}</div><p role="status">{feedback}</p>{metrics.decisions.length > 0 && <p>Latest call: <strong>{metrics.decisions[0].action}</strong> · {metrics.decisions[0].execution?.status || 'record only'} at {new Date(metrics.decisions[0].at).toLocaleTimeString()} · {metrics.decisions[0].snapshot.canary.requests} canary requests in its snapshot.</p>}</section></div></> : <p role="status">Loading measurements…</p>}
    <h2>How to demonstrate</h2><p>Run the checkout API and traffic generator, then change only the canary fault mode with the documented local admin command. Watch measured failures or latency diverge, record a decision, and restore healthy mode. The status is illustrative and never changes deployment automatically.</p>
  </main>;
}

function ResultsPage() {
  const experimentUrl = import.meta.env.VITE_FLAGSMITH_EXPERIMENT_URL;
  const rate = (numerator, denominator) => denominator > 0 ? `${(100 * numerator / denominator).toFixed(1)}%` : 'awaiting data';
  const cohort = (name, row) => <article key={name}><strong>{name}</strong><p>Exposed: {row?.exposed ?? 'awaiting verified data'}</p><p>Submitted: {row?.submitted ?? 'awaiting verified data'}</p><p>Correct: {row?.correct ?? 'awaiting verified data'}</p><p>Completion: {rate(row?.submitted, row?.exposed)}</p><p>Accuracy: {rate(row?.correct, row?.submitted)}</p><p>Conversion per exposure: {rate(row?.correct, row?.exposed)}</p><p>Median decision time: {row?.medianSeconds != null ? `${row.medianSeconds}s` : 'awaiting data'}</p></article>;
  return <main className="results-page"><a href="#">← Decision lab</a>{liveDemoEnabled(import.meta.env) && <> · <a href="#live">Live checkout demo →</a></>}<div className="eyebrow">EXPERIMENT · METHODOLOGY</div><h1>Does evidence improve rollout judgment?</h1>
    <p>The advisor cohort sees a prepared, rule-based evidence summary. The control cohort sees the same metrics, guardrails and deployment history. The hypothesis is that evidence summaries improve the proportion of correct first decisions on a randomly assigned scenario.</p>
    <h2>Results</h2><div className="results-grid">{cohort('Control', results.control)}{cohort('Advisor', results.advisor)}</div>
    <p>Data source: {results.source || 'Flagsmith Experimentation · awaiting verified export'}. As of: {results.asOf || 'not yet recorded'}. Traffic: {results.traffic || 'not yet documented'}; no human or simulated result is claimed until it is measured. {experimentUrl ? <a href={experimentUrl} target="_blank" rel="noreferrer">Open this instance’s Flagsmith experiment ↗</a> : null}</p>
    <h2>Before claiming a winner</h2><ol><li>Check that both variants have exposures and that the conversion event arrives from the same visitor identities.</li><li>Check submitted decisions, accuracy and completion for both groups; report the size and origin of each cohort.</li><li>Refresh Flagsmith results, note the As of timestamp, and inspect sample ratio mismatch or excluded identities. A small sample remains inconclusive.</li></ol>
    <h2>Measurement</h2><ul><li>One stable browser identity receives one persistent random scenario and one Flagsmith variant.</li><li>Primary accuracy = unique correct primary submissions / unique primary submissions; report completion = submissions / exposed visitors separately.</li><li>Flagsmith events: correct_rollout_decision, rollout_decision_submitted, rollout_decision_submitted_&lt;scenario&gt;_&lt;choice&gt;, and rollout_decision_seconds (numeric seconds). Practice never emits these events.</li><li>Decision time starts when a scenario first appears in the current page session. Refreshing resets its timer, so interpret duration cautiously.</li></ul>
    <h2>Limitations</h2><p>Prepared scenarios are deterministic and cannot prove impact on real production incidents. Browser storage can be cleared, identities may repeat across devices, exposure without submission affects completion, and visitors are not blinded to the extra panel. Results require a meaningful sample and must distinguish human visitors from any simulated traffic.</p>
  </main>;
}
