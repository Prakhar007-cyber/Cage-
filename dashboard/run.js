/**
 * run.js — the "Run code" tab. Submits through the public POST /submissions endpoint (with an
 * Idempotency-Key and X-User-Id, exactly like any client), then polls GET /submissions/:id and
 * renders the verdict card plus the analysis panel. Presets (presets.js) show every verdict on
 * "A + B", and accepted-but-flawed solutions for the analyser demo problems.
 * "Retry same key" re-sends the identical request to show idempotency (HTTP 200, same id).
 */
import { analysisPanel } from './analysis.js';
import { $, api, esc, follow, isListed, renderSubmission } from './lib.js';
import { FEATURED, presetsFor } from './presets.js';

let lastRequest = null;
let problems = [];

const currentProblem = () => problems.find((p) => String(p.id) === $('#problem').value);
const currentPresets = () => presetsFor(currentProblem()?.slug, $('#lang').value);

function fillPresets() {
  const presets = currentPresets();
  $('#preset').innerHTML = Object.keys(presets)
    .map((k) => `<option>${esc(k)}</option>`)
    .join('');
  $('#source').value = Object.values(presets)[0] ?? '';
  renderStatement();
}

/** Statement card above the editor: what to solve, limits, and the editorial button. */
function renderStatement() {
  const p = currentProblem();
  if (!p) return;
  const diff = p.difficulty
    ? `<span class="tag diff-${p.difficulty}">${p.difficulty}</span>`
    : '<span class="tag">demo</span>';
  $('#statement').innerHTML = `<div class="statement-head"><h3>#${p.id} ${esc(p.title)}</h3> ${diff}
      ${p.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join(' ')}
      <span class="muted small right">${p.timeLimitMs} ms · ${p.memoryLimitMb} MB (×language multiplier)</span>
      ${p.hasEditorial ? '<button class="ghost" id="load-editorial">Load editorial (Python)</button>' : ''}</div>
    <pre class="statement-text">${esc(p.statement || 'No statement.')}</pre>`;
}

async function loadEditorial() {
  const p = currentProblem();
  try {
    const e = await api(`/problems/${p.id}/editorial`);
    $('#lang').value = e.language;
    fillPresets();
    $('#source').value = e.source;
    $('#run-log').textContent =
      `Loaded the editorial for #${p.id}. Submit it: it should be Accepted.`;
  } catch (err) {
    $('#run-log').textContent = err.message;
  }
}

/** Opens a problem in this tab (used by the Problems tab). */
export function selectProblem(id) {
  location.hash = '#run';
  $('#problem').value = String(id);
  fillPresets();
  $('#run-result').innerHTML =
    '<p class="muted">Write a solution (or load the editorial) and press Submit.</p>';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadSelectors() {
  const [list, contests, languages] = await Promise.all([
    api('/problems'),
    api('/contests'),
    api('/languages'),
  ]);
  // Languages come from the server (src/languages.ts), so a new language needs no UI change.
  $('#lang').innerHTML = languages
    .map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`)
    .join('');
  $('#lang').value = 'python';
  const order = (p) => (FEATURED.includes(p.slug) ? FEATURED.indexOf(p.slug) : 99);
  problems = list.filter(isListed).sort((a, b) => order(a) - order(b) || a.id - b.id);
  $('#problem').innerHTML = problems
    .map(
      (p) =>
        `<option value="${p.id}">#${p.id} ${esc(p.title)} (${p.timeLimitMs} ms, ${p.memoryLimitMb} MB)${p.analysis?.complexity ? ' · analysable' : ''}</option>`,
    )
    .join('');
  const now = Date.now();
  $('#contest').innerHTML =
    '<option value="">— none —</option>' +
    contests
      .filter((c) => new Date(c.startsAt).getTime() <= now && new Date(c.endsAt).getTime() > now)
      .map((c) => `<option value="${c.id}">#${c.id} ${esc(c.title)}</option>`)
      .join('');
  fillPresets();
}

async function send(req) {
  const res = await fetch('/submissions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-User-Id': req.user,
      'Idempotency-Key': req.key,
    },
    body: JSON.stringify(req.body),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return { http: res.status, body };
}

function buildRequest() {
  const contestId = $('#contest').value;
  return {
    user: $('#user').value.trim() || 'interviewer',
    key: crypto.randomUUID(),
    body: {
      problemId: Number($('#problem').value),
      language: $('#lang').value,
      source: $('#source').value,
      ...(contestId ? { contestId: Number(contestId) } : {}),
    },
  };
}

async function submit() {
  const out = $('#run-result');
  const btn = $('#submit');
  btn.disabled = true;
  try {
    lastRequest = buildRequest();
    const r = await send(lastRequest);
    $('#run-log').textContent =
      `POST /submissions → HTTP ${r.http} ${JSON.stringify(r.body)}  (Idempotency-Key ${lastRequest.key.slice(0, 8)}…)`;
    $('#retry').disabled = false;
    const problem = currentProblem();
    const final = await follow(r.body.id, (s) => (out.innerHTML = renderSubmission(s)));
    if (final) out.insertAdjacentHTML('beforeend', analysisPanel(final, problem));
  } catch (e) {
    out.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}

async function retrySameKey() {
  if (!lastRequest) return;
  try {
    const r = await send(lastRequest);
    $('#run-log').textContent =
      `Retried with the SAME Idempotency-Key → HTTP ${r.http} ${JSON.stringify(r.body)}  (no duplicate submission created)`;
  } catch (e) {
    $('#run-log').textContent = e.message;
  }
}

async function burst() {
  const n = 8;
  $('#run-log').textContent =
    `Submitting ${n} copies to load the queue — watch "Queue depth" on the Live system tab…`;
  const results = await Promise.allSettled(Array.from({ length: n }, () => send(buildRequest())));
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  const err = results.find((r) => r.status === 'rejected');
  $('#run-log').textContent =
    `Burst: ${ok}/${n} accepted${err ? ` · first rejection: ${err.reason.message}` : ''}`;
}

/** Callout buttons ("try a demo problem"): switch problem + preset and go to the editor. */
function switchToDemo(btn) {
  const p = problems.find((x) => x.slug === btn.dataset.switchProblem);
  if (!p) return;
  if ($('#detail').open) $('#detail').close();
  location.hash = '#run';
  $('#problem').value = String(p.id);
  if (!['python', 'cpp', 'java', 'go', 'rust'].includes($('#lang').value))
    $('#lang').value = 'python';
  fillPresets();
  const key = Object.keys(currentPresets()).find((k) => k.includes(btn.dataset.preset));
  if (key) {
    $('#preset').value = key;
    $('#source').value = currentPresets()[key];
  }
  $('#run-result').innerHTML =
    '<p class="muted">Demo problem selected. Press <b>Submit</b>: it will be <b>Accepted</b>. Then use the buttons that appear under the verdict.</p>';
  $('#problem').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export function initRun() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-switch-problem]');
    if (btn) switchToDemo(btn);
    if (e.target.closest('#load-editorial')) void loadEditorial();
  });
  $('#lang').addEventListener('change', fillPresets);
  $('#problem').addEventListener('change', fillPresets);
  $('#preset').addEventListener('change', () => {
    $('#source').value = currentPresets()[$('#preset').value] ?? '';
  });
  $('#source').addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end');
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
  });
  $('#submit').addEventListener('click', () => void submit());
  $('#retry').addEventListener('click', () => void retrySameKey());
  $('#burst').addEventListener('click', () => void burst());
  void loadSelectors();
}
