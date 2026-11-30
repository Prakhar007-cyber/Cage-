/**
 * lib.js — shared helpers for the dashboard: a fetch wrapper for the Cage API, HTML escaping
 * (all user-controlled text — source, stderr, user ids — goes through esc() before innerHTML),
 * verdict badges, and the submission-detail renderer used by several tabs.
 */
export const $ = (sel, root = document) => root.querySelector(sel);

export function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body;
}

export const VERDICT_NAMES = {
  AC: 'Accepted',
  WA: 'Wrong Answer',
  TLE: 'Time Limit',
  MLE: 'Memory Limit',
  RE: 'Runtime Error',
  CE: 'Compile Error',
  OLE: 'Output Limit',
  IE: 'Internal Error',
};

export function badge(v, big = false) {
  if (!v) return `<span class="badge pending${big ? ' big' : ''}">…</span>`;
  const cls =
    String(v)
      .split(':')[0]
      .replace(/[^A-Z]/g, '') || 'IE';
  return `<span class="badge v-${cls}${big ? ' big' : ''}" title="${esc(VERDICT_NAMES[v] ?? v)}">${esc(v)}</span>`;
}

export const ms = (x) => (x == null ? '—' : x >= 10_000 ? `${(x / 1000).toFixed(1)} s` : `${x} ms`);
export const mb = (kb) => (kb == null ? '—' : `${(kb / 1024).toFixed(1)} MB`);
export const ago = (iso) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60
    ? `${s}s ago`
    : s < 3600
      ? `${Math.floor(s / 60)}m ago`
      : `${Math.floor(s / 3600)}h ago`;
};

/** Full verdict card: summary, plain-English explanation, per-test CPU/memory bars. */
export function renderSubmission(s) {
  const m = s.meta ?? {};
  const done = s.status === 'done' || s.status === 'dead';
  const tests = (s.results ?? [])
    .map((t, i) => {
      const text = s.explanation?.tests?.[i]?.text ?? '';
      const cpuPct = m.cpuLimitMs ? Math.min(100, (t.cpuMs / m.cpuLimitMs) * 100) : 0;
      const memPct = m.memoryLimitMb
        ? Math.min(100, (t.memoryKb / 1024 / m.memoryLimitMb) * 100)
        : 0;
      const samples = t.detail?.cpuSamples
        ? `<div class="muted small">borderline re-run, CPU samples: ${t.detail.cpuSamples.map((x) => `${x} ms`).join(', ')} → median</div>`
        : '';
      const stderr = t.detail?.stderr
        ? `<details><summary>stderr</summary><pre>${esc(t.detail.stderr)}</pre></details>`
        : '';
      return `<div class="test">
        <div class="test-head">#${t.ord} ${badge(t.verdict)} <span class="muted small">${esc(text)}</span></div>
        <div class="bars">
          <div class="bar-label">CPU ${ms(t.cpuMs)}</div><div class="bar"><i style="width:${cpuPct}%" class="${cpuPct >= 100 ? 'over' : ''}"></i></div>
          <div class="bar-label">MEM ${mb(t.memoryKb)}</div><div class="bar"><i style="width:${memPct}%" class="${memPct >= 100 ? 'over' : ''}"></i></div>
        </div>${samples}${stderr}</div>`;
    })
    .join('');
  const compile = s.compileOutput
    ? `<details open><summary>compiler output</summary><pre>${esc(s.compileOutput)}</pre></details>`
    : '';
  const facts = [
    ['Status', esc(s.status)],
    ['Language', esc(s.language)],
    [
      'CPU limit',
      m.cpuLimitMs
        ? `${m.cpuLimitMs} ms <span class="muted">(×${m.machineMultiplier} calibration)</span>`
        : '—',
    ],
    ['Memory limit', m.memoryLimitMb ? `${m.memoryLimitMb} MB` : '—'],
    [
      'Container',
      m.warmStart === undefined ? '—' : m.warmStart ? 'warm pool (single-use)' : 'cold start',
    ],
    ['Compile', m.compileMs != null ? `${m.compileMs} ms CPU` : '—'],
    ['Borderline re-runs', m.borderlineReruns ?? '—'],
    ['User', esc(s.userId)],
  ]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('');
  return `<div class="verdict-head">${badge(done ? s.verdict : null, true)}
      <div><div class="verdict-title">${done ? esc(VERDICT_NAMES[s.verdict] ?? s.verdict) : `Judging… (${esc(s.status)})`}</div>
      <div class="muted">${esc(s.explanation?.summary ?? '')}</div></div>
      <span class="muted small right">submission #${s.id}</span></div>
    <dl class="facts">${facts}</dl>${compile}<div class="tests">${tests}</div>`;
}

/** Polls a submission until it is terminal, calling onUpdate on every change. */
export async function follow(id, onUpdate) {
  for (let i = 0; i < 600; i++) {
    const s = await api(`/submissions/${id}`);
    onUpdate(s);
    if (s.status === 'done' || s.status === 'dead') return s;
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** Demo problems from `cage seed`; everything else listed must come from the bank (has a difficulty). */
const DEMO = ['sum', 'average', 'spin', 'distinct', 'max-subarray'];
/** Hides fixtures that integration tests create in a shared dev database. */
export const isListed = (p) => Boolean(p.difficulty) || DEMO.includes(p.slug);
