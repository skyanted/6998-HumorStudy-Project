"use client";

import Link, { useLinkStatus } from 'next/link';
import { ArchiveBoxIcon, CalendarDaysIcon, ChartBarIcon, ClockIcon, FunnelIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ComponentProps } from 'react';
import { AccountMenu } from './AccountMenu';
import { StudyDatePreview } from './StudyDatePreview';
import { calendarDay, dashboardStudies, filterStudiesByStatus, studyDueTime, studyPeriod, studyStatus, studyStatusTone, type DashboardStudy, type StudyFilter } from '@/lib/study-dashboard-model';
import './study-dashboard.css';

const subscribe = () => () => {};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => 'UTC';
const filterOptions: StudyFilter[] = [
  'Available', 'Upcoming', 'Completed',
  'Ended', 'Status unavailable',
];

type Props = {
  studies: DashboardStudy[];
  error: boolean;
  progressError: boolean;
  now: string;
  displayName: string;
  email?: string;
  signOutAction: () => Promise<void>;
};

export function StudyDashboard({ studies, error, progressError, now: initialNow, displayName, email, signOutAction }: Props) {
  const [view, setView] = useState<'progress' | 'calendar'>('progress');
  const [period, setPeriod] = useState<'current' | 'past'>('current');
  const [now, setNow] = useState(Date.parse(initialNow));
  const zone = useSyncExternalStore(subscribe, deviceZone, serverZone);
  const today = calendarDay(new Date(now).toISOString(), zone);
  const [selection, setSelection] = useState<string | null>(null);
  const selectedDay = selection ?? today;
  const [month, setMonth] = useState<string | null>(null);
  const shownMonth = month ?? today.slice(0, 7);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filters, setFilters] = useState<StudyFilter[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [monthDirection, setMonthDirection] = useState<'next' | 'previous' | null>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const cardRefs = useRef(new Map<number, HTMLElement>());
  const listRef = useRef<HTMLDivElement>(null);
  const { current, past, semester, calendar } = dashboardStudies(studies, now);
  const periodStudies = period === 'current' ? current : past;
  const visible = filterStudiesByStatus(periodStudies, filters, now);
  const noMatches = periodStudies.length > 0 && visible.length === 0;
  const visibleGroups = period === 'current' ? [
    { key: 'current', title: null, studies: visible.filter(study => studyStatus(study, now) !== 'Upcoming') },
    { key: 'upcoming', title: 'Upcoming', studies: visible.filter(study => studyStatus(study, now) === 'Upcoming') },
  ] : [{ key: 'past', title: null, studies: visible }];
  const byDay = new Map<string, DashboardStudy[]>();
  for (const study of calendar) {
    if (!study.end_datetime_utc) continue;
    const day = calendarDay(study.end_datetime_utc, zone);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(study);
  }
  const dayStudies = [...(byDay.get(selectedDay) ?? [])].sort((a, b) =>
    Date.parse(a.end_datetime_utc!) - Date.parse(b.end_datetime_utc!) || a.id - b.id
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (view !== 'progress' || selectedId === null) return;
    const frame = requestAnimationFrame(() => {
      const card = cardRefs.current.get(selectedId);
      const list = listRef.current;
      if (card && list) list.scrollTo({
        top: card.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 4,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, period, selectedId]);

  useEffect(() => {
    if (!filterOpen || view !== 'progress') return;
    const closeOnOutside = (event: Event) => {
      if (event.target instanceof Node && !filterRef.current?.contains(event.target)) setFilterOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setFilterOpen(false);
      filterButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('focusin', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('focusin', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [filterOpen, view]);

  function toggleFilter(value: StudyFilter) {
    setFilters(previous => previous.includes(value) ? previous.filter(item => item !== value) : [...previous, value]);
    setSelectedId(null);
    listRef.current?.scrollTo({ top: 0 });
  }
  function clearFilters() {
    setFilters([]);
    setFilterOpen(false);
    setSelectedId(null);
    listRef.current?.scrollTo({ top: 0 });
  }

  const monthDate = new Date(shownMonth + '-01T12:00:00Z');
  const first = new Date(monthDate);
  first.setUTCDate(1 - (first.getUTCDay() + 6) % 7);
  const days = Array.from({ length: 42 }, (_, i) => {
    const day = new Date(first);
    day.setUTCDate(day.getUTCDate() + i);
    return day.toISOString().slice(0, 10);
  });
  function changeMonth(delta: number) {
    const date = new Date(monthDate);
    date.setUTCMonth(date.getUTCMonth() + delta);
    showMonth(date.toISOString().slice(0, 7));
  }
  function showMonth(nextMonth: string) {
    if (nextMonth === shownMonth) return;
    setMonthDirection(nextMonth > shownMonth ? 'next' : 'previous');
    setMonth(nextMonth);
  }
  function openCalendarDay(day: string) {
    setSelection(day);
    showMonth(day.slice(0, 7));
    setFilterOpen(false);
    setView('calendar');
  }
  function locate(study: DashboardStudy) {
    if (filters.length && !filters.includes(studyStatus(study, now))) setFilters([]);
    setFilterOpen(false);
    setSelectedId(study.id);
    setPeriod(studyPeriod(study, now));
    setView('progress');
  }

  return <div className="study-dashboard" id="home-root">
    <header className="sd-header">
      <span className="sd-brand">Humor Study</span>
      <nav aria-label="View" className="sd-views">
        {(['progress', 'calendar'] as const).map(v => <TransitionButton key={v} aria-label={v === 'progress' ? 'Progress' : 'Calendar'} aria-pressed={view === v} onClick={() => { setView(v); setFilterOpen(false); }}>
          {v === 'progress' ? <ChartBarIcon className="sd-nav-icon" aria-hidden="true" /> : <CalendarDaysIcon className="sd-nav-icon" aria-hidden="true" />}
          {v === 'progress' ? 'Progress' : 'Calendar'}
        </TransitionButton>)}
      </nav>
      <AccountMenu displayName={displayName} email={email} signOutAction={signOutAction} placement="header" />
    </header>
    <main id="home-content" className="sd-main">
      {error ? <div role="alert" className="glass-panel sd-empty">
        <h1>We couldn&apos;t load studies</h1><button onClick={() => window.location.reload()}>Try again</button>
      </div> : <>
        {progressError && <p role="alert" className="sd-error">Some progress information couldn&apos;t be loaded. <button onClick={() => window.location.reload()}>Try again</button></p>}
        {view === 'progress' ? <section className="sd-progress" aria-label="Study progress">
          <div className="sd-progress-toolbar">
            <div className="sd-tabs" role="tablist" aria-label="Study period">
            {(['current', 'past'] as const).map(p => <TransitionButton role="tab" id={'tab-' + p} aria-controls="study-cards" aria-selected={period === p} key={p} onClick={() => {
              setPeriod(p); setFilters([]); setSelectedId(null); setFilterOpen(false); listRef.current?.scrollTo({ top: 0 });
            }}>
              {p === 'current' ? <ClockIcon className="sd-nav-icon" aria-hidden="true" /> : <ArchiveBoxIcon className="sd-nav-icon" aria-hidden="true" />}
              {p === 'current' ? 'Current' : 'Past'} <span className="sd-tab-count">{p === 'current' ? current.length : past.length}</span>
            </TransitionButton>)}
            </div>
            <div className="sd-filter" ref={filterRef}>
              <button className="sd-filter-toggle" ref={filterButtonRef} aria-label={filters.length ? `Filter studies, ${filters.length} selected` : 'Filter studies'} aria-expanded={filterOpen} aria-controls="study-filter-options" data-active={filters.length > 0} onClick={() => setFilterOpen(!filterOpen)}>
                {filters.length > 0 && <span className="sd-filter-count" aria-hidden="true">{filters.length}</span>}
                <FunnelIcon className="sd-nav-icon" aria-hidden="true" />
                Filter
              </button>
              {filterOpen && <div className="sd-filter-options" id="study-filter-options" role="group" aria-label="Study status filters">
                {filterOptions.filter(option => option !== 'Status unavailable' || periodStudies.some(study => !study.participationKnown)).map(option => <label className="sd-filter-option" key={option}>
                  <input type="checkbox" value={option} checked={filters.includes(option)} onChange={() => toggleFilter(option)} />
                  <StudyStatusBadge status={option} className="sd-filter-status" />
                </label>)}
              </div>}
            </div>
          </div>
          <div className="sd-cards" id="study-cards" role="tabpanel" aria-labelledby={'tab-' + period} ref={listRef}>
            {!visible.length ? <div className="glass-panel sd-empty">
              <h2>{noMatches ? (period === 'past' ? `No matching studies for ${semester.label}` : 'No matching studies') : (period === 'current' ? 'No current studies' : `No past studies for ${semester.label}`)}</h2>
              {noMatches && <button onClick={clearFilters}>Clear filters</button>}
            </div> : <>
              {visibleGroups.filter(group => group.studies.length > 0).map(group => <section key={group.key} className={'sd-study-group' + (group.key === 'upcoming' ? ' sd-upcoming' : '')} aria-label={group.title ?? (period === 'current' ? 'Current studies' : 'Past studies')}>
              {group.title && <h2 className="sd-group-title">{group.title}</h2>}
              <div className="sd-card-list">{group.studies.map(study => {
                const status = studyStatus(study, now);
                const complete = status === 'Completed';
                const countKnown = study.total !== null && study.reviewed !== null;
                const pct = countKnown && study.total! > 0 ? Math.min(100, Math.round(study.reviewed! / study.total! * 100)) : complete ? 100 : 0;
                const canStart = study.participationKnown && studyPeriod(study, now) === 'current' && status !== 'Upcoming';
                return <article key={study.id} ref={el => { if (el) cardRefs.current.set(study.id, el); else cardRefs.current.delete(study.id); }} className={'glass-panel sd-card' + (selectedId === study.id ? ' sd-selected' : '')}>
                  <div className="sd-card-top"><h2>Study ID: {study.id}</h2><StudyStatusBadge status={status} /></div>
                  <dl className="sd-dates">
                    <div className="sd-metric"><dt>Total captions</dt><dd>{study.total ?? '—'}</dd></div>
                    <div className="sd-date-range"><dt className="sr-only">Study dates</dt><dd><StudyDatePreview startValue={study.start_datetime_utc} endValue={study.end_datetime_utc} onNavigate={openCalendarDay} today={today} /></dd></div>
                  </dl>
                  <div className="sd-card-footer">
                  <div className="sd-progress-track">{countKnown ? <>
                    <div className="sd-count"><span className="sd-progress-label">Progress</span></div>
                    <div className="sd-bar" role="progressbar" aria-label={'Study ' + study.id + ' progress'} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                      <span aria-hidden>{pct}%</span><div className="sd-bar-fill" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}><span aria-hidden>{pct}%</span></div>
                    </div>
                  </> : <p className="sd-muted">Progress unavailable</p>}</div>
                  <div className="sd-card-bottom">
                    {(complete || canStart) ? <Link prefetch={false} className={'sd-action' + (!complete ? ' sd-primary' : '')} href={'/study/' + study.id}>
                      <StudyActionContent label={complete ? 'View stats' : study.startedAt ? 'Continue study' : 'Start study'} />
                    </Link> : <button className="sd-action" disabled>{!study.participationKnown ? 'Unavailable' : status === 'Upcoming' ? 'Upcoming' : 'Study ended'}</button>}
                  </div>
                  </div>
                </article>;
              })}</div>
              </section>)}
              {period === 'past' && <p className="sd-semester">{semester.label} records</p>}
            </>}
          </div>
        </section> : <section className="sd-calendar-layout" aria-label="Study calendar">
          <div className="glass-panel sd-calendar" data-direction={monthDirection}>
            <div className="sd-calendar-heading">
              <div key={shownMonth} className="sd-month-title" aria-live="polite" aria-atomic="true">
                <span className="sd-year">{monthDate.getUTCFullYear()}</span>
                <h1>{monthDate.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}</h1>
              </div>
              <div className="sd-calendar-controls">
                <button onClick={() => { showMonth(today.slice(0, 7)); setSelection(today); }}>Today</button>
                <button className="sd-month-nav" aria-label="Previous month" onClick={() => changeMonth(-1)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg></button>
                <button className="sd-month-nav" aria-label="Next month" onClick={() => changeMonth(1)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></button>
              </div>
            </div>
            <div className="sd-week" aria-hidden>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span key={day}>{day}</span>)}</div>
            <div className="sd-days" key={shownMonth}>{days.map(day => {
              const count = byDay.get(day)?.length ?? 0;
              const label = day + (count ? `, ${count} ${count === 1 ? 'study' : 'studies'} due` : '');
              return <button key={day} className={(day.slice(0, 7) !== shownMonth ? 'sd-out ' : '') + (day === selectedDay ? 'sd-day-selected ' : '') + (day === today ? 'sd-today' : '')} aria-current={day === today ? 'date' : undefined} aria-pressed={day === selectedDay} aria-label={label} title={count ? label : undefined} onClick={() => { setSelection(day); showMonth(day.slice(0, 7)); }}>
                <span className="sd-day-num">{Number(day.slice(-2))}</span>
                {count > 0 && <span className="sd-dot" aria-hidden><i />{count > 1 && <i />}</span>}
              </button>;
            })}</div>
          </div>
          <aside className="sd-day-studies">
            <h2><span className="sd-due-label">Due</span> on {new Date(selectedDay + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', timeZone: 'UTC' })}</h2>
            {dayStudies.length ? dayStudies.map(study => <button className="glass-panel sd-day-study" key={study.id} onClick={() => locate(study)}>
              <span className="sd-day-study-top"><strong>Study {study.id}</strong><StudyStatusBadge status={studyStatus(study, now)} /></span>
              <small><time dateTime={study.end_datetime_utc!}>{studyDueTime(study.end_datetime_utc!, zone)}</time></small>
            </button>) : <p className="sd-muted">No studies due</p>}
          </aside>
        </section>}
      </>}
    </main>
  </div>;
}

function StudyStatusBadge({ status, className = '' }: { status: ReturnType<typeof studyStatus>; className?: string }) {
  return <span className={'sd-badge' + (className ? ' ' + className : '')} data-tone={studyStatusTone(status)}>{status}</span>;
}

function TransitionButton({ children, onClick, disabled, ...props }: Omit<ComponentProps<'button'>, 'onClick'> & { onClick: () => void }) {
  const [pending, startTransition] = useTransition();
  return <button {...props} disabled={disabled || pending} aria-busy={pending} onClick={() => startTransition(onClick)}>
    {children}
    {pending && <i className="sd-spinner sd-tab-spinner" aria-hidden="true" />}
  </button>;
}

function StudyActionContent({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span className="sd-action-content" aria-busy={pending}>
    <span>{label}</span>
    {pending ? <i className="sd-spinner" aria-hidden="true" /> : <span className="sd-action-arrow" aria-hidden="true">→</span>}
    {pending && <span className="sr-only" role="status">Loading</span>}
  </span>;
}
