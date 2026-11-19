/**
 * overview.js — the "Live system" tab: health, queue/latency/reliability tiles from GET /metrics,
 * the verdict mix, and the recent-submissions feed (click a row for the full verdict card).
 * Everything refreshes every 2 s by polling the public API.
 */
import { analysisPanel, loadExisting } from './analysis.js';
import { $, ago, api, badge, esc, ms, mb, renderSubmission } from './lib.js';

const VERDICT_ORDER = ['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE', 'OLE', 'IE'];

function tile(label, value, hint = '', tone = '') {
  return `<div class="tile ${tone}"><div class="tile-label">${label}</div>
    <div class="tile-value">${value}</div><div class="tile-hint">${hint}</div></div>`;
}

async function refreshHealth() {
  const el = $('#health');
  try {
    const h = await fetch('/health').then((r) => r.json());
    el.innerHTML =
      `<span class="pill ${h.db ? 'ok' : 'bad'}">Postgres ${h.db ? 'up' : 'down'}</span>` +
      `<span class="pill ${h.docker ? 'ok' : 'bad'}">Docker ${esc(h.docker ?? 'down')}</span>` +
      `<span class="pill">${esc(h.platform)}</span>`;
  } catch {
    el.innerHTML = '<span class="pill bad">API unreachable</span>';
  }
}

async function refreshMetrics() {
  const m = await api('/metrics');
  const c = m.counters ?? {};
  const pool = m.warmPool;
  const idle = pool
    ? Object.entries(pool.idle)
        .map(([k, v]) => `${k} ${v}`)
        .join(' · ')
    : 'off';
  $('#kpis').innerHTML = [
    tile('Queue depth', m.queueDepth, 'tasks waiting (SKIP LOCKED queue)'),
    tile('In flight', m.inFlight, 'claimed under a lease'),
    tile('Completed', m.completed, 'tasks finished'),
    tile('Dead-lettered', m.deadLettered, 'gave up after retries', m.deadLettered ? 'warn' : ''),
    tile('Queue wait', `${ms(m.queueWaitMs.p50)}`, `p99 ${ms(m.queueWaitMs.p99)} · last 1000`),
    tile('Judge time', `${ms(m.runLatencyMs.p50)}`, `p99 ${ms(m.runLatencyMs.p99)} · last 1000`),
    tile('Reaper requeues', c.reaper_requeued ?? 0, 'expired leases recovered'),
    tile('Fenced writes', c.stale_completions_rejected ?? 0, 'zombie-worker verdicts rejected'),
    tile('Janitor kills', m.janitorKills, 'orphan containers removed'),
    tile(
      'Analyses',
      (m.analyses?.queued ?? 0) + (m.analyses?.running ?? 0),
      `waiting/running · ${m.analyses?.done ?? 0} done · ${m.analyses?.failed ?? 0} failed`,
    ),
    tile('Warm pool', pool ? pool.warmHits : '—', `hits · idle: ${esc(idle)}`),
  ].join('');

  const total = Object.values(m.verdicts).reduce((a, b) => a + b, 0) || 1;
  const keys = [
    ...VERDICT_ORDER,
    ...Object.keys(m.verdicts).filter((k) => !VERDICT_ORDER.includes(k)),
  ];
  const present = keys.filter((k) => m.verdicts[k]);
  $('#verdict-mix').innerHTML = `<div class="stack">${present
    .map(
      (k) => `<i class="v-${k}" style="flex:${m.verdicts[k]}" title="${k}: ${m.verdicts[k]}"></i>`,
    )
    .join('')}</div><div class="legend">${present
    .map(
      (k) =>
        `<span>${badge(k)} ${m.verdicts[k]} <span class="muted">(${((m.verdicts[k] / total) * 100).toFixed(0)}%)</span></span>`,
    )
    .join('')}</div>`;
}

async function refreshFeed() {
  const list = await api('/submissions?limit=25');
  $('#feed').innerHTML = list
    .map(
      (s) => `<tr data-id="${s.id}">
        <td class="mono">#${s.id}</td><td>${badge(s.status === 'done' || s.status === 'dead' ? s.verdict : null)}</td>
        <td>${esc(s.userId)}</td><td class="mono">${esc(s.language)}</td><td>${s.problemId}</td>
        <td class="mono">${ms(s.timeMs)}</td><td class="mono">${mb(s.memoryKb)}</td>
        <td class="muted">${esc(s.status)}</td><td class="muted">${ago(s.createdAt)}</td></tr>`,
    )
    .join('');
}

export async function openSubmission(id) {
  const dlg = $('#detail');
  const body = $('#detail-body');
  body.innerHTML = '<p class="muted">Loading…</p>';
  dlg.showModal();
  const s = await api(`/submissions/${id}`);
  const problem = await api(`/problems/${s.problemId}`).catch(() => null);
  body.innerHTML = renderSubmission(s) + analysisPanel(s, problem);
  void loadExisting(s.id, body);
}

export function initOverview() {
  $('#feed').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) void openSubmission(row.dataset.id);
  });
  $('#detail-close').addEventListener('click', () => $('#detail').close());
  const tick = async () => {
    await Promise.allSettled([refreshHealth(), refreshMetrics(), refreshFeed()]);
    $('#updated').textContent = `updated ${new Date().toLocaleTimeString()}`;
  };
  void tick();
  setInterval(() => {
    if (!document.hidden) void tick();
  }, 2000);
}
