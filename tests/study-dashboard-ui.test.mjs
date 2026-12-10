import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(path, imports = {}, scope = {}) {
  const out = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, fileName: path,
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', ...Object.keys(scope), out)(name => Object.hasOwn(imports, name) ? imports[name] : require(name), mod, mod.exports, ...Object.values(scope));
  return mod.exports;
}
const model = load('src/lib/study-dashboard-model.ts');
const datePreview = load('src/components/StudyDatePreview.tsx', { '@/lib/study-dashboard-model': model });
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
    './StudyDatePreview': datePreview, './study-dashboard.css': {},
  });
  const tree = () => { cursor = 0; return StudyDashboard({ studies: rows, error: false, progressError: false, now: '2026-11-15T18:00:00Z', displayName: 'Participant', signOutAction: async () => {} }); };
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return undefined;
    if (predicate(node)) return node;
    for (const child of React.Children.toArray(node.props?.children)) { const found = find(child, predicate); if (found) return found; }
  }
  function interact(predicate, handler, ...args) {
    const control = find(tree(), predicate);
    assert.ok(control, 'control must exist');
    control.props[handler](...args);
  }
  return { html: () => renderToStaticMarkup(tree()), click: predicate => interact(predicate, 'onClick'), change: predicate => interact(predicate, 'onChange'), navigateDate: day => interact(node => node.type === datePreview.StudyDatePreview, 'onNavigate', day) };
}
test('Past shows current term, a colored completed badge and stats link without the completion timestamp', () => {
  const app = dashboard();
  app.click(node => node.props?.id === 'tab-past');
  const html = app.html();
  assert.match(html, /2026 Fall records/);
  assert.match(html, /data-tone="completed">Completed/);
  assert.match(html, /data-tone="overdue">Ended/);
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
  assert.match(html, /sd-due-label">Due<\/span> on Thu, November 12/);
  assert.match(html, /<small><time[^>]*>4:10 pm<\/time>/);
  assert.match(html, /<small><time[^>]*>11:59 pm<\/time>/);
  assert.match(html, /data-tone="completed">Completed/);
  assert.match(html, /data-tone="overdue">Ended/);
  assert.doesNotMatch(html, /↗/);
  app.click(node => node.props?.className === 'glass-panel sd-day-study' && node.props.children[0].props.children[0].props.children[1] === 3);
  const progress = app.html();
  assert.match(progress, /aria-labelledby="tab-past"/);
  assert.match(progress, /sd-selected"><div class="sd-card-top"><h2>Study ID: 3<\/h2>/);
});

const studyIds = html => [...html.matchAll(/Study ID: (\d+)<\/h2>/g)].map(match => Number(match[1]));
const filterToggle = node => node.props?.className === 'sd-filter-toggle';
const filterInput = value => node => node.type === 'input' && node.props.value === value;

test('Filter names match card statuses and selections form a union', () => {
  const app = dashboard([...studies, row(6, { startedAt: '2026-11-10T12:00:00Z', completedAt, reviewed: 6 })]);
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
  app.click(filterToggle);
  const options = app.html();
  for (const label of ['Available', 'Upcoming', 'Completed', 'Ended']) {
    assert.ok(options.includes(`value="${label}"`));
    assert.ok(options.includes(`data-tone="${model.studyStatusTone(label)}">${label}</span>`));
  }
  assert.doesNotMatch(options, /Available to do|value="Status unavailable"/);
  app.change(filterInput('Available'));
  assert.deepEqual(studyIds(app.html()), [1]);
  assert.match(app.html(), /aria-label="Filter studies, 1 selected"/);
  app.change(filterInput('Upcoming'));
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.match(app.html(), /class="sd-filter-count" aria-hidden="true">2<\/span>/);
  app.change(filterInput('Completed'));
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  app.change(filterInput('Available'));
  app.change(filterInput('Upcoming'));
  assert.deepEqual(studyIds(app.html()), [6]);
  assert.doesNotMatch(app.html(), /class="sd-group-title"/);
  app.change(filterInput('Completed'));
  assert.deepEqual(studyIds(app.html()), [1, 6, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
});
test('Ended combines both expired unfinished states and tab switching clears filters', () => {
  const app = dashboard([...studies, row(7, { end_datetime_utc: '2026-11-14T22:00:00Z' })]);
  app.click(node => node.props?.id === 'tab-past');
  app.click(filterToggle);
  app.change(filterInput('Ended'));
  assert.deepEqual(studyIds(app.html()), [7, 3]);
  assert.match(app.html(), /2026 Fall records/);
  app.click(node => node.props?.id === 'tab-current');
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.doesNotMatch(app.html(), /Study status filters|class="sd-filter-count"/);
  app.click(filterToggle);
  app.change(filterInput('Available'));
  app.click(node => node.props?.id === 'tab-past');
  assert.deepEqual(studyIds(app.html()), [7, 3, 2]);
  assert.doesNotMatch(app.html(), /Study status filters|class="sd-filter-count"/);
});
test('Current places Upcoming below other cards and retains deadline order within each group', () => {
  const app = dashboard([
    row(11, { start_datetime_utc: '2026-11-17T12:00:00Z', end_datetime_utc: '2026-11-19T12:00:00Z' }),
    row(10, { end_datetime_utc: '2026-11-23T12:00:00Z' }),
    studies[4], studies[0],
  ]);
  const html = app.html();
  assert.deepEqual(studyIds(html), [1, 10, 11, 5]);
  assert.equal((html.match(/class="sd-group-title">Upcoming/g) ?? []).length, 1);
  assert.ok(html.indexOf('Study ID: 10') < html.indexOf('class="sd-group-title"'));
  assert.ok(html.indexOf('class="sd-group-title"') < html.indexOf('Study ID: 11'));
  app.click(filterToggle);
  app.change(filterInput('Upcoming'));
  assert.deepEqual(studyIds(app.html()), [11, 5]);
  assert.match(app.html(), /class="sd-group-title">Upcoming/);
  assert.doesNotMatch(app.html(), /No current studies/);
  app.click(node => node.props?.id === 'tab-past');
  assert.doesNotMatch(app.html(), /class="sd-group-title"/);
});
test('empty filtered results offer clear filters without confusing them with an empty semester', () => {
  const app = dashboard();
  app.click(filterToggle);
  app.change(filterInput('Ended'));
  assert.match(app.html(), /No matching studies/);
  assert.doesNotMatch(app.html(), /No current studies/);
  app.click(node => node.type === 'button' && node.props.children === 'Clear filters');
  assert.deepEqual(studyIds(app.html()), [1, 5]);
  assert.doesNotMatch(app.html(), /class="sd-filter-count"/);
  app.click(node => node.props?.id === 'tab-past');
  app.click(filterToggle);
  app.change(filterInput('Available'));
  assert.match(app.html(), /No matching studies for 2026 Fall/);
});
test('Calendar remains unfiltered and clears excluding filters when locating a study', () => {
  const app = dashboard();
  app.click(filterToggle);
  app.change(filterInput('Available'));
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


test('calendar navigation crosses years in both directions and Today restores the current month', () => {
  const app = dashboard();
  app.click(node => node.props?.['aria-label'] === 'Calendar');
  app.click(node => node.props?.['aria-label'] === 'Next month');
  assert.match(app.html(), /December/);
  app.click(node => node.props?.['aria-label'] === 'Next month');
  let html = app.html();
  assert.match(html, /sd-year">2027/);
  assert.match(html, /January/);
  assert.match(html, /data-direction="next"/);
  app.click(node => node.props?.['aria-label'] === 'Previous month');
  html = app.html();
  assert.match(html, /sd-year">2026/);
  assert.match(html, /December/);
  assert.match(html, /data-direction="previous"/);
  app.click(node => node.type === 'button' && node.props.children === 'Today');
  html = app.html();
  assert.match(html, /November/);
  assert.match(html, /aria-current="date" aria-pressed="true" aria-label="2026-11-15"/);
});

test('date preview has deterministic initial markup and preserves the original timestamp', () => {
  const { StudyDatePreview } = datePreview;
  const html = renderToStaticMarkup(React.createElement(StudyDatePreview, { today: '2026-12-03', startValue: null, endValue: '2027-01-01T02:30:00Z', onNavigate: () => {} }));
  assert.match(html, /End: 2027-01-01, 02:30 UTC. Open calendar/);
  assert.match(html, /dateTime="2027-01-01T02:30:00Z"/);
  assert.match(html, /data-endpoint="Start" disabled=""/);
  assert.match(html, /No start date/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /role="tooltip"/);
});


test('hydrated study dates use 24-hour local time including midnight and noon', () => {
  const { StudyDatePreview } = load('src/components/StudyDatePreview.tsx', {
    react: { ...React, useSyncExternalStore: () => true }, '@/lib/study-dashboard-model': model,
  }, {
    Intl: { DateTimeFormat: function(locales, options) { return new Intl.DateTimeFormat(locales, { timeZone: 'America/New_York', ...options }); } },
  });
  for (const [startValue, endValue, startTime, endTime] of [
    ['2026-12-06T05:00:00Z', '2026-12-07T04:59:00Z', '00:00', '23:59'],
    ['2026-12-06T14:05:00Z', '2026-12-06T17:00:00Z', '09:05', '12:00'],
  ]) {
    const html = renderToStaticMarkup(React.createElement(StudyDatePreview, {
      startValue, endValue, today: '2026-12-06', onNavigate() {},
    }));
    assert.ok(html.includes(`${startTime} EST`));
    assert.ok(html.includes(`${endTime} EST`));
    assert.doesNotMatch(html, /\b(?:AM|PM)\b|24:00/i);
  }
});

test('clicking either study date opens its exact day in Calendar', () => {
  for (const day of ['2026-11-01', '2026-11-20']) {
    const app = dashboard([studies[0]]);
    app.navigateDate(day);
    const html = app.html();
    assert.match(html, /aria-label="Study calendar"/);
    assert.ok(html.includes(`aria-pressed="true" aria-label="${day}`));
  }
});

test('preview shows a complete month, at most one extra week, and clipped bands for long ranges', () => {
  const { dateRangeLayout } = datePreview;
  const one = dateRangeLayout('2026-12-01', '2026-12-04', '2026-12-05');
  assert.equal(one.rows, 5);
  assert.equal(one.days.length, 35);
  assert.equal(one.bands.length, 1);
  assert.ok(one.days.some(day => day.day === '2026-12-31'));
  const screenshot = dateRangeLayout('2026-12-28', '2027-01-02', '2026-12-06');
  assert.equal(screenshot.title, 'Dec 2026');
  assert.equal(screenshot.rows, 5);
  assert.equal(screenshot.bands.length, 1);
  assert.equal(screenshot.days.find(day => day.day === '2026-12-28').outside, false);
  assert.equal(screenshot.days.find(day => day.day === '2027-01-02').outside, true);
  const cross = dateRangeLayout('2026-12-28', '2027-01-10', '2026-12-05');
  assert.equal(cross.rows, 6);
  assert.equal(cross.title, 'Dec 2026');
  assert.equal(cross.bands.length, 2);
  assert.equal(cross.bands[0].x + cross.bands[0].width, 224);
  assert.equal(cross.bands[1].x, 0);
  assert.equal(cross.days.find(day => day.day === '2027-01-10').outside, true);
  assert.equal(cross.days.find(day => day.day === '2026-12-28').outside, false);
  const previousWeek = dateRangeLayout('2026-11-23', '2026-12-01', '2026-12-06');
  assert.equal(previousWeek.title, 'Dec 2026');
  assert.equal(previousWeek.rows, 6);
  assert.equal(previousWeek.days[0].day, '2026-11-23');
  const tooFar = dateRangeLayout('2027-01-11', '2027-01-16', '2026-12-06');
  assert.equal(tooFar.title, 'Jan 2027');
  assert.equal(tooFar.rows, 5);
  assert.ok(tooFar.days.some(day => day.day === '2027-01-11'));
  assert.ok(tooFar.days.some(day => day.day === '2027-01-16'));
  const long = dateRangeLayout('2026-11-14', '2027-01-10', '2026-12-06');
  assert.equal(long.fallback, true);
  assert.equal(long.title, 'Dec 2026');
  assert.equal(long.days.length, 35);
  assert.equal(long.bands.length, 5);
  assert.ok(long.bands.every(band => band.x === 0 && band.width === 224));
  assert.ok(!long.days.some(day => day.day === '2026-11-14' || day.day === '2027-01-10'));
  const partial = dateRangeLayout('2026-11-25', '2026-12-15', '2026-12-06');
  assert.equal(partial.bands[0].x, 0);
  assert.ok(partial.bands.at(-1).width < 224);
  const openStart = dateRangeLayout(null, '2027-01-08', '2026-12-06');
  assert.equal(openStart.title, 'Jan 2027');
  assert.ok(openStart.days.some(day => day.day === '2027-01-08'));
  const leap = dateRangeLayout(null, '2028-02-29', '2028-02-01');
  assert.ok(leap.days.some(day => day.day === '2028-02-29'));
  assert.equal(dateRangeLayout('2026-12-05', '2026-12-05', '2026-12-05').bands.length, 0);
});

test('date hover waits 530ms, marks today, dismisses on movement, and clicks navigate', () => {
  let clock = 0, nextTimer = 0, cursor = 0, refCursor = 0;
  let previewLabel = 'Start';
  let previewToday = '2026-12-30';
  let mounted = false;
  const listeners = new Map();
  const timers = new Map(), states = [], refs = [], navigated = [];
  const scope = {
    setTimeout(action, delay) { const id = ++nextTimer; timers.set(id, { action, at: clock + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    window: { innerWidth: 1024, innerHeight: 768, addEventListener() {}, removeEventListener() {} }, document: { body: {}, addEventListener: (name, handler) => listeners.set(name, handler), removeEventListener: name => listeners.delete(name) },
  };
  function advance(ms) {
    const target = clock + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at).find(([, timer]) => timer.at <= target);
      if (!next) break;
      const [id, timer] = next;
      clock = timer.at; timers.delete(id); timer.action();
    }
    clock = target;
  }
  const hooks = { ...React,
    useState(initial) { const index = cursor++; if (!(index in states)) states[index] = initial; return [states[index], value => { states[index] = value; }]; },
    useRef(initial) {
      const index = refCursor++;
      if (!refs[index]) refs[index] = { current: index === 0 ? { getBoundingClientRect: () => ({ left: 300, top: 200, bottom: 248, width: 180 }) } : initial };
      return refs[index];
    },
    useEffect(effect) { if (!mounted) { mounted = true; effect(); } }, useId: () => 'date-preview', useSyncExternalStore: () => true,
  };
  const { StudyDatePreview } = load('src/components/StudyDatePreview.tsx', {
    react: hooks, 'react-dom': { createPortal: child => child }, '@/lib/study-dashboard-model': model,
  }, scope);
  function tree() {
    cursor = refCursor = 0;
    return StudyDatePreview({ today: previewToday, startValue: '2026-12-28T18:00:00Z', endValue: '2027-01-10T18:00:00Z', onNavigate: day => navigated.push(day) });
  }
  const trigger = () => React.Children.toArray(tree().props.children)[0];
  const html = () => renderToStaticMarkup(tree());
  const dateButton = () => React.Children.toArray(trigger().props.children).find(node => node.props?.['data-endpoint'] === previewLabel);
  assert.equal((html().match(/class="sd-date-trigger"/g) ?? []).length, 1);
  assert.equal((html().match(/class="sd-date-icon"/g) ?? []).length, 1);
  assert.equal((html().match(/class="sd-date-value"/g) ?? []).length, 2);
  trigger().props.onPointerEnter({ pointerType: 'mouse', clientX: 340, clientY: 220 });
  assert.match(html(), /data-preview-phase="waiting"/);
  assert.match(html(), /animation-duration:530ms/);
  for (let i = 0; i < 9; i++) {
    advance(50);
    listeners.get('pointermove')({ pointerType: 'mouse', clientX: 340 + (i % 2 ? 0 : 15), clientY: 220 });
    assert.match(html(), /data-preview-phase="waiting"/);
    assert.doesNotMatch(html(), /role="tooltip"/);
  }
  advance(79);
  assert.doesNotMatch(html(), /role="tooltip"/);
  advance(1);
  assert.match(html(), /role="tooltip"/); // Movement within the target never resets dwell.
  dateButton().props.onClick();
  navigated.length = 0;
  trigger().props.onPointerEnter({ pointerType: 'mouse', clientX: 340, clientY: 220 });
  advance(529);
  trigger().props.onPointerLeave();
  advance(530);
  assert.doesNotMatch(html(), /role="tooltip"|data-preview-phase/);
  trigger().props.onPointerEnter({ pointerType: 'mouse', clientX: 340, clientY: 220 });
  advance(530);
  assert.match(html(), /data-preview-phase="open"/);
  assert.match(html(), /role="tooltip"/);
  assert.match(html(), /Dec 2026/);
  assert.match(html(), /sd-preview-outside/);
  assert.match(html(), /data-day="2026-12-28" class="sd-preview-endpoint"/);
  assert.match(html(), /data-day="2027-01-10" class="sd-preview-endpoint"/);
  assert.match(html(), /sd-preview-today-number/);
  assert.equal((html().match(/class="sd-preview-today"/g) ?? []).length, 1);
  assert.doesNotMatch(html(), /sd-preview-key|sd-preview-connector/);
  assert.match(html(), /<g class="sd-preview-range"><rect/);
  assert.match(html(), /data-day="2026-12-30" class="sd-preview-today"/);
  const startCalendar = html().match(/<svg class="sd-preview-calendar"[\s\S]*?<\/svg>/)[0];
  trigger().props.onPointerLeave(); // Opening/animation must not cause a leave-event flicker.
  assert.match(html(), /role="tooltip"/);
  for (const [clientX, clientY] of [[340, 220], [341, 220], [338, 222], [345, 224], [358, 244], [370, 220], [340, 220]]) {
    listeners.get('pointermove')({ pointerType: 'mouse', clientX, clientY });
    assert.match(html(), /role="tooltip"/);
  }
  listeners.get('pointermove')({ pointerType: 'mouse', clientX: 371, clientY: 220 });
  assert.doesNotMatch(html(), /role="tooltip"/);
  advance(530);
  assert.doesNotMatch(html(), /role="tooltip"/);
  dateButton().props.onClick();
  assert.deepEqual(navigated, ['2026-12-28']);
  assert.doesNotMatch(html(), /role="tooltip"/);
  trigger().props.onFocusCapture();
  dateButton().props.onClick();
  advance(530);
  assert.equal(navigated.length, 2);
  assert.doesNotMatch(html(), /role="tooltip"/);
  previewLabel = 'End';
  trigger().props.onPointerEnter({ pointerType: 'mouse', clientX: 340, clientY: 220 });
  advance(530);
  assert.match(html(), /class="sd-preview-month">Dec 2026<\/text>/); // End hover keeps the same month as Start.
  assert.match(html(), /data-day="2027-01-10" class="sd-preview-endpoint"/);
  assert.match(html(), /data-day="2026-12-28" class="sd-preview-endpoint"/);
  assert.equal(html().match(/<svg class="sd-preview-calendar"[\s\S]*?<\/svg>/)[0], startCalendar); // Hovering either date shows identical endpoint fills.
  dateButton().props.onClick();
  assert.equal(navigated.at(-1), '2027-01-10');
  previewToday = '2027-01-10';
  trigger().props.onPointerEnter({ pointerType: 'mouse', clientX: 340, clientY: 220 });
  advance(530);
  assert.equal((html().match(/class="sd-preview-today"/g) ?? []).length, 1);
  assert.match(html(), /data-day="2027-01-10" class="sd-preview-today"/);
  assert.doesNotMatch(html(), /data-day="2027-01-10" class="sd-preview-endpoint"/);
  assert.match(html(), /sd-preview-today-number/);
  assert.match(html(), /class="sd-preview-month">Jan 2027<\/text>/); // The current month changes with today, not hover.
  dateButton().props.onClick();
  trigger().props.onFocusCapture();
  advance(265);
  trigger().props.onBlurCapture({ currentTarget: { contains: () => true }, relatedTarget: {} });
  previewLabel = 'Start';
  trigger().props.onFocusCapture();
  assert.equal(timers.size, 1); // Moving focus between the two dates preserves one shared timer.
  advance(265);
  assert.equal((html().match(/role="tooltip"/g) ?? []).length, 1);
  trigger().props.onBlurCapture({ currentTarget: { contains: () => false }, relatedTarget: null });
  assert.doesNotMatch(html(), /role="tooltip"/);
});
