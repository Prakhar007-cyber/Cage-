/**
 * problems.js — the "Problems" tab: the whole problem set (demo problems + the 200-problem bank)
 * with search, difficulty and tag filters. "Solve" opens the problem in the Run code tab.
 */
import { $, api, esc, isListed } from './lib.js';
import { selectProblem } from './run.js';

let all = [];

function render() {
  const q = $('#pb-search').value.trim().toLowerCase();
  const diff = $('#pb-diff').value;
  const tag = $('#pb-tag').value;
  const rows = all.filter(
    (p) =>
      (!diff || p.difficulty === diff) &&
      (!tag || p.tags.includes(tag)) &&
      (!q ||
        p.title.toLowerCase().includes(q) ||
        p.slug.includes(q) ||
        p.tags.some((t) => t.includes(q))),
  );
  $('#pb-count').textContent = `${rows.length} of ${all.length} problems`;
  $('#pb-list').innerHTML = rows
    .map(
      (p) => `<tr>
        <td class="mono">${p.id}</td>
        <td><b>${esc(p.title)}</b><div class="muted small mono">${esc(p.slug)}</div></td>
        <td>${p.difficulty ? `<span class="tag diff-${p.difficulty}">${p.difficulty}</span>` : '<span class="tag">demo</span>'}</td>
        <td>${p.tags.map((t) => `<span class="chip" data-tag="${esc(t)}">${esc(t)}</span>`).join(' ')}</td>
        <td class="mono small">${p.timeLimitMs} ms · ${p.memoryLimitMb} MB</td>
        <td><button class="ghost" data-solve="${p.id}">Solve</button></td></tr>`,
    )
    .join('');
}

export async function initProblems() {
  all = (await api('/problems')).filter(isListed);
  const tags = [...new Set(all.flatMap((p) => p.tags))].sort();
  $('#pb-tag').innerHTML =
    '<option value="">All tags</option>' + tags.map((t) => `<option>${esc(t)}</option>`).join('');
  for (const id of ['#pb-search', '#pb-diff', '#pb-tag']) $(id).addEventListener('input', render);
  $('#pb-list').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag]');
    if (chip) {
      $('#pb-tag').value = chip.dataset.tag;
      render();
    }
    const solve = e.target.closest('[data-solve]');
    if (solve) selectProblem(solve.dataset.solve);
  });
  render();
}
