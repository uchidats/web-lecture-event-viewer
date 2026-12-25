// Regression for daily mail reduction: notation noise, guarded changes, partial apply, pending updates and send conditions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isNotationOnlyTitleChange } = require('../scripts/auto-updater/titles');
const { loadEvents } = require('../scripts/auto-updater/storage');
const { classifyDecision } = require('../scripts/gemini-monitor/classifier');
const { filterFieldChanges, splitUnresolved, reviewItemKeys } = require('../scripts/gemini-monitor/change-filter');
const { isolateFailingUpdates } = require('../scripts/gemini-monitor/safety-gate');
const { planNotification } = require('../scripts/gemini-monitor/notification-policy');
const { composeEmail } = require('../scripts/gemini-monitor/notifier');
const { runGeminiMonitor } = require('../scripts/gemini-monitor/monitor');
const { notifyWorkflowRun } = require('../scripts/send-gemini-monitor-notification');

// Never reach production Firestore or SMTP, even when the workflow provides credentials.
for (const name of ['CLOUD_ACCESS_TOKEN', 'FIREBASE_SERVICE_ACCOUNT_KEY', 'SMTP_USER', 'SMTP_PASS', 'NOTIFICATION_EMAIL']) delete process.env[name];

const temp = name => fs.mkdtempSync(path.join(os.tmpdir(), name));
const conference = (id, extra = {}) => ({ id, title: `第5回 日本${id}学会総会`, date: '2027-03-12', endDate: '2027-03-13', isConference: true,
  venue: '国立京都国際会館', cityCountry: '京都市（京都府） / 日本', eventOfficialUrl: `https://${id}.example.jp/`, ...extra });
const writeEvents = (root, events) => fs.writeFileSync(path.join(root, 'events.js'), `const sampleEvents = ${JSON.stringify(events, null, 2)};\n`);

function testTitles() {
  for (const [before, after] of [ // Proposals actually repeated by the monitor in November/December 2026.
    ['第5回 日本老視学会学術総会', '日本老視学会第5回学術総会'],
    ['APACRS 2027 Annual Meeting', '39th APACRS Annual Meeting'],
    ['World Glaucoma Congress 2027 (WGC 2027)', '12th World Glaucoma Congress'],
    ['APAO 2027 (42nd Asia-Pacific Academy of Ophthalmology Congress)', 'APAO 2027 - The 42nd Asia-Pacific Academy of Ophthalmology Congress'],
    ['SOE 2027 (European Society of Ophthalmology Congress)', 'SOE 2027'],
    ['第42回 JSCRS学術総会 (日本白内障屈折矯正手術学会)', '第42回JSCRS学術総会']
  ]) assert.ok(isNotationOnlyTitleChange(before, after, 2027), after);
  for (const [before, after] of [
    ['第5回 日本老視学会学術総会', '日本老視学会第6回学術総会'],
    ['第5回 日本老視学会学術総会', '第5回 日本老視学会学術総会（2028）'],
    ['World Glaucoma Congress 2027 (WGC 2027)', 'World Glaucoma Congress 2029'],
    ['APAO 2027 (42nd Asia-Pacific Academy of Ophthalmology Congress)', '43rd Asia-Pacific Academy of Ophthalmology Congress'],
    ['第46回 日本眼薬理学会', '第46回 日本神経眼科学会'],
    ['角膜カンファランス2027', '角膜カンファランス2027 (第51回日本角膜学会総会)']
  ]) assert.ok(!isNotationOnlyTitleChange(before, after, 2027), after);
}

