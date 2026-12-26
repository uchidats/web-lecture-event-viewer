// What the monitor reads from official pages: the text handed to the AI, extensions, and the record of both readings.
const assert = require('node:assert/strict');
const { loadFixtures, contextFor, score } = require('../scripts/evaluate-monitor-reading');
const extractor = require('../scripts/gemini-monitor/extractor');
const { dates, extractAbstract, extractRegistration } = require('../scripts/auto-updater/deadline-evidence');
const { sameDate, extensionReadByAi } = require('../scripts/gemini-monitor/auto-apply-policy');
const { classifyDecision } = require('../scripts/gemini-monitor/classifier');
const { analyzeEventWithGemini, cleanReading, GEMINI_RESPONSE_SCHEMA } = require('../scripts/gemini-monitor/gemini-analyzer');

const fixtures = loadFixtures();
assert.ok(fixtures.length >= 18);
let given = 0;
for (const fixture of fixtures) {
  const { event, expected } = fixture;
  const text = contextFor(extractor, fixture).summaryPromptText;
  const found = text.split('\n').flatMap(line => dates(line, event)).map(d => d.value).filter(Boolean);
  const wanted = [[].concat(expected.abstractDeadline).at(-1), expected.abstractStart,
    ...expected.periods.flatMap(p => [p.start, p.deadline])].filter(Boolean);
  for (const date of wanted) { assert.ok(found.some(d => d.slice(0, 10) === date.slice(0, 10)), `${event.id}: ${date} is missing from the text for the AI`); given++; }
  assert.ok(text.length < 24000, `${event.id}: ${text.length} characters`);

  // The rule-based reader may stay silent, but what it reads must be right.
  const top = { url: fixture.url, html: fixture.main };
  for (const page of fixture.pages) {
    const abstract = extractAbstract(page, event, top).value;
    if (abstract) {
      assert.ok([].concat(expected.abstractDeadline).some(d => d && sameDate(abstract.deadline, d)), `${event.id}: program read ${abstract.deadline}`);
      if (abstract.startDate && expected.abstractStart) assert.ok(sameDate(abstract.startDate, expected.abstractStart), event.id);
    }
    for (const period of extractRegistration(page, event, top).value?.periods || []) {
      const same = expected.periods.find(p => p.label === period.label);
      if (same) assert.ok((!same.deadline || sameDate(period.deadline, same.deadline)) && (!same.start || sameDate(period.start, same.start)), `${event.id}: ${period.label}`);
    }
  }
}

const iois = fixtures.find(f => f.event.id === 'conf-int-iois-2027');
const ioisText = contextFor(extractor, iois).summaryPromptText;
assert.ok(ioisText.includes('Submission will close on January 15, 2027'), 'Words keep their spaces');
assert.ok(!ioisText.includes('IOIS 2025 Congress Registration'), 'A page titled for another year is not evidence');

// Extensions, struck-through dates and notices that there is none.
const event = { id: 'x', title: '第9回 試験学会総会', date: '2027-06-01', endDate: '2027-06-02', eventOfficialUrl: 'https://example.org/9/' };
const page = body => ({ url: 'https://example.org/9/abstract.html', html: `<title>第9回 試験学会総会</title><h2>演題募集期間</h2>${body}` });
const deadline = body => extractAbstract(page(body), event).value?.deadline;
const period = '<p>2026年9月9日(水)～2026年11月11日(水)正午まで</p>';
assert.equal(deadline(period), '2026-11-11T12:00');
assert.equal(deadline(`${period}<p>11月18日(水)正午まで延長しました。</p><p>11月25日(水)正午まで延長しました。</p>`), '2026-11-25T12:00');
assert.equal(deadline('<p>2026年9月10日(木)～2026年11月5日(木)正午 11月12日(木)正午 ※延長しました</p>'), '2026-11-12T12:00');
assert.equal(deadline(`${period}<p>※12月10日(木)以降の募集の延長はありません。</p>`), '2026-11-11T12:00');
assert.equal(deadline('<p>2026年9月9日(水)～<span style="text-decoration: line-through;">2026年11月11日(水)</span> 2026年11月20日(金)</p>'), '2026-11-20');
assert.equal(deadline('<p>2026年12月1日(火)～2026年12月25日(金)</p><p>1月8日(金)まで延長しました。</p>'), '2027-01-08', 'An extension into the next year');

// A note beside the printed period tells when registration really opens.
const onsite = note => require('../scripts/auto-updater/deadline-evidence').extractRegistration({ url: 'https://example.org/9/registration.html', html: `<title>第9回 試験学会総会</title><h2>参加登録期間</h2><table><tr><th>事前登録</th><td>2026年8月21日（金）〜 <span style="text-decoration:line-through;">11月12日（木）</span><br><strong>11月19日（木）まで延長いたしました</strong></td></tr><tr><th>当日登録</th><td>2027年6月1日（火）〜6月2日（水）${note}</td></tr></table>` }, event).value.periods.map(p => `${p.start}~${p.deadline}`);
assert.deepEqual(onsite(''), ['2026-08-21~2026-11-19', '2027-06-01~2027-06-02']);
assert.deepEqual(onsite('<span>※12月25日（金）から登録開始</span>'), ['2026-08-21~2026-11-19', '2026-12-25~2027-06-02']);
assert.deepEqual(onsite('<span>※2027年4月1日より受付開始</span>'), ['2026-08-21~2026-11-19', '2027-04-01~2027-06-02']);
assert.deepEqual(onsite('<span>※5月20日（木）から参加証を発送</span>'), ['2026-08-21~2026-11-19', '2027-06-01~2027-06-02'], 'Other notes do not move the start');
const terms = require('../scripts/auto-updater/deadline-evidence').extractRegistration({ url: 'https://example.org/9/registration.html', html: '<title>第9回 試験学会総会</title><h2>参加登録期間</h2><h3>前期登録期間</h3><p>2026年12月23日（水）12:00～<br>2027年3月15日（月）12:00</p><h3>後期登録期間</h3><p>2027年3月15日（月）12:00～<br>2027年6月1日（火）17:00</p>' }, event).value.periods;
assert.deepEqual(terms.map(p => [p.label, p.start, p.deadline, p.category, p.advanceEligible]), [['前期登録', '2026-12-23T12:00', '2027-03-15T12:00', 'early', true], ['後期登録', '2027-03-15T12:00', '2027-06-01T17:00', 'regular', null]]);

