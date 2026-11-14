/**
 * board.js — the "Leaderboard" tab. Subscribes to GET /contests/:id/leaderboard/stream (SSE).
 * The server pushes a new board whenever a worker finalizes a verdict in that contest
 * (pg_notify → LISTEN → debounced recompute), so this page never polls.
 */
import { $, api, esc } from './lib.js';

let source = null;

function render(b) {
  const labels = b.contest.problems.map((p) => p.label);
  $('#board-head').innerHTML =
    `<tr><th>#</th><th>User</th><th>Solved</th><th>Penalty</th>${labels.map((l) => `<th>${esc(l)}</th>`).join('')}</tr>`;
  $('#board').innerHTML = b.rows.length
    ? b.rows
        .map(
          (
            r,
          ) => `<tr><td class="mono">${r.rank}</td><td>${esc(r.userId)}</td><td><b>${r.solved}</b></td>
        <td class="mono">${r.penalty}</td>${labels
          .map((l) => {
            const c = r.problems[l];
            if (!c) return '<td></td>';
            if (c.solved)
              return `<td class="cell-ac">+${c.rejected || ''}<div class="small">${c.solvedAtMin} min</div></td>`;
            return `<td class="cell-wa">−${c.rejected}</td>`;
          })
          .join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${4 + labels.length}" class="muted">No submissions yet. Submit on the Run code tab with this contest selected.</td></tr>`;
  $('#board-meta').textContent =
    `pushed ${new Date(b.generatedAt).toLocaleTimeString()} · ${b.pending} pending`;
  const flash = $('#board-live');
  flash.classList.remove('flash');
  void flash.offsetWidth;
  flash.classList.add('flash');
}

function subscribe(id) {
  source?.close();
  if (!id) return;
  $('#board-live').textContent = 'connecting…';
  source = new EventSource(`/contests/${id}/leaderboard/stream`);
  source.addEventListener('open', () => ($('#board-live').textContent = '● live (SSE)'));
  source.addEventListener('error', () => ($('#board-live').textContent = 'reconnecting…'));
  source.addEventListener('leaderboard', (e) => render(JSON.parse(e.data)));
}

export async function initBoard() {
  const contests = await api('/contests');
  const now = Date.now();
  const running = (c) =>
    new Date(c.startsAt).getTime() <= now && new Date(c.endsAt).getTime() > now;
  $('#board-contest').innerHTML = contests
    .map(
      (c) =>
        `<option value="${c.id}">#${c.id} ${esc(c.title)}${running(c) ? ' (running)' : ''}</option>`,
    )
    .join('');
  const first = contests.find(running) ?? contests[0];
  if (first) $('#board-contest').value = String(first.id);
  $('#board-contest').addEventListener('change', (e) => subscribe(e.target.value));
  subscribe(first?.id);
}
