"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDaysIcon } from '@heroicons/react/24/outline';
import { calendarDay } from '@/lib/study-dashboard-model';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
const PREVIEW_DELAY = 800;
const DISMISS_DISTANCE = 30;
type Point = { x: number; y: number };

// Prefer the current month when one extra week can contain the range, independently of the hovered endpoint.
export function dateRangeLayout(start: string | null, end: string | null, today: string) {
  const dayMs = 86400000;
  const dateOf = (day: string) => new Date(day + 'T12:00:00Z');
  const monday = (day: string) => {
    const date = dateOf(day);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.getTime();
  };
  const validRange = !!start && !!end && start <= end;
  const weekSpan = validRange ? Math.round((monday(end!) - monday(start!)) / (7 * dayMs)) + 1 : 1;
  const fallback = weekSpan > 2 || (!!start && !!end && !validRange);
  const monthBounds = (day: string) => {
    const month = dateOf(day);
    const monthFirst = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1, 12));
    const monthLast = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0, 12));
    return {
      first: monday(monthFirst.toISOString().slice(0, 10)),
      last: monday(monthLast.toISOString().slice(0, 10)) + 6 * dayMs,
    };
  };
  const current = monthBounds(today);
  const rangeStart = dateOf(start ?? end ?? today).getTime();
  const rangeEnd = dateOf(end ?? start ?? today).getTime();
  // Allow one additional week above OR below, never an extra week on both sides.
  const allowance = validRange ? 7 * dayMs : 0;
  const fitsCurrent = rangeStart >= current.first - allowance && rangeEnd <= current.last + allowance
    && (rangeStart >= current.first || rangeEnd <= current.last);
  const anchor = fallback || fitsCurrent ? today : start ?? end ?? today;
  let { first, last } = monthBounds(anchor);
  if (!fallback && validRange) {
    if (dateOf(start!).getTime() < first && dateOf(start!).getTime() >= first - 7 * dayMs) first -= 7 * dayMs;
    else if (dateOf(end!).getTime() > last && dateOf(end!).getTime() <= last + 7 * dayMs) last += 7 * dayMs;
  }
  const rows = Math.round((last - first + dayMs) / (7 * dayMs));
  const days = Array.from({ length: rows * 7 }, (_, index) => {
    const date = new Date(first + index * dayMs);
    const day = date.toISOString().slice(0, 10);
    return { day, number: date.getUTCDate(), x: 16 + index % 7 * 32, y: 56 + Math.floor(index / 7) * 32,
      outside: day.slice(0, 7) !== anchor.slice(0, 7) };
  });
  const monthTitle = (day: string) => dateOf(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const title = monthTitle(anchor);
  const bands = [];
  if (validRange && start !== end) {
    for (let row = 0; row < rows; row++) {
      const included = days.slice(row * 7, row * 7 + 7).filter(item => item.day >= start! && item.day <= end!);
      if (!included.length) continue;
      const firstDay = included[0], lastDay = included[included.length - 1];
      const left = firstDay.day === start ? firstDay.x : firstDay.x - 16;
      const right = lastDay.day === end ? lastDay.x : lastDay.x + 16;
      if (right > left) bands.push({ x: left, y: firstDay.y - 12, width: right - left });
    }
  }
  return { title, rows, days, bands, fallback, height: 48 + rows * 32 };
}

type Props = {
  today: string;
  startValue: string | null;
  endValue: string | null;
  onNavigate: (day: string) => void;
};

