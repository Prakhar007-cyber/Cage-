/**
 * main.js — dashboard entry point: hash-based tabs (#live, #problems, #run, #lab, #proof, #board) and the
 * start-up of each tab's module. Tabs share one page so polling and SSE keep running in the
 * background while you switch between them during a demo.
 */
import { initAnalysis } from './analysis.js';
import { initBoard } from './board.js';
import { initLab } from './lab.js';
import { initOverview } from './overview.js';
import { initProblems } from './problems.js';
import { initRun } from './run.js';

function showTab() {
  const name = (location.hash || '#live').slice(1);
  for (const s of document.querySelectorAll('.tab'))
    s.classList.toggle('active', s.id === `tab-${name}`);
  for (const a of document.querySelectorAll('#tabs a'))
    a.classList.toggle('active', a.getAttribute('href') === `#${name}`);
}

window.addEventListener('hashchange', showTab);
showTab();
initOverview();
initAnalysis();
initRun();
void initProblems().catch((e) => console.error('problems', e));
void initLab().catch((e) => console.error('lab', e));
void initBoard().catch((e) => console.error('board', e));
