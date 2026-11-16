// Seven active studies for reviewing Progress, Past, and multi-month Calendar.
// Only adds this batch's study/caption mappings; never creates participation.
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url !== 'https://pcqtipefoxzsdccgjwwa.supabase.co') throw new Error('Unexpected teaching database');
const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const source = 122;
const start = '2026-11-14T00:00:00-05:00';
const scenarios = [
  { key: '01', size: 3, end: '2026-11-18T16:10:00-05:00' },
  { key: '02', size: 4, end: '2026-11-22T23:59:00-05:00' },
  { key: '03', size: 6, end: '2026-11-29T17:00:00-05:00' },
  { key: '04', size: 8, end: '2026-12-06T23:59:00-05:00' },
  { key: '05', size: 9, end: '2026-12-13T16:10:00-05:00' },
  { key: '06', size: 10, end: '2026-12-20T23:59:00-05:00' },
  { key: '07', size: 12, end: '2027-01-10T23:59:00-05:00' },
];
const { data: sourceStudy, error: sourceError } = await client.from('studies').select('id,is_private').eq('id', source).single();
if (sourceError || sourceStudy.is_private !== false) throw new Error('Public source study unavailable');
const { data: sourceMappings, error: sourceMappingsError } = await client.from('study_caption_mappings')
  .select('caption_id,captions!inner(id,images(url))').eq('study_id', source).order('id').limit(100);
if (sourceMappingsError) throw new Error(sourceMappingsError.message);
const captions = [...new Set(sourceMappings.filter(m => m.captions?.images?.url).map(m => m.caption_id))];
if (captions.length < 12) throw new Error('Need at least 12 source captions with images');

for (const [index, scenario] of scenarios.entries()) {
  const slug = `semester-ux-test-2026-11-15-review-${scenario.key}`;
  const { data: matches, error: lookupError } = await client.from('studies').select('id,slug,start_datetime_utc,end_datetime_utc,is_private').eq('slug', slug);
  if (lookupError) throw new Error(lookupError.message);
  if (matches.length > 1) throw new Error('Duplicate study slug: ' + slug);
  let study = matches[0];
  if (!study) {
    const { data, error } = await client.from('studies').insert({
      slug, description: `Semester UX review: ${scenario.size} captions copied from public Study ${source}.`,
      start_datetime_utc: start, end_datetime_utc: scenario.end, is_private: false, is_hidden: false,
    }).select('id,slug,start_datetime_utc,end_datetime_utc,is_private').single();
    if (error) throw new Error(error.message);
    study = data;
  }
  if (study.is_private !== false || Date.parse(study.start_datetime_utc) !== Date.parse(start) || Date.parse(study.end_datetime_utc) !== Date.parse(scenario.end)) {
    throw new Error('Existing batch study was changed; refusing to overwrite: ' + study.id);
  }
  const expected = Array.from({ length: scenario.size }, (_, i) => captions[(index * 3 + i) % captions.length]);
  const { data: mappings, error: mappingError } = await client.from('study_caption_mappings').select('caption_id').eq('study_id', study.id);
  if (mappingError) throw new Error(mappingError.message);
  if (mappings.some(m => !expected.includes(m.caption_id))) throw new Error('Unexpected mappings in study ' + study.id);
  const missing = expected.filter(id => !mappings.some(m => m.caption_id === id));
  if (missing.length) {
    const { error } = await client.from('study_caption_mappings').insert(missing.map(caption_id => ({ study_id: study.id, caption_id })));
    if (error) throw new Error(`Mappings for Study ${study.id}: ${error.message}`);
  }
  const { data: verified, error: verifyError } = await client.from('study_caption_mappings').select('caption_id').eq('study_id', study.id);
  if (verifyError || verified.length !== scenario.size || new Set(verified.map(m => m.caption_id)).size !== scenario.size) {
    throw new Error('Mapping verification failed: ' + study.id);
  }
  console.log(JSON.stringify({ id: study.id, captions: scenario.size, dueEastern: scenario.end, start: study.start_datetime_utc, verified: true }));
}