export function StudyDatePreview({ today, startValue, endValue, onNavigate }: Props) {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const zone = hydrated ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const startDay = startValue ? calendarDay(startValue, zone) : null;
  const endDay = endValue ? calendarDay(endValue, zone) : null;
  const range = dateRangeLayout(startDay, endDay, today);
  const dates = [{ label: 'Start', value: startValue }, { label: 'End', value: endValue }].map(item => {
    if (!item.value) return { ...item, day: null, dateText: `No ${item.label.toLowerCase()} date`, timeText: '' };
    const date = new Date(item.value);
    const day = calendarDay(item.value, zone);
    const parts = new Intl.DateTimeFormat('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short', timeZone: zone,
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value ?? '';
    // Keep the SSR and first browser render literal; ICU output may differ by runtime.
    return { ...item, day,
      dateText: hydrated ? `${part('month')} ${part('day')}, ${part('year')}` : day,
      timeText: hydrated ? `${part('hour')}:${part('minute')} ${part('timeZoneName')}` : `${date.toISOString().slice(11, 16)} UTC`,
    };
  });
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number; transformOrigin: string } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const trigger = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(false);
  const waitingRef = useRef(false);
  const lastPointer = useRef<Point | null>(null);
  const openedAtPointer = useRef<Point | null>(null);
  const id = useId();
  function cancelOpen() { if (openTimer.current) clearTimeout(openTimer.current); }
  function close() {
    cancelOpen();
    waitingRef.current = false;
    visibleRef.current = false;
    setWaiting(false); setPosition(null);
  }
  function open() {
    waitingRef.current = false;
    setWaiting(false);
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(252, window.innerWidth - 24);
    const height = Math.min(26 + range.height * (width - 26) / 224, window.innerHeight - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const below = rect.bottom + height + 10 <= window.innerHeight;
    openedAtPointer.current = lastPointer.current;
    visibleRef.current = true;
    setPosition({
      left,
      top: below ? rect.bottom + 8 : Math.max(12, rect.top - height - 8),
      transformOrigin: `${Math.min(width - 16, Math.max(16, rect.left + rect.width / 2 - left))}px ${below ? 'top' : 'bottom'}`,
      maxHeight: window.innerHeight - 24,
    });
  }
  function scheduleOpen() {
    if ((!startDay && !endDay) || visibleRef.current || waitingRef.current) return;
    cancelOpen();
    waitingRef.current = true;
    setWaiting(true);
    openTimer.current = setTimeout(open, PREVIEW_DELAY);
  }
  const isOpen = position !== null;
  useEffect(() => {
    const dismiss = () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      waitingRef.current = false;
      visibleRef.current = false;
      setWaiting(false);
      setPosition(null);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const point = { x: event.clientX, y: event.clientY };
      lastPointer.current = point;
      if (!visibleRef.current) return;
      const origin = openedAtPointer.current;
      // Ignore stationary/synthetic events and small trackpad jitter after opening.
      if (!origin) { openedAtPointer.current = point; return; }
      if (Math.hypot(point.x - origin.x, point.y - origin.y) > DISMISS_DISTANCE) dismiss();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) dismiss();
    };
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', onOutside, true);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    return () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      waitingRef.current = false;
      visibleRef.current = false;
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', onOutside, true);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside);
    };
  }, []);
  function renderDate(item: typeof dates[number]) {
    return <button type="button" className="sd-date-value" data-endpoint={item.label} disabled={!item.day}
      aria-label={`${item.label}: ${item.dateText}${item.timeText ? ', ' + item.timeText : ''}${item.day ? '. Open calendar' : ''}`}
      aria-expanded={item.day ? isOpen : undefined} aria-describedby={isOpen ? id : undefined}
      onClick={() => { if (item.day) { close(); onNavigate(item.day); } }}>
      <span className="sd-date-label">{item.label}</span>
      {item.value ? <time dateTime={item.value}><strong>{item.dateText}</strong><span>{item.timeText}</span></time> : <span className="sd-date-missing">{item.dateText}</span>}
    </button>;
  }
  return <>
    <div ref={trigger} role="group" aria-label="Study dates" className="sd-date-trigger" data-preview-phase={isOpen ? 'open' : waiting ? 'waiting' : undefined}
      onPointerEnter={event => { if (event.pointerType === 'mouse') { lastPointer.current = { x: event.clientX, y: event.clientY }; scheduleOpen(); } }} onPointerLeave={() => { if (!visibleRef.current) close(); }}
      onFocusCapture={scheduleOpen} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close(); }}>
      {renderDate(dates[0])}
      <span className="sd-date-separator" aria-hidden="true" />
      {renderDate(dates[1])}
      <span className="sd-date-icon" aria-hidden="true">
        <CalendarDaysIcon />
        <svg className="sd-date-dwell" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" pathLength="1" style={{ animationDuration: `${PREVIEW_DELAY}ms` }} /></svg>
      </span>
    </div>
    {position && createPortal(<div ref={popup} id={id} role="tooltip" className="sd-date-preview" style={position}>
      <svg className="sd-preview-calendar" viewBox={`0 0 224 ${range.height}`} aria-hidden="true">
        <text x="2" y="14" className="sd-preview-month">{range.title}</text>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((letter, index) => <text key={index} x={16 + index * 32} y="34" className="sd-preview-weekday">{letter}</text>)}
        {/* Composite the range once so endpoint circles cannot darken half of the band. */}
        <g className="sd-preview-range">
          {range.bands.map((band, index) => <rect key={index} x={band.x} y={band.y} width={band.width} height="24" />)}
          {range.days.filter(item => item.day === startDay || item.day === endDay).map(item => <circle key={item.day} cx={item.x} cy={item.y} r="12" />)}
        </g>
        {range.days.map(item => <g key={item.day}>
          {(item.day === startDay || item.day === endDay) && item.day !== today && <circle cx={item.x} cy={item.y} r="12" data-day={item.day} className="sd-preview-endpoint" />}
          {item.day === today && <circle cx={item.x} cy={item.y} r="12" data-day={item.day} className="sd-preview-today" />}
          <text x={item.x} y={item.y} className={'sd-preview-number' + (item.outside ? ' sd-preview-outside' : '') + (item.day === today ? ' sd-preview-today-number' : '')}>{item.number}</text>
        </g>)}
      </svg>
      <span className="sr-only">Start: {startDay ?? 'No start date'}. End: {endDay ?? 'No end date'}. Today: {today}.</span>
    </div>, document.body)}
  </>;
}
