/**
 * analysis.js — "Beyond the verdict" panel under a judged submission.
 * Buttons call POST /submissions/:id/analyses, then poll GET /analyses/:id until done.
 * Complexity results are drawn as a log-log chart (CPU ms vs n): on log-log axes a power law is
 * a straight line whose slope is the exponent, so O(n²) visibly climbs twice as steeply as O(n).
 * The dashed part of the curve is the fitted projection up to the problem's maximum n.
 */
import { api, badge, esc } from './lib.js';

const F = {
  logn: (n) => Math.log2(Math.max(2, n)),
  n: (n) => n,
  nlogn: (n) => n * Math.log2(Math.max(2, n)),
  n2: (n) => n * n,
  n3: (n) => n * n * n,
};

export function analysisPanel(sub, problem) {
  if (sub.status !== 'done' || sub.verdict === 'CE') return '';
  const a = problem?.analysis;
  if (!a?.complexity) {
    return `<div class="analysis-none callout">
      <b>Beyond the verdict: complexity analyser &amp; counterexample finder</b>
      <p class="small">They need a problem with an input generator and a reference solution. This one has none.
      Try a demo problem: each has presets that are <b>Accepted</b> but too slow or subtly wrong.</p>
      <div class="actions">
        <button data-switch-problem="distinct" data-preset="O(n²)">Distinct values → complexity demo</button>
        <button data-switch-problem="max-subarray" data-preset="Kadane from 0">Maximum subarray → counterexample demo</button>
      </div></div>`;
  }
  const ce = a.counterexample
    ? ''
    : 'disabled title="needs a reference solution and a built-in checker"';
  return `<div class="analysis" data-sub="${sub.id}">
    <h3>Beyond the verdict <span class="muted small">hidden tests can be weak — these probe the program itself</span></h3>
    <div class="actions">
      <button class="ghost" data-analyze="complexity" data-sub="${sub.id}">Analyse complexity</button>
      <button class="ghost" data-analyze="counterexample" data-sub="${sub.id}" ${ce}>Find counterexample</button>
    </div>
    <div class="analysis-out" data-kind="complexity"></div>
    <div class="analysis-out" data-kind="counterexample"></div></div>`;
}

/** Shows analyses that already ran for this submission (used by the detail dialog). */
export async function loadExisting(subId, root) {
  const list = await api(`/submissions/${subId}/analyses`).catch(() => []);
  for (const a of list) render(a, root.querySelector(`.analysis-out[data-kind="${a.kind}"]`));
}

