import type { StudyRow } from './studies';
export type DashboardStudy = StudyRow & { startedAt: string | null; completedAt: string | null; total: number | null; reviewed: number | null; participationKnown: boolean };
export function studyPeriod(study: DashboardStudy, now: number): 'current' | 'past' {
  return study.end_datetime_utc && Date.parse(study.end_datetime_utc) < now ? 'past' : 'current';
}
export function studyStatus(study: DashboardStudy, now: number) {
  if (!study.participationKnown) return 'Status unavailable';
  if (study.startedAt && study.completedAt) return 'Completed';
  if (studyPeriod(study, now) === 'past') return 'Ended';
  if (study.start_datetime_utc && Date.parse(study.start_datetime_utc) > now) return 'Upcoming';
  return 'Available';
}
export function sortStudies(studies: DashboardStudy[], period: 'current' | 'past') {
  return [...studies].sort((a,b) => {
    if (!a.end_datetime_utc) return b.end_datetime_utc ? 1 : a.id-b.id;
    if (!b.end_datetime_utc) return -1;
    return (period === 'current' ? 1 : -1) * (Date.parse(a.end_datetime_utc)-Date.parse(b.end_datetime_utc)) || a.id-b.id;
  });
}
export function calendarDay(value: string, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type)!.value).join('-');
}

// Academic terms follow the course's New York calendar, not the server timezone.
export function currentSemester(now: number) {
  const day = calendarDay(new Date(now).toISOString(), 'America/New_York');
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  // Fall includes January 1–15 of the following calendar year.
  const fallInJanuary = month === 1 && Number(day.slice(8, 10)) <= 15;
  const name = month >= 8 || fallInJanuary ? 'Fall' : month <= 5 ? 'Spring' : 'Summer';
  const termYear = fallInJanuary ? year - 1 : year;
  return {
    label: `${termYear} ${name}`,
    start: name === 'Fall' ? `${termYear}-08-01` : name === 'Spring' ? `${year}-01-16` : `${year}-06-01`,
    end: name === 'Fall' ? `${termYear + 1}-01-16` : `${year}-${name === 'Spring' ? '06' : '08'}-01`,
  };
}

export function dashboardStudies(studies: DashboardStudy[], now: number) {
  const semester = currentSemester(now);
  const current = sortStudies(studies.filter(s => studyPeriod(s, now) === 'current'), 'current');
  const past = sortStudies(studies.filter(s => {
    if (studyPeriod(s, now) !== 'past' || !s.end_datetime_utc) return false;
    const day = calendarDay(s.end_datetime_utc, 'America/New_York');
    return day >= semester.start && day < semester.end;
  }), 'past');
  // Calendar links must only target cards available in Progress.
  return { semester, current, past, calendar: [...current, ...past] };
}

export function studyStatusTone(status: ReturnType<typeof studyStatus>) {
  if (status === 'Completed') return 'completed';
  if (status === 'Ended') return 'overdue';
  return 'pending';
}

export type StudyFilter = ReturnType<typeof studyStatus>;

export function filterStudiesByStatus(studies: DashboardStudy[], selected: StudyFilter[], now: number) {
  if (!selected.length) return studies;
  return studies.filter(study => selected.includes(studyStatus(study, now)));
}

export function studyDueTime(value: string, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return `${part('hour')}:${part('minute')} ${part('dayPeriod').toLowerCase()}`;
}
