'use strict';

const RESULTS_KEY = 'half-a-song.results';
const KEPT_KEY = 'half-a-song.kept';

function load() {
  try { return JSON.parse(localStorage.getItem(RESULTS_KEY)) ?? []; }
  catch { return []; }
}

const seconds = (ms) => (ms === null ? '–' : (ms / 1000).toFixed(1));

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function lines(all) {
  return all.map((r, i) => [String(i + 1), seconds(r.ms), r.choice ?? 'no choice', r.replayed ? 'yes' : 'no']);
}

function render() {
  const all = load();
  const rows = document.getElementById('rows');
  rows.textContent = '';
  for (const cells of lines(all)) {
    const tr = rows.insertRow();
    for (const text of cells) tr.insertCell().textContent = text;
  }
  const summary = document.getElementById('summary');
  summary.textContent = '';
  const add = (text) => {
    summary.appendChild(document.createElement('p')).textContent = text;
  };
  add(`Sessions: ${all.length}`);
  for (const choice of ['delete', 'keep']) {
    const times = all.filter((r) => r.choice === choice).map((r) => r.ms);
    add(`${choice}: ${times.length}` + (times.length ? ` (median ${seconds(median(times))} s)` : ''));
  }
  add(`no choice: ${all.filter((r) => !r.choice).length}`);
  add(`replayed first: ${all.filter((r) => r.replayed).length}`);
}

document.getElementById('copy').addEventListener('click', async (e) => {
  const text = [['#', 'seconds', 'choice', 'replayed'], ...lines(load())].map((c) => c.join('\t')).join('\n');
  await navigator.clipboard.writeText(text);
  e.target.textContent = 'Copied';
});
document.getElementById('forget').addEventListener('click', (e) => {
  localStorage.removeItem(KEPT_KEY);
  e.target.textContent = 'Forgotten';
});
document.getElementById('clear').addEventListener('click', () => {
  if (!confirm('Erase every result on this device?')) return;
  localStorage.removeItem(RESULTS_KEY);
  localStorage.removeItem(KEPT_KEY);
  render();
});

render();
