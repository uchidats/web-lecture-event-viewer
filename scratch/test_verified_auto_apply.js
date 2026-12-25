// A 98% score did not prevent two wrong deadlines on 2026-12-25. Values are applied unattended only when both readers agree.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadEvents } = require('../scripts/auto-updater/storage');
const { extractAbstract } = require('../scripts/auto-updater/deadline-evidence');
const { classifyDecision } = require('../scripts/gemini-monitor/classifier');
const { splitVerifiedChanges, sameDate } = require('../scripts/gemini-monitor/auto-apply-policy');
const { planRechecks, settleRechecks } = require('../scripts/gemini-monitor/recheck');
const { selectEventsForToday } = require('../scripts/gemini-monitor/scheduler');
const { GEMINI_RESPONSE_SCHEMA, SYSTEM_INSTRUCTION } = require('../scripts/gemini-monitor/gemini-analyzer');
const { composeEmail } = require('../scripts/gemini-monitor/notifier');
const { runGeminiMonitor } = require('../scripts/gemini-monitor/monitor');

for (const name of ['CLOUD_ACCESS_TOKEN', 'FIREBASE_SERVICE_ACCOUNT_KEY', 'SMTP_USER', 'SMTP_PASS', 'NOTIFICATION_EMAIL', 'GEMINI_API_KEY']) delete process.env[name];

const official = { same_event: true, source_quality: 'official_event_page', confidence: 0.98, mismatches: [], recommended_action: 'safe_auto_update' };
const page = (title, lines) => ({ url: 'https://example.jp/abstract.html', html: `<html><title>${title}</title>${lines.map(l => `<p>${l}</p>`).join('')}</html>` });

function testReader() { // Wording of the two official pages.
  const inflammation = { title: '第60回 日本眼炎症学会', date: '2027-07-09', eventOfficialUrl: 'https://example.jp/' };
  const shared = society => page('演題募集 | 眼炎症Week2027', [`${society}の演題登録は、合同開催である国際眼炎症学会（IOIS2027）にて受付をしております。`, 'なお、登録期間が 2027年1月15日（金） までとなっております。',
    '演題募集期間', '2027年1月28日（木）正午 ～', '3月31日（水）正午 ※予定',
    '第63回日本眼感染症学会・第15回日本涙道・涙液学会総会・第10回日本眼科アレルギー学会学術集会の3学会については、上記の期間、本ホームページより演題登録を受け付けております。']);
  assert.equal(extractAbstract(shared('第60回日本眼炎症学会'), inflammation).issue, 'abstract-not-applicable-other-conference-period');
  const infection = { ...inflammation, title: '第63回 日本眼感染症学会' };
  assert.equal(extractAbstract(shared('第60回日本眼炎症学会'), infection).value.deadline, '2027-03-31T12:00', 'The named societies keep the period');

  const iscev = { title: '第73回 日本臨床視覚電気生理学会', date: '2027-03-12', endDate: '2027-03-13', eventOfficialUrl: 'https://example.jp/' };
  const closed = period => page('演題募集 | 第73回日本臨床視覚電気生理学会', ['1. 演題募集期間', period, '演題募集を締め切りました']);
  assert.equal(extractAbstract(closed('演題登録期間：8月3日（月）～ <s>10月1日（木）</s> 演題募集期間を延長しました'), iscev).issue, 'abstract-extraction-failed', 'A start date is not a deadline');
  assert.equal(extractAbstract(closed('演題登録期間：8月3日（月）～10月28日（水）'), iscev).value.deadline, '2026-10-28');
  assert.equal(extractAbstract(closed('演題登録期間：10月28日（水）まで'), iscev).value.deadline, '2026-10-28');
}

