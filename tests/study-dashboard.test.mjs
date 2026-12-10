import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function load(path,imports={}){const out=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const mod={exports:{}};new Function('require','module','exports',out)(name=>imports[name],mod,mod.exports);return mod.exports}
const model=load('src/lib/study-dashboard-model.ts');
const loader=load('src/lib/study-dashboard.ts',{'./study-stats':load('src/lib/study-stats.ts')});
const study=(id,extra={})=>({id,slug:null,description:null,is_private:false,start_datetime_utc:null,end_datetime_utc:null,...extra});
const dashboard=(id,extra={})=>({...study(id),startedAt:null,completedAt:null,participationKnown:true,total:10,reviewed:0,...extra});
const now=Date.parse('2026-11-06T12:00:00Z');
test('deadline boundaries, unbounded studies and completion are independent',()=>{
 assert.equal(model.studyPeriod(dashboard(1,{end_datetime_utc:new Date(now).toISOString()}),now),'current');
 assert.equal(model.studyPeriod(dashboard(1,{end_datetime_utc:new Date(now-1).toISOString()}),now),'past');
 assert.equal(model.studyPeriod(dashboard(1),now),'current');
 assert.equal(model.studyStatus(dashboard(1,{reviewed:10}),now),'Available');
 assert.equal(model.studyStatus(dashboard(1,{startedAt:'2026-11-01',reviewed:10}),now),'Available');
 assert.equal(model.studyStatus(dashboard(1,{startedAt:'2026-11-01',completedAt:'2026-11-02'}),now),'Completed');
 assert.equal(model.studyStatus(dashboard(1,{participationKnown:false}),now),'Status unavailable');
});
test('current soonest first, past newest first, missing deadlines last',()=>{
 const rows=[dashboard(1),dashboard(2,{end_datetime_utc:'2026-11-07'}),dashboard(3,{end_datetime_utc:'2026-11-10'})];
 assert.deepEqual(model.sortStudies(rows,'current').map(s=>s.id),[2,3,1]);
 assert.deepEqual(model.sortStudies(rows,'past').map(s=>s.id),[3,2,1]);
});
test('calendar uses the participant timezone including daylight saving boundaries',()=>{
 assert.equal(model.calendarDay('2026-11-07T02:00:00Z','America/New_York'),'2026-11-06');
 assert.equal(model.calendarDay('2026-11-01T05:30:00Z','America/New_York'),'2026-11-01');
});
function client(tables,fail){return {from(table){const filters=[];let from=0,to=999;const q={select:()=>q,eq:(k,v)=>{filters.push(r=>r[k]===v);return q},in:(k,v)=>{filters.push(r=>v.includes(r[k]));return q},order:()=>q,range:(a,b)=>{from=a;to=b;return q},then:(resolve,reject)=>Promise.resolve(fail===table?{data:null,error:{message:'test failure'}}:{data:(tables[table]??[]).filter(r=>filters.every(f=>f(r))).slice(from,to+1),error:null}).then(resolve,reject)};return q}}}
test('history, private scope, user isolation, duplicate review events and pagination',async()=>{
 const tables={studies:[study(1),study(2,{is_private:true}),study(3,{is_private:true}),study(4,{end_datetime_utc:'2026-10-01'})],study_participations:[{profile_id:'me',study_id:1,started_at:'2026-10-01',ended_at:null},{profile_id:'me',study_id:2,started_at:'2026-10-01',ended_at:null},{profile_id:'other',study_id:3,started_at:'2026-10-01'}],study_caption_mappings:[...Array.from({length:1001},(_,i)=>({id:i+1,study_id:1,caption_id:'c'+i})),{id:2000,study_id:1,caption_id:'c0'}],study_caption_navigation_events:[{profile_id:'me',study_caption_mapping_id:1,caption_id:'c0'},{profile_id:'me',study_caption_mapping_id:2000,caption_id:'c0'},{profile_id:'other',study_caption_mapping_id:2,caption_id:'c1'},{profile_id:'me',study_caption_mapping_id:null,caption_id:'c2'}]};
 const result=await loader.fetchStudyDashboard(client(tables),'me');
 assert.equal(result.error,false);assert.equal(result.progressError,false);
 assert.deepEqual(result.studies.map(s=>s.id),[1,4,2]);assert.equal(result.studies[0].total,1001);assert.equal(result.studies[0].reviewed,1);
 const failure=await loader.fetchStudyDashboard(client(tables,'study_caption_navigation_events'),'me');
 assert.equal(failure.progressError,true);assert.equal(failure.studies[0].reviewed,null);
});
test('completed snapshots survive study edits; absent snapshots stay unknown',async()=>{
 const tables={studies:[study(1),study(2)],study_participations:[{profile_id:'me',study_id:1,started_at:'2026-10-01',ended_at:'2026-10-02',completion_stats:{likedCount:2,viewedCount:4,medianVoteTimeMs:null,medianNavigationTimeMs:null}},{profile_id:'me',study_id:2,started_at:'2026-10-01',ended_at:'2026-10-02',completion_stats:null}]};
 const result=await loader.fetchStudyDashboard(client(tables),'me');assert.equal(result.studies[0].reviewed,4);assert.equal(result.studies[0].total,4);assert.equal(result.studies[1].reviewed,null);
});