function testFilter() {
  const today = '2026-12-25';
  const event = conference('alpha', { abstractSubmission: { status: 'open', startDate: '2026-08-03', deadline: '2026-10-28', url: null } });
  const run = (...changes) => filterFieldChanges(event, changes, today);
  assert.deepEqual(run({ field: 'cityCountry', after: 'Kyoto' }), { changes: [], guarded: [] });
  assert.equal(run({ field: 'cityCountry', after: 'Osaka' }).guarded.length, 1, 'A different or unknown English city needs a human');
  assert.equal(run({ field: 'cityCountry', after: '神戸市（兵庫県） / 日本' }).changes.length, 1);
  assert.equal(run({ field: 'venue', after: 'Kyoto International Conference Center' }).guarded.length, 1);
  assert.equal(run({ field: 'venue', after: '国立京都 国際会館' }).changes.length, 0);
  assert.equal(run({ field: 'abstractSubmission.status', before: 'open', after: 'closed' }).changes.length, 0, 'The site derives closed from the deadline');
  assert.equal(filterFieldChanges({ ...event, abstractSubmission: { ...event.abstractSubmission, status: 'upcoming', deadline: '2027-01-20' } },
    [{ field: 'abstractSubmission.status', before: 'upcoming', after: 'open' }], today).changes.length, 1, 'Opening is not derived and must be saved');
  // JSCEV 2027: the start date was read as the deadline.
  const backdated = run({ field: 'abstractSubmission.status', before: 'open', after: 'closed' },
    { field: 'abstractSubmission.deadline', before: '2026-10-28', after: '2026-08-03' }, { field: 'registration', before: null, after: { periods: [] } });
  assert.deepEqual(backdated.guarded.map(c => c.field), ['abstractSubmission.status', 'abstractSubmission.deadline']);
  assert.deepEqual(backdated.changes.map(c => c.field), ['registration']);
  assert.equal(run({ field: 'abstractSubmission.deadline', before: '2026-10-28', after: '2026-11-11' }).changes.length, 1, 'Extensions continue');

  const official = { same_event: true, source_quality: 'official_event_page', confidence: 0.98, recommended_action: 'safe_auto_update' };
  const quiet = classifyDecision(event, { ...official, official_title: '日本alpha学会第5回総会', city: 'Kyoto' }, { todayStr: today });
  assert.equal(quiet.action, 'no_change');
  const guarded = classifyDecision(event, { ...official, city: 'Osaka' }, { todayStr: today });
  assert.equal(guarded.action, 'needs_review');
  assert.equal(guarded.structuredReason.code, 'guarded_change');

  const { actionable, unresolved } = splitUnresolved([
    { eventId: 'a', fieldChanges: [{ field: 'abstractSubmission', after: null }] },
    { eventId: 'b', fieldChanges: [{ field: 'registration', after: null }, { field: 'venue', after: '新会場' }] },
    { eventId: 'c', fieldChanges: [], reason: 'URL未発見' }]);
  assert.deepEqual(actionable.map(i => [i.eventId, i.fieldChanges.length]), [['b', 1], ['c', 0]]);
  assert.deepEqual(unresolved.map(i => i.eventId), ['a', 'b']);
}

function testGate() {
  const root = temp('monitor-gate-');
  const events = ['alpha', 'beta', 'gamma'].map(id => conference(id));
  writeEvents(root, events);
  const original = fs.readFileSync(path.join(root, 'events.js'), 'utf8');
  let runs = 0;
  const check = dir => { runs++; const bad = loadEvents(dir).events.some(e => e.venue === 'BAD'); return { passed: !bad, results: [{ command: 'node suite.js', passed: !bad }] }; };
  assert.deepEqual(isolateFailingUpdates(root, original, { check }), { held: [], checked: false });
  writeEvents(root, events.map(e => ({ ...e, venue: '新会場' })));
  assert.deepEqual(isolateFailingUpdates(root, original, { check }).held, []);
  assert.equal(runs, 1, 'A healthy batch costs one suite run');
  writeEvents(root, events.map(e => ({ ...e, venue: e.id === 'beta' ? 'BAD' : '新会場' })));
  assert.deepEqual(isolateFailingUpdates(root, original, { check }).held, [{ eventId: 'beta', failedCheck: 'node suite.js' }]);
  assert.deepEqual(loadEvents(root).events.map(e => e.venue), ['新会場', '国立京都国際会館', '新会場'], 'Only the failing event is restored');
  writeEvents(root, events.map(e => (e.id === 'beta' ? { ...e, venue: 'BAD' } : e)));
  assert.equal(isolateFailingUpdates(root, original, { check }).held.length, 1);
  assert.equal(fs.readFileSync(path.join(root, 'events.js'), 'utf8'), original);
}

