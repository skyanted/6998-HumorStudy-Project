import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(path, imports = {}) {
  const out = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, fileName: path,
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out)(name => Object.hasOwn(imports, name) ? imports[name] : require(name), mod, mod.exports);
  return mod.exports;
}
const model = load('src/lib/study-dashboard-model.ts');
const localDate = load('src/components/LocalDateTime.tsx');
const row = (id, extra = {}) => ({ id, slug: null, description: null, is_private: false,
  start_datetime_utc: '2026-11-01T12:00:00Z', end_datetime_utc: '2026-11-20T22:00:00Z',
  startedAt: null, completedAt: null, total: 6, reviewed: 0, participationKnown: true, ...extra });
const completedAt = '2026-11-12T20:42:00Z';
const studies = [
  row(1, { startedAt: '2026-11-14T12:00:00Z', reviewed: 2 }),
  row(2, { end_datetime_utc: '2026-11-12T21:10:00Z', startedAt: '2026-11-10T12:00:00Z', completedAt, reviewed: 6 }),
  row(3, { end_datetime_utc: '2026-11-13T04:59:00Z', startedAt: '2026-11-11T12:00:00Z', reviewed: 3 }),
  row(4, { end_datetime_utc: '2026-05-10T12:00:00Z' }),
  row(5, { start_datetime_utc: '2026-11-18T12:00:00Z', end_datetime_utc: '2026-11-22T12:00:00Z' }),
];
// A controlled hook state exercises the real component's tab/day/cross-view handlers.
// No live account, fake participation writes, or browser session is involved.
function dashboard(rows = studies) {
  const states = []; let cursor = 0;
  const hooks = { ...React,
    useState(initial) { const index = cursor++; if (!(index in states)) states[index] = initial; return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }]; },
    useEffect() {}, useRef: initial => ({ current: initial }),
    useTransition: () => [false, action => action()], useSyncExternalStore: () => 'America/New_York',
  };
  const { StudyDashboard } = load('src/components/StudyDashboard.tsx', {
    react: hooks, '@/lib/study-dashboard-model': model, './AccountMenu': { AccountMenu: () => null },
    './LocalDateTime': localDate, './study-dashboard.css': {},
  });
  const tree = () => { cursor = 0; return StudyDashboard({ studies: rows, error: false, progressError: false, now: '2026-11-15T18:00:00Z', displayName: 'Participant', signOutAction: async () => {} }); };
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return undefined;
    if (predicate(node)) return node;
    for (const child of React.Children.toArray(node.props?.children)) { const found = find(child, predicate); if (found) return found; }
  }
  function interact(predicate, handler) {
    const control = find(tree(), predicate);
    assert.ok(control, 'control must exist');
    control.props[handler]();
  }
  return { html: () => renderToStaticMarkup(tree()), click: predicate => interact(predicate, 'onClick'), change: predicate => interact(predicate, 'onChange') };
}
test('Past shows current term, a colored completed badge and stats link without the completion timestamp', () => {
  const app = dashboard();
  app.click(node => node.props?.id === 'tab-past');
  const html = app.html();
  assert.match(html, /2026 Fall records/);
  assert.match(html, /data-tone="completed">Completed/);
  assert.match(html, /data-tone="overdue">Ended · Incomplete/);
  assert.match(html, /href="\/study\/2"/);
  assert.doesNotMatch(html, /href="\/study\/3"/);
  assert.doesNotMatch(html, new RegExp(completedAt));
  assert.doesNotMatch(html, /Study ID: 4</);
});
test('empty Past includes its semester without an extra caption', () => {
  const app = dashboard([studies[0], studies[3]]);
  app.click(node => node.props?.id === 'tab-past');
  const html = app.html();
  assert.match(html, /No past studies for 2026 Fall/);
  assert.doesNotMatch(html, /sd-semester/);
});
test('Calendar shows due time, shared badge tones and locates the matching Past card', () => {
  const app = dashboard();
  app.click(node => node.props?.['aria-pressed'] === false && node.props['aria-label'] === 'Calendar');
  app.click(node => node.props?.['aria-label'] === '2026-11-12, 2 studies due');
  const html = app.html();
  assert.match(html, /Due on .*Thu, November 12/);
  assert.match(html, />4:10 pm<\/time>/);
  assert.match(html, />11:59 pm<\/time>/);
  assert.match(html, /data-tone="completed">Completed/);
  assert.match(html, /data-tone="overdue">Ended · Incomplete/);
  assert.doesNotMatch(html, /↗/);
  app.click(node => node.props?.className === 'glass-panel sd-day-study' && node.props.children[0].props.children[0].props.children[1] === 3);
  const progress = app.html();
  assert.match(progress, /aria-labelledby="tab-past"/);
  assert.match(progress, /sd-selected"><div class="sd-card-top"><h2>Study ID: 3<\/h2>/);
});

const studyIds = html => [...html.matchAll(/Study ID: (\d+)<\/h2>/g)].map(match => Number(match[1]));
const filterToggle = node => node.props?.className === 'sd-filter-toggle';
const filterInput = value => node => node.type === 'input' && node.props.value === value;

test('Filter supports multiple categories, counts selected options and defaults back to all', () => {
  const app = dashboard([...studies, row(6, { startedAt: '2026-11-10T12:00:00Z', completedAt, reviewed: 6 })]);
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
  app.click(filterToggle);
  const options = app.html();
  assert.match(options, /Study status filters/);
  assert.match(options, /data-tone="pending">Available to do/);
  assert.match(options, /data-tone="completed">Completed/);
  assert.match(options, /data-tone="overdue">Ended/);
  app.change(filterInput('pending'));
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.match(app.html(), /aria-label="Filter studies, 1 selected"/);
  app.change(filterInput('completed'));
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  assert.match(app.html(), /class="sd-filter-count" aria-hidden="true">2<\/span>/);
  app.change(filterInput('pending'));
  assert.deepEqual(studyIds(app.html()), [6]);
  app.change(filterInput('completed'));
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
});
test('red filter includes both expired incomplete states and tab switching clears filters', () => {
  const app = dashboard([...studies, row(7, { end_datetime_utc: '2026-11-14T22:00:00Z' })]);
  app.click(node => node.props?.id === 'tab-past');
  app.click(filterToggle);
  app.change(filterInput('overdue'));
  assert.deepEqual(studyIds(app.html()), [7, 3]);
  assert.match(app.html(), /2026 Fall records/);
  app.click(node => node.props?.id === 'tab-current');
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.doesNotMatch(app.html(), /Study status filters|class="sd-filter-count"/);
  app.click(filterToggle);
  app.change(filterInput('pending'));
  app.click(node => node.props?.id === 'tab-past');
  assert.deepEqual(studyIds(app.html()), [7, 3, 2]);
  assert.doesNotMatch(app.html(), /Study status filters|class="sd-filter-count"/);
});
test('empty filtered results offer clear filters without confusing them with an empty semester', () => {
  const app = dashboard();
  app.click(filterToggle);
  app.change(filterInput('overdue'));
  assert.match(app.html(), /No matching studies/);
  assert.doesNotMatch(app.html(), /No current studies/);
  app.click(node => node.type === 'button' && node.props.children === 'Clear filters');
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
  app.click(node => node.props?.id === 'tab-past');
  app.click(filterToggle);
  app.change(filterInput('pending'));
  assert.match(app.html(), /No matching studies for 2026 Fall/);
});
test('Calendar remains unfiltered and clears excluding filters when locating a study', () => {
  const app = dashboard();
  app.click(filterToggle);
  app.change(filterInput('pending'));
  app.click(node => node.props?.['aria-pressed'] === false && node.props['aria-label'] === 'Calendar');
  assert.doesNotMatch(app.html(), /sd-filter-toggle/);
  app.click(node => node.props?.['aria-label'] === '2026-11-12, 2 studies due');
  assert.match(app.html(), /Study 2/);
  assert.match(app.html(), /Study 3/);
  app.click(node => node.props?.className === 'glass-panel sd-day-study' && node.props.children[0].props.children[0].props.children[1] === 2);
  const html = app.html();
  assert.match(html, /aria-labelledby="tab-past"/);
  assert.match(html, /sd-selected"><div class="sd-card-top"><h2>Study ID: 2<\/h2>/);
  assert.doesNotMatch(html, /class="sd-filter-count"/);
});