test('academic terms change at New York midnight, including summer and year rollover', () => {
  const term = value => model.currentSemester(Date.parse(value));
  assert.equal(term('2026-08-01T03:59:59Z').label, '2026 Summer');
  assert.deepEqual(term('2026-08-01T04:00:00Z'), { label: '2026 Fall', start: '2026-08-01', end: '2027-01-16' });
  assert.equal(term('2027-01-01T04:59:59Z').label, '2026 Fall');
  assert.deepEqual(term('2027-01-01T05:00:00Z'), { label: '2026 Fall', start: '2026-08-01', end: '2027-01-16' });
  assert.equal(term('2027-01-16T04:59:59.999Z').label, '2026 Fall');
  assert.deepEqual(term('2027-01-16T05:00:00Z'), { label: '2027 Spring', start: '2027-01-16', end: '2027-06-01' });
  assert.equal(term('2027-06-01T03:59:59Z').label, '2027 Spring');
  assert.equal(term('2027-06-01T04:00:00Z').label, '2027 Summer');
});
test('Past and Calendar exclude previous semesters regardless of participation', () => {
  const rows = [
    dashboard(1, { end_datetime_utc: '2026-07-31T23:59:59-04:00' }),
    dashboard(2, { end_datetime_utc: '2026-08-01T00:00:00-04:00' }),
    dashboard(3, { end_datetime_utc: '2026-11-05T23:59:59-05:00' }),
    dashboard(4, { end_datetime_utc: '2026-11-20T23:59:59-05:00' }),
    dashboard(5, { end_datetime_utc: '2025-11-05T23:59:59-05:00', startedAt: '2025-11-01', completedAt: '2025-11-02' }),
  ];
  const result = model.dashboardStudies(rows, now);
  assert.equal(result.semester.label, '2026 Fall');
  assert.deepEqual(result.past.map(s => s.id), [3, 2]);
  assert.deepEqual(result.current.map(s => s.id), [4]);
  assert.deepEqual(result.calendar.map(s => s.id), [4, 3, 2]);
  // Deadline decides the term, even for a study that opens before August.
  assert.equal(model.dashboardStudies([dashboard(6, { start_datetime_utc: '2026-07-01', end_datetime_utc: '2026-08-02' })], now).past.length, 1);
});
test('Fall history includes January 15 and switches at New York midnight without changing Current or Upcoming', () => {
  const rows = [
    dashboard(1, { end_datetime_utc: '2026-12-31T23:59:59-05:00' }),
    dashboard(2, { end_datetime_utc: '2027-01-15T10:00:00-05:00' }),
    dashboard(3, { end_datetime_utc: '2027-01-16T00:00:00-05:00' }),
    dashboard(4, { start_datetime_utc: '2027-01-20T00:00:00-05:00', end_datetime_utc: '2027-01-25T00:00:00-05:00' }),
    dashboard(5),
  ];
  const fall = model.dashboardStudies(rows, Date.parse('2027-01-15T23:59:59.999-05:00'));
  assert.equal(fall.semester.label, '2026 Fall');
  assert.deepEqual(fall.past.map(s => s.id), [2, 1]);
  assert.deepEqual(fall.current.map(s => s.id), [3, 4, 5]);
  const springNow = Date.parse('2027-01-16T12:00:00-05:00');
  const spring = model.dashboardStudies(rows, springNow);
  assert.equal(spring.semester.label, '2027 Spring');
  assert.deepEqual(spring.past.map(s => s.id), [3]);
  assert.deepEqual(spring.current.map(s => s.id), [4, 5]);
  assert.equal(model.studyStatus(spring.current[0], springNow), 'Upcoming');
  assert.deepEqual(spring.calendar.map(s => s.id), [4, 5, 3]);
});
test('status colors have a shared meaning and deadlines use local hours and minutes', () => {
  assert.equal(model.studyStatusTone('Completed'), 'completed');
  assert.equal(model.studyStatusTone('Available'), 'pending');
  assert.equal(model.studyStatusTone('Ended'), 'overdue');
  assert.notEqual(model.studyStatusTone('Available'), model.studyStatusTone('Completed'));
  assert.equal(model.studyDueTime('2026-11-13T04:59:00Z', 'America/New_York'), '11:59 pm');
  assert.equal(model.studyDueTime('2026-11-12T21:10:00Z', 'America/New_York'), '4:10 pm');
  assert.equal(model.studyDueTime('2026-11-12T21:10:00Z', 'Asia/Shanghai'), '5:10 am');
});

