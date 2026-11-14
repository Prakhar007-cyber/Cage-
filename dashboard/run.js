/**
 * run.js — the "Run code" tab. Submits through the public POST /submissions endpoint (with an
 * Idempotency-Key and X-User-Id, exactly like any client), then polls GET /submissions/:id and
 * renders the verdict card. Presets demonstrate every verdict on the seeded "A + B" problem.
 * "Retry same key" re-sends the identical request to show idempotency (HTTP 200, same id).
 */
import { $, api, esc, follow, renderSubmission } from './lib.js';

const PRESETS = {
  python: {
    'AC — correct': 'a, b = map(int, input().split())\nprint(a + b)\n',
    'WA — wrong formula': 'a, b = map(int, input().split())\nprint(a * b)\n',
    'TLE — infinite loop': 'while True:\n    pass\n',
    'MLE — 400 MB buffer': 'x = bytearray(400 * 1024 * 1024)\nprint(len(x))\n',
    'RE — exception': 'raise ValueError("boom")\n',
    'OLE — output flood': 'while True:\n    print("spam " * 20)\n',
  },
  cpp: {
    'AC — correct':
      '#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b << "\\n";\n}\n',
    'WA — off by one':
      '#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b + 1 << "\\n";\n}\n',
    'TLE — infinite loop': 'int main() {\n  volatile unsigned long x = 0;\n  for (;;) x++;\n}\n',
    'MLE — 400 MB vector':
      '#include <vector>\n#include <cstdio>\nint main() {\n  std::vector<char> v(400u << 20, 1);\n  printf("%d", v[12345]);\n}\n',
    'RE — null pointer': 'int main() {\n  volatile int *p = nullptr;\n  *p = 1;\n}\n',
    'CE — syntax error': 'int main() { this is not c++ }\n',
  },
  javascript: {
    'AC — correct':
      'const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(/\\s+/).map(Number);\nconsole.log(a + b);\n',
    'WA — constant': 'console.log(42);\n',
    'TLE — infinite loop': 'for (;;) {}\n',
    'MLE — growing array': 'const a = [];\nfor (;;) a.push(new Array(1e6).fill(7));\n',
    'RE — throw': 'throw new Error("boom");\n',
  },
};

let lastRequest = null;

function fillPresets() {
  const lang = $('#lang').value;
  $('#preset').innerHTML = Object.keys(PRESETS[lang])
    .map((k) => `<option>${esc(k)}</option>`)
    .join('');
  $('#source').value = Object.values(PRESETS[lang])[0];
}

async function loadSelectors() {
  const [problems, contests] = await Promise.all([api('/problems'), api('/contests')]);
  const sorted = [...problems].sort((a, b) => (a.slug === 'sum' ? -1 : b.slug === 'sum' ? 1 : 0));
  $('#problem').innerHTML = sorted
    .map(
      (p) =>
        `<option value="${p.id}">#${p.id} ${esc(p.title)} (${p.timeLimitMs} ms, ${p.memoryLimitMb} MB)</option>`,
    )
    .join('');
  const now = Date.now();
  $('#contest').innerHTML =
    '<option value="">— none —</option>' +
    contests
      .filter((c) => new Date(c.startsAt).getTime() <= now && new Date(c.endsAt).getTime() > now)
      .map((c) => `<option value="${c.id}">#${c.id} ${esc(c.title)}</option>`)
      .join('');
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
    await follow(r.body.id, (s) => (out.innerHTML = renderSubmission(s)));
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

export function initRun() {
  $('#lang').addEventListener('change', fillPresets);
  $('#preset').addEventListener('change', () => {
    $('#source').value = PRESETS[$('#lang').value][$('#preset').value];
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
  fillPresets();
  void loadSelectors();
}