async function testMonitor() {
  const root = temp('monitor-pending-');
  const events = ['alpha', 'beta'].map(id => conference(id));
  writeEvents(root, events);
  let calls = 0, accept = false;
  const saved = (dir, id) => loadEvents(dir).events.find(e => e.id === id).abstractSubmission?.deadline || null;
  const run = today => runGeminiMonitor({ root, today, apply: true, offline: true, token: null,
    verifyUpdates: dir => { const bad = !accept && Boolean(saved(dir, 'beta')); return { passed: !bad, results: [{ command: 'node suite.js', passed: !bad }] }; },
    getPage: async page => ({ url: page.url, httpStatus: 200, html: `<html><title>第5回 日本${new URL(page.url).hostname.split('.')[0]}学会総会</title>` +
      (page.url.endsWith('abstract.html') ? '<p>演題募集期間</p><p>2026年12月1日～2027年1月20日</p>' : '<a href="abstract.html">演題募集</a>') + '</html>' }),
    mockAnalyzer: async () => { calls++; return { same_event: true, source_quality: 'official_event_page', confidence: 0.99, mismatches: [], severity: 'medium', recommended_action: 'safe_auto_update', abstract_deadline: '2027-01-20', reason: 'ok' }; } });
  const deadlines = () => ['alpha', 'beta'].map(id => saved(root, id));
  const state = () => JSON.parse(fs.readFileSync(path.join(root, 'reports/gemini-monitor-state.json'), 'utf8')).sources;

  const first = await run('2026-12-20');
  assert.deepEqual(deadlines(), ['2027-01-20', null]);
  assert.equal(first.metrics.autoAppliedCount, 1);
  assert.deepEqual(first.batchApplyResult.heldEvents.map(e => e.eventId), ['beta']);
  assert.ok(first.report.adminVisibleItems.some(i => i.eventId === 'beta' && i.structuredReason.code === 'safety_check_failed'));
  assert.deepEqual([state().alpha.lastUpdateOutcome, state().beta.lastUpdateOutcome], ['applied', 'held']);
  const history = JSON.parse(fs.readFileSync(path.join(root, 'reports/gemini-rollback-history.json'), 'utf8')).snapshots;
  assert.equal(history.find(s => s.eventId === 'beta').status, 'detected', 'A held update is not recorded as applied');
  assert.equal(history.find(s => s.eventId === 'alpha').status, 'applied');

  calls = 0; accept = true;
  await run('2026-12-21');
  assert.equal(calls, 1, 'Only the held update is evaluated again although no page changed');
  assert.deepEqual(deadlines(), ['2027-01-20', '2027-01-20']);
  calls = 0;
  await run('2026-12-22');
  assert.equal(calls, 0, 'Applied updates are not evaluated again');
}