async function start(btn) {
  const panel = btn.closest('.analysis');
  const out = panel.querySelector(`.analysis-out[data-kind="${btn.dataset.analyze}"]`);
  btn.disabled = true;
  try {
    const { id } = await api(`/submissions/${btn.dataset.sub}/analyses`, {
      method: 'POST',
      body: JSON.stringify({ kind: btn.dataset.analyze }),
    });
    const t0 = Date.now();
    for (;;) {
      const a = await api(`/analyses/${id}`);
      render(a, out, Math.round((Date.now() - t0) / 1000));
      if (a.state === 'done' || a.state === 'failed') break;
      await new Promise((r) => setTimeout(r, 800));
    }
  } catch (e) {
    out.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}

function render(a, out, secs) {
  if (!out) return;
  if (a.state === 'queued' || a.state === 'running') {
    const what =
      a.state === 'queued'
        ? 'queued — runs when a worker is idle (judging has priority)'
        : 'running in sandboxes';
    out.innerHTML = `<p class="muted small"><span class="badge pending">…</span> ${a.kind}: ${what}${secs != null ? ` · ${secs}s` : ''}</p>`;
  } else if (a.state === 'failed') {
    out.innerHTML = `<p class="error small">${esc(a.kind)} failed: ${esc(a.error)}</p>`;
  } else {
    out.innerHTML =
      a.kind === 'complexity' ? complexityHtml(a.result) : counterexampleHtml(a.result);
  }
}

const TONE = {
  ok: 'okc',
  'too-slow': 'error',
  'slower-than-reference': 'warnc',
  inconclusive: 'muted',
};
const VERDICT_TEXT = {
  ok: 'Scales fine',
  'too-slow': 'Too slow for the maximum input',
  'slower-than-reference': 'Slower than the reference',
  inconclusive: 'Inconclusive',
};

function complexityHtml(r) {
  const s = r.submission;
  const fits = (s.fit?.fits ?? [])
    .map(
      (f) =>
        `<span class="${f.id === s.fit.best ? 'okc' : 'muted'}">${esc(f.label)} ${Number.isFinite(f.rmsRelError) ? `${(f.rmsRelError * 100).toFixed(1)}%` : '—'}</span>`,
    )
    .join(' · ');
  return `<div class="result-card">
    <div class="result-title"><b class="${TONE[r.verdict]}">${VERDICT_TEXT[r.verdict]}</b>
      <span class="muted small">${(r.durationMs / 1000).toFixed(1)} s · ${s.points.length} sizes × 3 runs</span></div>
    <p>${esc(r.summary)}</p>${chart(r)}
    ${fits ? `<p class="small muted">Fit error per class (lower is better): ${fits}</p>` : ''}</div>`;
}

function chart(r) {
  const W = 620,
    H = 260,
    L = 56,
    R = 16,
    T = 12,
    B = 34;
  const series = [r.submission, r.reference].filter(Boolean);
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return '';
  const minN = Math.min(...pts.map((p) => p.n));
  const lim = r.submission.cpuLimitMs;
  const proj = r.submission.projectedMsAtMaxN ?? 0;
  const maxT = Math.max(lim * 1.5, ...pts.map((p) => p.cpuMs), proj);
  const lx0 = Math.log10(minN),
    lx1 = Math.log10(r.maxN);
  const ly0 = 0,
    ly1 = Math.ceil(Math.log10(maxT));
  const x = (n) => L + ((Math.log10(n) - lx0) / (lx1 - lx0 || 1)) * (W - L - R);
  const y = (t) => H - B - ((Math.log10(Math.max(1, t)) - ly0) / (ly1 - ly0 || 1)) * (H - T - B);
  let g = '';
  for (let e = ly0; e <= ly1; e++) {
    const t = 10 ** e;
    g += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 1000 ? `${t / 1000} s` : `${t} ms`}</text>`;
  }
  for (let e = Math.ceil(lx0); e <= Math.floor(lx1); e++) {
    g += `<text x="${x(10 ** e)}" y="${H - B + 16}" text-anchor="middle">${(10 ** e).toLocaleString('en-US')}</text>`;
  }
  g += `<line x1="${L}" x2="${W - R}" y1="${y(lim)}" y2="${y(lim)}" class="limit"/><text x="${L + 6}" y="${y(lim) - 5}" text-anchor="start" class="limit-label">CPU limit ${lim} ms</text>`;
  series.forEach((s, i) => {
    const cls = i === 0 ? 'sub' : 'ref';
    const best = s.fit?.fits?.find((f) => f.id === s.fit.best);
    if (best && F[best.id]) {
      const lastN = s.points.at(-1).n;
      const curve = (from, to) =>
        Array.from({ length: 25 }, (_, k) => from * (to / from) ** (k / 24))
          .map(
            (n) =>
              `${x(n).toFixed(1)},${y(best.constantMs + best.coefficient * F[best.id](n)).toFixed(1)}`,
          )
          .join(' ');
      g += `<polyline points="${curve(minN, lastN)}" class="fit ${cls}"/>`;
      if (lastN < r.maxN)
        g += `<polyline points="${curve(lastN, r.maxN)}" class="fit proj ${cls}"/>`;
    }
    g += s.points
      .map(
        (p) =>
          `<circle cx="${x(p.n)}" cy="${y(p.cpuMs)}" r="3.5" class="pt ${cls}"><title>n=${p.n.toLocaleString('en-US')}: ${p.cpuMs} ms</title></circle>`,
      )
      .join('');
  });
  const legend = `<div class="legend small"><span><i class="sw sub"></i>your program (${esc(r.submission.band)})</span>${r.reference ? `<span><i class="sw ref"></i>reference (${esc(r.reference.band)})</span>` : ''}<span class="muted">dashed = projection to n = ${r.maxN.toLocaleString('en-US')}</span></div>`;
  return `<svg class="cchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="CPU time versus input size, log-log">${g}
    <text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">input size n (log scale)</text></svg>${legend}`;
}

function counterexampleHtml(r) {
  if (!r.found) {
    return `<div class="result-card"><div class="result-title"><b class="okc">No counterexample found</b>
      <span class="muted small">${(r.durationMs / 1000).toFixed(1)} s</span></div><p>${esc(r.summary)}</p></div>`;
  }
  const f = r.failure;
  return `<div class="result-card">
    <div class="result-title">${badge(f.kind)} <b>Smallest failing input found</b>
      <span class="muted small">${(r.durationMs / 1000).toFixed(1)} s</span></div>
    <p>${esc(r.summary)}</p>
    <div class="cex"><div><div class="small muted">Input</div><pre>${esc(f.input)}</pre></div>
      <div><div class="small muted">Reference output</div><pre>${esc(f.expected)}</pre></div>
      <div><div class="small muted">Your output</div><pre>${esc(f.got) || '<span class="muted">(nothing)</span>'}</pre></div></div>
    ${f.stderr ? `<details><summary>stderr</summary><pre>${esc(f.stderr)}</pre></details>` : ''}
    <p class="small muted">Generator case n=${f.n}, values within ±${f.maxv.toLocaleString('en-US')}, seed ${f.seed} · ${r.phase1Tests} search + ${r.phase2Tests} shrink tests${r.skipped ? ` · ${r.skipped} skipped (reference failed)` : ''}</p></div>`;
}

export function initAnalysis() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-analyze]');
    if (btn && !btn.disabled) void start(btn);
  });
}