test('all statuses use exactly three colors, with completion winning over expiry', () => {
  const cases = [
    ['Completed', 'completed'],
    ['Ended', 'overdue'],
    ['Available', 'pending'],
    ['Upcoming', 'pending'],
    ['Status unavailable', 'pending'],
  ];
  for (const [status, tone] of cases) assert.equal(model.studyStatusTone(status), tone);
  assert.deepEqual([...new Set(cases.map(([status]) => model.studyStatusTone(status)))].sort(), ['completed', 'overdue', 'pending']);
  const expired = { end_datetime_utc: '2026-11-01T12:00:00Z' };
  assert.equal(model.studyStatusTone(model.studyStatus(dashboard(1, expired), now)), 'overdue');
  assert.equal(model.studyStatusTone(model.studyStatus(dashboard(1, { ...expired, startedAt: '2026-10-01', completedAt: '2026-10-02' }), now)), 'completed');
});

test('status filtering forms a union, preserves order and leaves the source unchanged', () => {
  const rows = [
    dashboard(1, { startedAt: '2026-11-01' }),
    dashboard(2, { startedAt: '2026-11-01', completedAt: '2026-11-02' }),
    dashboard(3, { end_datetime_utc: '2026-11-01' }),
    dashboard(4, { end_datetime_utc: '2026-11-01', startedAt: '2026-10-31' }),
    dashboard(5, { start_datetime_utc: '2026-11-20' }),
  ];
  assert.deepEqual(model.filterStudiesByStatus(rows, [], now).map(s => s.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Available', 'Upcoming'], now).map(s => s.id), [1, 5]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Completed'], now).map(s => s.id), [2]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Ended'], now).map(s => s.id), [3, 4]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Completed', 'Ended'], now).map(s => s.id), [2, 3, 4]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Available', 'Upcoming', 'Completed', 'Ended'], now).map(s => s.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Available'], now).map(s => s.id), [1]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Upcoming'], now).map(s => s.id), [5]);
  assert.deepEqual(model.filterStudiesByStatus(rows, ['Ended'], now).map(s => s.id), [3, 4]);
  assert.deepEqual(rows.map(s => s.id), [1, 2, 3, 4, 5]);
});