function testPolicy() {
  assert.ok(sameDate('2027-02-01T12:00', '2027-02-01') && sameDate('2027-02-01T12:00', '2027年2月1日 正午'));
  assert.ok(!sameDate('2027-02-01T12:00', '2027-02-01T17:00') && !sameDate('2027-02-01', '2027-02-02') && !sameDate(null, null));

  const today = '2026-12-25';
  const blank = { id: 'a', title: '第5回 日本テスト学会', date: '2027-06-05', endDate: '2027-06-06', eventOfficialUrl: 'https://example.jp/',
    abstractSubmission: { status: 'unknown', startDate: null, deadline: null, url: null } };
  const officialAbstract = { startDate: '2026-11-25', deadline: '2027-02-10', url: 'https://example.jp/abstract.html', timeZone: 'Asia/Tokyo' };
  const decide = (reading, event = blank, extra = {}) => classifyDecision(event, { ...official, ...reading }, { todayStr: today, officialAbstract, ...extra });

  const agreed = decide({ abstract_deadline: '2027-02-10', abstract_start_date: '2026-11-25' });
  assert.ok(agreed.isAutoApplicable); assert.equal(agreed.guardedReviewChanges.length, 0);
  assert.equal(decide({ abstract_deadline: '2027-02-10' }).action, 'safe_auto_update');
  assert.equal(decide({ abstract_deadline: '2027-02-10', confidence: 0.94 }).structuredReason.code, 'low_confidence');
  for (const [reading, reason] of [[{ abstract_deadline: '2027-01-15' }, 'AI：2027-01-15'], [{}, '確認できなかった'], [{ abstract_deadline: 'null' }, '確認できなかった'],
    [{ abstract_deadline: '2027-02-10', abstract_start_date: '2026-12-01' }, '募集開始日']]) {
    const held = decide(reading);
    assert.equal(held.action, 'needs_review'); assert.ok(held.reason.includes(reason), held.reason);
    assert.ok(held.fieldChanges.every(c => c.validationReason), 'Every held change explains why');
  }
  const aiOnly = classifyDecision(blank, { ...official, abstract_deadline: '2027-01-15' }, { todayStr: today, abstractIssues: [{ reason: 'abstract-not-applicable-other-conference-period' }] });
  assert.equal(aiOnly.action, 'needs_review', 'One reading alone is announced, not applied'); assert.ok(aiOnly.reason.includes('AIの読み取りだけ'));

  const registered = { ...blank, abstractSubmission: { status: 'open', startDate: '2026-11-25', deadline: '2027-01-29', url: officialAbstract.url, timeZone: 'Asia/Tokyo' } };
  assert.equal(decide({ abstract_deadline: '2027-02-10' }, registered).action, 'needs_review', 'Rewriting a registered deadline needs a human even when both agree');
  const opening = { ...blank, abstractSubmission: { ...officialAbstract, status: 'upcoming' } };
  assert.equal(decide({}, opening).action, 'safe_auto_update', 'A status that follows from registered dates needs nobody');

  const period = (label, start, deadline) => ({ label, start, deadline });
  const after = { type: 'domestic', timeZone: 'Asia/Tokyo', periods: [period('早期参加登録', '2026-10-19T12:00', '2027-01-15T12:00'), period('後期参加登録', '2027-01-19T12:00', '2027-03-13T15:00')] };
  const registration = (before, reading) => splitVerifiedChanges(blank, [{ field: 'registration', before, after }], { registration_periods: reading }, { today });
  assert.equal(registration(null, [period('Early', '2026-10-19', '2027-01-15'), period('Late', undefined, '2027-03-13 15:00')]).verified.length, 1);
  assert.ok(registration(null, [period('早期参加登録', '2026-10-19', '2027-01-15')]).held[0].validationReason.includes('後期参加登録'));
  assert.equal(registration(null, undefined).held.length, 1);
  assert.equal(registration({ periods: [after.periods[0]] }, [period('後期', null, '2027-03-13')]).verified.length, 1, 'A phase added next to unchanged ones is a blank');
  assert.ok(registration({ periods: [period('早期参加登録', '2026-10-19T12:00', '2027-01-08T12:00')] }, after.periods).held[0].validationReason.includes('書き換える'));

  for (const field of ['abstract_start_date', 'registration_periods']) assert.ok(GEMINI_RESPONSE_SCHEMA.properties[field]);
  assert.ok(SYSTEM_INSTRUCTION.includes('independent reading') && SYSTEM_INSTRUCTION.includes('several societies'));
}

function testSchedule() {
  const abstract = deadline => [{ field: 'abstractSubmission.deadline', after: deadline }];
  assert.deepEqual(planRechecks(abstract('2027-02-10'), '2026-12-26'), ['2027-01-25', '2027-01-27']);
  assert.deepEqual(planRechecks(abstract('2027-01-15'), '2026-12-26'), ['2027-01-01'], 'No re-check after the deadline');
  assert.deepEqual(planRechecks([{ field: 'eventOfficialUrl', after: 'https://example.jp/' }], '2026-12-26'), ['2027-01-25']);
  assert.deepEqual(planRechecks([{ field: 'registration', after: { periods: [{ deadline: '2027-01-15T12:00' }, { deadline: '2027-03-13T15:00' }] } }], '2026-12-26'),
    ['2027-01-01', '2027-01-25', '2027-02-27']);
  assert.deepEqual(settleRechecks(['2027-01-01', '2027-02-27'], '2027-01-02', true), ['2027-02-27']);
  assert.deepEqual(settleRechecks(['2027-01-01'], '2027-01-02', false), ['2027-01-01'], 'An unreadable page is tried again');
  assert.deepEqual(settleRechecks(['2027-01-01'], '2027-01-08', false), []);
  const event = { id: 'a', title: 'a', isConference: true, date: '2027-06-05' };
  const select = rechecks => selectEventsForToday([event], '2027-01-01', { sources: { a: { nextCheckDate: '2027-01-05', rechecks } } }).selected.length;
  assert.deepEqual([select(['2027-01-01']), select(['2027-01-02']), select(undefined)], [1, 0, 0]);
}