async function testNotification() {
  const item = (eventId, after, extra = {}) => ({ eventId, eventName: `${eventId}学会`, confidence: 0.9, fieldChanges: [{ field: 'venue', before: null, after }], ...extra });
  const report = (items, extra = {}) => ({ date: '2026-12-25', metrics: {}, adminVisibleItems: items, workflowStatus: 'success', ...extra });
  const first = planNotification(report([item('a', '会場1')]), null, '2026-12-25');
  assert.ok(first.send);
  assert.ok(!planNotification(report([item('a', '会場1')]), first.memory, '2026-12-26').send, 'The same item is announced once');
  assert.ok(planNotification(report([item('a', '会場2')]), first.memory, '2026-12-26').send, 'A new value is announced');
  assert.ok(planNotification(report([item('a', '会場1')]), first.memory, '2027-05-30').send, 'Still open after 120 days: announced once more');
  assert.ok(!planNotification(report([]), null, '2026-12-25').send, 'Nothing to decide, no email');
  assert.deepEqual(reviewItemKeys({ eventId: 'a', fieldChanges: [], reason: 'text A', structuredReason: { code: 'x' } }), ['a|x'], 'Generated wording is not part of the identity');

  const many = planNotification(report([1, 2, 3, 4, 5].map(n => item(`v${n}`, 'x')), { deferredReviewItems: [item('d1', 'x')] }), null, '2026-12-25');
  assert.equal(many.newItems.length, 5); assert.equal(many.remainingNew, 1);
  const rest = planNotification(report([1, 2, 3, 4, 5].map(n => item(`v${n}`, 'x')), { deferredReviewItems: [item('d1', 'x')] }), many.memory, '2026-12-26');
  assert.deepEqual(rest.newItems.map(i => i.eventId), ['d1'], 'A deferred item is never hidden by older ones');

  const fail = planNotification(report([], { workflowStatus: 'failure' }), null, '2026-12-25');
  assert.ok(fail.send && fail.failureStarted);
  const still = planNotification(report([], { workflowStatus: 'failure' }), fail.memory, '2026-12-26');
  assert.ok(!still.send, 'A continuing failure is not repeated');
  const recovered = planNotification(report([]), still.memory, '2026-12-27');
  assert.ok(!recovered.send);
  assert.ok(planNotification(report([], { workflowStatus: 'failure' }), recovered.memory, '2026-12-28').send, 'A new failure after recovery is announced');

  const memoryPath = path.join(temp('monitor-memory-'), 'memory.json');
  const sent = [];
  const notify = (rep, sendEmail = async m => { sent.push(m); return { success: true }; }) => notifyWorkflowRun({ eventName: 'schedule', report: rep, workflowStatus: rep.workflowStatus,
    memoryPath, smtpUser: 'mock@example.invalid', smtpPass: 'mock', to: 'to@example.invalid', sendEmail });
  assert.equal((await notify(report([item('a', '会場1')]), async () => { throw new Error('smtp down'); })).sent, false);
  assert.ok(!fs.existsSync(memoryPath), 'An undelivered email is not remembered');
  assert.equal((await notify(report([item('a', '会場1')], { metrics: { autoAppliedCount: 2 } }))).sent, true);
  assert.equal(sent[0].subject, '【OphthalConf】自動更新2件／新しい要確認1件');
  assert.equal((await notify(report([item('a', '会場1')]))).reason, 'nothing_new');
  assert.equal(sent.length, 1);
  await notify(report([item('a', '会場1')], { workflowStatus: 'failure', metrics: { autoAppliedCount: 2 } }));
  assert.equal(sent[1].subject, '【OphthalConf】監視の実行に失敗しました');
  assert.ok(sent[1].body.includes('高信頼自動更新：0件'), 'A failed run saved nothing');

  const halted = composeEmail({ date: '2026-12-23', metrics: { autoAppliedCount: 0 }, wouldAutoUpdateCount: 6, adminVisibleItems: [item('a', 'x')] });
  assert.equal(halted.subject, '【OphthalConf】要確認1件', 'A halted batch is not reported as updated');
  assert.ok(halted.body.includes('未反映の自動更新候補：6件'));
}

function testWorkflows() {
  const read = name => fs.readFileSync(path.join(__dirname, '../.github/workflows', name), 'utf8');
  const monitor = read('gemini-monitor.yml');
  assert.ok(monitor.indexOf('- name: Remember announced items') > monitor.indexOf('- name: Send one final monitoring summary'));
  assert.ok(monitor.includes('NOTIFICATION_MEMORY_PATH: reports/gemini-monitor-notified.json'));
  const name = /^name: (.+?)\r?$/m.exec(monitor)[1];
  assert.ok(read('deploy-pages.yml').includes(`'${name}'`), 'Saved updates are deployed after the monitor run');
}

(async () => {
  testTitles(); testFilter(); testGate(); await testMonitor(); await testNotification(); testWorkflows();
  console.log('PASS: notation noise dropped, guarded changes held, partial apply, pending retry, one-time announcements and failure start only');
})().catch(error => { console.error(error); process.exitCode = 1; });
