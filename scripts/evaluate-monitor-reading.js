#!/usr/bin/env node
/*
 * Measure how well the monitor's AI reads known official pages (scratch/fixtures/monitor-reading).
 * It changes nothing: no events.js, no reports, no email.
 *   GEMINI_API_KEY=... node scripts/evaluate-monitor-reading.js [--code <repository root>] [--label <name>]
 * --code runs the reader of another checkout on the same pages, to compare two versions.
 */
const fs = require('node:fs');
const path = require('node:path');

const FIXTURES = path.join(__dirname, '..', 'scratch', 'fixtures', 'monitor-reading');
const CONCURRENCY = 3;

function loadFixtures() {
  return fs.readdirSync(FIXTURES).filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8')));
}

/** The text the AI receives, also for versions from before buildMonitoringContext existed. */
function contextFor(extractor, fixture) {
  if (extractor.buildMonitoringContext) return extractor.buildMonitoringContext(fixture.main, fixture.event, fixture.pages);
  const context = extractor.extractMonitoringContext(fixture.main, fixture.event);
  context.registrationPages = fixture.pages.map(p => {
    const c = extractor.extractMonitoringContext(p.html, fixture.event);
    return { url: p.url, registrationText: c.registrationText, abstractText: c.abstractText };
  });
  context.summaryPromptText += '\nOfficial one-hop registration/abstract pages:\n' + JSON.stringify(context.registrationPages);
  return context;
}

/** @returns {Array<{ item: string, result: 'correct'|'missed'|'wrong', expected: any, read: any }>} */
function score(expected, reading, sameDate) {
  const blank = value => !value || /^(?:null|none|unknown|n\/?a|未定)$/i.test(String(value).trim());
  const judge = (item, wanted, read) => {
    const options = Array.isArray(wanted) ? wanted : [wanted];
    const correct = options.some(o => (o === null ? blank(read) : !blank(read) && sameDate(read, o)));
    return { item, result: correct ? 'correct' : blank(read) ? 'missed' : 'wrong', expected: wanted, read: read || null };
  };
  const items = [judge('演題締切', expected.abstractDeadline, reading.abstract_deadline)];
  if (expected.abstractStart) items.push(judge('演題開始', expected.abstractStart, reading.abstract_start_date));
  const periods = Array.isArray(reading.registration_periods) ? reading.registration_periods : [];
  for (const period of expected.periods) {
    const key = period.deadline ? 'deadline' : 'start';
    const hit = periods.find(r => !blank(r[key]) && sameDate(r[key], period[key]));
    const startAgrees = !hit || !period.start || blank(hit.start) || sameDate(hit.start, period.start);
    const labelOf = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
    const named = periods.some(r => labelOf(r.label) === labelOf(period.label) && !blank(r[key]));
    items.push({ item: `参加登録 ${period.label}`, result: hit && startAgrees ? 'correct' : hit || named ? 'wrong' : 'missed',
      expected: `${period.start || ''}～${period.deadline || ''}`, read: periods.map(r => `${r.label} ${r.start || ''}～${r.deadline || ''}`).join(' / ') || null });
  }
  return items;
}

async function main() {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
  const code = path.resolve(arg('--code') || path.join(__dirname, '..'));
  const label = arg('--label') || '読み取りの正答率';
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) { console.log('GEMINI_API_KEY is not available: evaluation skipped.'); return; }
  const extractor = require(path.join(code, 'scripts/gemini-monitor/extractor'));
  const { analyzeEventWithGemini } = require(path.join(code, 'scripts/gemini-monitor/gemini-analyzer'));
  const { sameDate } = require('./gemini-monitor/auto-apply-policy');

  const queue = loadFixtures(), results = [];
  const worker = async () => {
    for (let fixture = queue.shift(); fixture; fixture = queue.shift()) {
      let reading = null, error = null;
      for (let attempt = 0; attempt < 3 && !reading; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, Math.min(error?.retrySeconds ? error.retrySeconds + 1 : 4 * attempt, 65) * 1000));
        try { reading = await analyzeEventWithGemini(fixture.event, fixture.url, contextFor(extractor, fixture), { apiKey }); error = null; } catch (e) { error = e; }
        if (/PerDay/i.test(error?.quota || '')) break; // waiting does not help
      }
      results.push({ id: fixture.event.id, error: error ? `${error.quota ? `${error.quota} ` : ''}${error.message}` : null, reason: reading?.reason || '', items: reading ? score(fixture.expected, reading, sameDate) : [] });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const all = results.flatMap(r => r.items), count = result => all.filter(i => i.result === result).length;
  const lines = [`## ${label}`, '', `正しい ${count('correct')} / ${all.length}（読み落とし ${count('missed')}、誤り ${count('wrong')}、応答なし ${results.filter(r => r.error).length}学会）`, '',
    '| 学会 | 項目 | 結果 | 正解 | AIの読み取り |', '|---|---|---|---|---|'];
  for (const r of results.sort((a, b) => a.id.localeCompare(b.id))) {
    if (r.error) lines.push(`| ${r.id} | - | 応答なし | - | ${r.error.replace(/\s+/g, ' ').slice(0, 300)} |`);
    for (const i of r.items) if (i.result !== 'correct') lines.push(`| ${r.id} | ${i.item} | ${i.result === 'missed' ? '読み落とし' : '誤り'} | ${[].concat(i.expected).map(x => x ?? 'なし').join(' または ')} | ${i.read || 'なし'} |`);
  }
  const text = lines.join('\n') + '\n';
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { loadFixtures, contextFor, score };