async function testMonitor() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verified-apply-'));
  const names = 'abcdefg'.split('');
  const events = names.map(n => ({ id: n, title: `第5回 日本${n}学会総会`, date: '2027-06-12', endDate: '2027-06-13', isConference: true, venue: '会場', cityCountry: '東京', eventOfficialUrl: `https://${n}.example.jp/` }));
  fs.writeFileSync(path.join(root, 'events.js'), `const sampleEvents = ${JSON.stringify(events, null, 2)};\n`);
  let calls = 0, answer = () => ({ abstract_deadline: '2027-02-10' });
  const run = today => { calls = 0; return runGeminiMonitor({ root, today, apply: true, offline: true, token: null, verifyUpdates: () => ({ passed: true, results: [] }),
    getPage: async p => ({ url: p.url, httpStatus: 200, html: `<html><title>第5回 日本${new URL(p.url).hostname[0]}学会総会</title>` +
      (p.url.endsWith('abstract.html') ? '<p>演題募集期間</p><p>2026年12月1日～2027年2月10日</p>' : '<a href="abstract.html">演題募集</a>') + '</html>' }),
    mockAnalyzer: async event => { calls++; return { ...official, ...answer(event.id) }; } }); };
  const deadlines = () => loadEvents(root).events.map(e => e.abstractSubmission?.deadline || null);

  answer = id => ({ abstract_deadline: id === 'g' ? '2027-01-15' : '2027-02-10' });
  const first = await run('2026-12-26');
  assert.equal(first.metrics.autoAppliedCount, 6, 'Six verified blanks pass the limit of five');
  assert.equal(first.metrics.massChangeSafeguardTriggered, false);
  assert.deepEqual(deadlines(), [...Array(6).fill('2027-02-10'), null]);
  assert.deepEqual(first.report.adminVisibleItems.map(i => i.eventId), ['g'], 'Only the disagreement is left to a human');
  const mail = composeEmail({ ...first.report, notification: { newItems: first.report.adminVisibleItems } });
  assert.equal(mail.subject, '【OphthalConf】自動更新6件／新しい要確認1件');
  assert.ok(mail.body.includes('確認が必要な理由：演題締切の読み取りが一致しないため（プログラム：2027-02-10／AI：2027-01-15）'));

  const state = () => JSON.parse(fs.readFileSync(path.join(root, 'reports/gemini-monitor-state.json'), 'utf8')).sources;
  assert.deepEqual(state().a.rechecks, ['2027-01-25', '2027-01-27']); assert.equal(state().g.rechecks, undefined);

  answer = () => ({ abstract_deadline: '2027-02-10' });
  await run('2027-01-05');
  assert.equal(calls, 0, 'Unchanged pages stay cheap between re-checks');
  const same = await run('2027-01-25');
  assert.equal(calls, 6, 'The re-check reads unchanged pages again');
  assert.equal(same.report.adminVisibleItems.length + same.report.deferredReviewItems.length, 0, 'The same result is silent');
  assert.deepEqual(new Set(same.report.recheckItems.map(i => i.result)), new Set(['same']));
  assert.deepEqual(state().a.rechecks, ['2027-01-27']);

  answer = id => ({ abstract_deadline: id === 'b' ? '2027-02-17' : '2027-02-10' });
  const changed = await run('2027-01-27');
  assert.deepEqual(changed.report.adminVisibleItems.map(i => [i.eventId, i.fieldChanges[0].after]), [['b', '2027-02-17']]);
  assert.equal(changed.metrics.autoAppliedCount, 0); assert.deepEqual(deadlines()[1], '2027-02-10');
  assert.deepEqual(state().a.rechecks, []);
  fs.rmSync(root, { recursive: true, force: true });
}

function testEmail() {
  const after = { type: 'domestic', periods: [{ label: '早期登録', start: '2026-12-04T00:00', deadline: '2027-04-05T15:00' }, { label: '通常登録', deadline: '2027-06-27' }] };
  const { body } = composeEmail({ date: '2026-12-26', metrics: {}, adminVisibleItems: [{ eventId: 'a', confidence: 0.98, fieldChanges: [{ field: 'registration', before: null, after }] }] });
  assert.ok(body.includes('registration：未定 → 早期登録 2026-12-04 00:00～2027-04-05 15:00／通常登録 ～2027-06-27')); assert.ok(!body.includes('[object'));
}

(async () => {
  testReader(); testPolicy(); testSchedule(); await testMonitor(); testEmail();
  console.log('PASS: two incident pages, two-reader agreement, rewrites held, limit exemption, 30-day and pre-deadline re-checks, readable reasons');
})().catch(error => { console.error(error); process.exitCode = 1; });