// A later deadline that only the AI can read goes to a human while it can still be met, and is never applied.
const stored = { ...event, abstractSubmission: { status: 'open', startDate: '2026-09-09', deadline: '2026-12-15', url: 'https://example.org/9/abstract.html' } };
const read = abstract_deadline => ({ abstract_deadline });
assert.equal(extensionReadByAi(stored, read('2026-12-21T14:00'), '2026-12-16').after, '2026-12-21T14:00');
assert.equal(extensionReadByAi(stored, read('2026-12-21'), '2026-12-26'), null, 'Too late to matter');
assert.equal(extensionReadByAi(stored, read('2026-12-10'), '2026-12-01'), null, 'Earlier is not an extension');
assert.equal(extensionReadByAi(stored, read('2026-12-15T17:00'), '2026-12-01'), null, 'Only a time was added');
assert.equal(extensionReadByAi(stored, read(null), '2026-12-01'), null);
const answer = { same_event: true, confidence: 0.98, source_quality: 'official_event_page', mismatches: [], severity: 'none', recommended_action: 'no_change', reason: '' };
const decision = classifyDecision(stored, { ...answer, abstract_deadline: '2026-12-21T14:00' },
  { todayStr: '2026-12-16', sourceUrl: event.eventOfficialUrl, officialAbstract: { startDate: '2026-09-09', deadline: '2026-12-15', url: stored.abstractSubmission.url } });
assert.equal(decision.action, 'needs_review');
assert.equal(decision.isAutoApplicable, false);
assert.match(decision.reason, /締切延長の可能性/);
assert.equal(classifyDecision(stored, { ...answer, abstract_deadline: '2026-12-15' },
  { todayStr: '2026-12-10', sourceUrl: event.eventOfficialUrl, officialAbstract: { startDate: '2026-09-09', deadline: '2026-12-15', url: stored.abstractSubmission.url } }).action, 'no_change');

// The answer format: dates cannot be left out, and stray text never becomes a date.
for (const key of ['date_quotes', 'abstract_start_date', 'abstract_deadline', 'registration_periods']) assert.ok(GEMINI_RESPONSE_SCHEMA.required.includes(key), key);
assert.deepEqual(GEMINI_RESPONSE_SCHEMA.properties.registration_periods.items.required, ['label', 'start', 'deadline']);
assert.deepEqual([...GEMINI_RESPONSE_SCHEMA.propertyOrdering].sort(), Object.keys(GEMINI_RESPONSE_SCHEMA.properties).sort());
assert.deepEqual(cleanReading({ abstract_deadline: '2026-11-25T12:00:00+09:00', abstract_start_date: 'null', reason: 'r', registration_periods: [
  { label: '早期', start: '2026-10-19T12:00 placeholder? no', deadline: null }, { label: '通常', start: null, deadline: 'unknown' }] }),
{ abstract_deadline: '2026-11-25T12:00', abstract_start_date: null, reason: 'r', registration_periods: [{ label: '早期', start: '2026-10-19T12:00', deadline: null }] });
assert.equal(cleanReading({ abstract_deadline: '2026-13-01' }).abstract_deadline, null);
assert.deepEqual(cleanReading({ reason: 'r' }), { reason: 'r' });

// Scoring used by scripts/evaluate-monitor-reading.js.
const key = { abstractStart: '2026-12-01', abstractDeadline: '2027-02-01T12:00', periods: [{ label: '早期登録', start: '2026-12-01', deadline: '2027-01-04' }] };
const results = reading => score(key, reading, sameDate).map(i => i.result).join(',');
assert.equal(results({ abstract_deadline: '2027-02-01', abstract_start_date: '2026-12-01', registration_periods: [{ label: 'x', deadline: '2027-01-04' }] }), 'correct,correct,correct');
assert.equal(results({ abstract_deadline: '2027-03-31', registration_periods: [{ label: '早期登録', deadline: '2027-01-05' }] }), 'wrong,missed,wrong');
assert.equal(results({}), 'missed,missed,missed');

(async () => {
  // The stored deadline is not shown to the AI: its reading has to be its own.
  const original = globalThis.fetch;
  let body;
  globalThis.fetch = async (url, options) => { body = JSON.parse(options.body); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }) }; };
  try { await analyzeEventWithGemini({ ...stored, abstractSubmission: { deadline: '2026-12-13' } }, event.eventOfficialUrl, contextFor(extractor, { ...iois }), { apiKey: 'test' }); } finally { globalThis.fetch = original; }
  assert.ok(!body.contents[0].parts[0].text.includes('2026-12-13'));
  console.log(`PASS: ${given} official dates of ${fixtures.length} conferences reach the AI; extensions, other-year pages, independent reading, scoring`);
})().catch(error => { console.error(error); process.exitCode = 1; });
