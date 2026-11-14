/**
 * lab.js — the "Attack lab" and "Proof" tabs.
 * Attack lab: every program in attacks/manifest.json as a card. "Run" calls the dashboard's
 * POST /dashboard/api/attacks/:name/run, which judges it inside the hardened sandbox exactly like
 * `cage attack` and then checks host health. "Run all" goes through them one by one.
 * Proof: the measured-results table and the ablation matrix, read from the generated docs.
 */
import { $, api, badge, esc } from './lib.js';

let attacks = [];
let runningAll = false;

/** Minimal inline markdown for doc table cells: **bold**, `code`, [text](link) → text, <br>. */
function md(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '$1')
    .replace(/&lt;br&gt;/g, '<br>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>');
}

function card(a) {
  return `<div class="attack" id="atk-${esc(a.name)}">
    <div class="attack-head"><span class="mono">${esc(a.name)}</span><span class="lang">${esc(a.language)}</span></div>
    <div class="attack-desc">${esc(a.description)}</div>
    <div class="small muted">safe outcome: ${a.expect.map((e) => `<code>${esc(e)}</code>`).join(' / ')}${a.proves ? ` · proves <b>${esc(a.proves)}</b>` : ''}</div>
    <div class="attack-result small"></div>
    <div class="attack-actions"><button class="ghost" data-src="${esc(a.name)}">Source</button>
      <button data-run="${esc(a.name)}">Run in sandbox</button></div></div>`;
}

function renderRow(row) {
  const el = $(`#atk-${CSS.escape(row.name)}`);
  if (!el) return;
  el.classList.remove('running');
  el.classList.toggle('pass', row.pass && row.hostHealthy);
  el.classList.toggle('fail', !(row.pass && row.hostHealthy));
  $('.attack-result', el).innerHTML =
    `${row.escaped ? '<b class="error">ESCAPED</b>' : row.pass ? '<b class="okc">CONTAINED</b>' : '<b class="error">UNEXPECTED</b>'}
    → ${badge(row.actual)} in ${(row.ms / 1000).toFixed(1)} s · host ${row.hostHealthy ? '<span class="okc">healthy</span>' : '<b class="error">CHECK FAILED</b>'}
    ${row.detail ? `<div class="evidence mono">${esc(row.detail)}</div>` : ''}`;
}

async function runOne(name) {
  const el = $(`#atk-${CSS.escape(name)}`);
  el.classList.add('running');
  $('.attack-result', el).innerHTML = '<span class="muted">running inside the sandbox…</span>';
  try {
    const row = await api(`/dashboard/api/attacks/${encodeURIComponent(name)}/run`, {
      method: 'POST',
    });
    renderRow(row);
    return row;
  } catch (e) {
    el.classList.remove('running');
    $('.attack-result', el).innerHTML = `<span class="error">${esc(e.message)}</span>`;
    return null;
  }
}

async function runAll() {
  if (runningAll) return;
  runningAll = true;
  $('#run-all').disabled = true;
  let pass = 0;
  let done = 0;
  for (const a of attacks) {
    $('#lab-score').textContent = `running ${done + 1}/${attacks.length}: ${a.name}…`;
    const row = await runOne(a.name);
    done++;
    if (row?.pass && row.hostHealthy) pass++;
    $('#lab-score').textContent = `${pass}/${done} contained so far`;
  }
  $('#lab-score').innerHTML =
    `<b>${pass}/${attacks.length}</b> attacks contained, host checked after each`;
  $('#run-all').disabled = false;
  runningAll = false;
}

async function showSource(name) {
  const { source } = await api(`/dashboard/api/attacks/${encodeURIComponent(name)}`);
  $('#detail-body').innerHTML =
    `<h3 class="mono">attacks/${esc(name)}</h3><pre class="code">${esc(source)}</pre>`;
  $('#detail').showModal();
}

function renderProof(p) {
  $('#measured').innerHTML = p.measured
    .map(([k, v]) => `<tr><th>${md(k)}</th><td>${md(v)}</td></tr>`)
    .join('');
  $('#ablation-meta').textContent =
    p.ablation.generated ?? 'not generated yet: run `npx cage ablate`';
  $('#ablation').innerHTML = p.ablation.rows
    .map(([setting, escapes, verdict, other, time]) => {
      const proven = verdict.startsWith('proven');
      return `<tr class="${proven ? 'proven' : 'dind'}"><td>${md(setting)}</td><td>${md(escapes)}</td>
        <td><span class="tag ${proven ? 'tag-ok' : 'tag-mid'}">${md(verdict)}</span></td>
        <td class="small muted">${md(other)}</td><td class="mono">${md(time)}</td></tr>`;
    })
    .join('');
  const proven = p.ablation.rows.filter((r) => r[2].startsWith('proven')).length;
  $('#ablation-score').textContent = p.ablation.rows.length
    ? `${proven} of ${p.ablation.rows.length} hardening settings proven necessary`
    : '';
}

export async function initLab() {
  const p = await api('/dashboard/api/proof');
  attacks = p.attacks;
  $('#attack-grid').innerHTML = attacks.map(card).join('');
  $('#lab-score').textContent = `${attacks.length} attack programs ready`;
  $('#attack-grid').addEventListener('click', (e) => {
    const run = e.target.closest('[data-run]');
    const src = e.target.closest('[data-src]');
    if (run && !runningAll) void runOne(run.dataset.run);
    if (src) void showSource(src.dataset.src);
  });
  $('#run-all').addEventListener('click', () => void runAll());
  renderProof(p);
}
