const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({ console, URLSearchParams, AbortController, setTimeout, clearTimeout,
  document: { getElementById: () => null, addEventListener: () => {} } });
for (const file of ['venues.js', 'companies.js', 'events.js', 'google-calendar.js', 'script.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
}
const run = code => vm.runInContext(code, context);
const events = JSON.parse(run('JSON.stringify(sampleEvents)'));
const now = "new Date('2026-12-26T01:00:00Z')";
const ics = event => run(`buildIcsData(${JSON.stringify(event)}, ${now})`);
const unfold = text => text.replace(/\r\n /g, '');
const line = (text, name) => unfold(text).split('\r\n').find(l => l.startsWith(name));
const nextDay = date => new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
const compact = date => date.replace(/-/g, '');

// Every conference without fixed hours covers its whole period as all-day entries, never an invented 19:00-20:30.
const conferences = events.filter(e => e.isConference);
let allDay = 0;
for (const event of conferences) {
  const text = ics(event);
  if (/\d{1,2}:\d{2}/.test(event.time)) continue;
  allDay++;
  assert.equal(line(text, 'DTSTART'), `DTSTART;VALUE=DATE:${compact(event.date)}`, event.id);
  assert.equal(line(text, 'DTEND'), `DTEND;VALUE=DATE:${compact(nextDay(event.endDate || event.date))}`, event.id);
  assert.ok(!/T190000|T203000/.test(text), event.id);
  const url = new URL(run(`buildGoogleCalendarTemplateUrl(${JSON.stringify(event)})`));
  assert.equal(url.searchParams.get('dates'), `${compact(event.date)}/${compact(nextDay(event.endDate || event.date))}`, event.id);
  const official = event.eventOfficialUrl || event.officialUrl || '未登録';
  assert.ok(url.searchParams.get('details').includes(`公式URL: ${official}`), event.id);
}
assert.ok(allDay >= 60, `all-day conferences: ${allDay}`);

for (const event of events) {
  const text = ics(event);
  assert.ok(text.split('\r\n').every(l => Buffer.byteLength(l) <= 75), `${event.id}: line length`);
  assert.ok(!text.replace(/\r\n/g, '').includes('\n'), `${event.id}: only CRLF`);
  assert.equal(line(text, 'UID'), `UID:${event.id}@medconf.jp`);
  assert.equal(line(text, 'DTSTAMP'), 'DTSTAMP:20261226T010000Z');
}

const base = { id: 'fixture', title: '眼科講演', date: '2026-10-15', time: '19:00 - 20:00', region: '全国Web', venue: 'Web', description: '概要', sponsor: '主催', credits: '' };
assert.equal(line(ics(base), 'DTSTART'), 'DTSTART:20261015T100000Z', 'Stated hours stay a timed entry in the event time zone');
assert.equal(line(ics(base), 'DTEND'), 'DTEND:20261015T110000Z');
assert.equal(line(ics({ ...base, time: '19時から' }), 'DTSTART'), 'DTSTART;VALUE=DATE:20261015', 'Unreadable hours are not guessed');
assert.equal(line(ics({ ...base, date: '2026-12-31', endDate: '2027-01-02', time: '全日程' }), 'DTEND'), 'DTEND;VALUE=DATE:20270103', 'Year boundary');
assert.equal(line(ics({ ...base, title: 'A, B; C\\D' }), 'SUMMARY'), 'SUMMARY:A\\, B\\; C\\\\D');
assert.ok(line(ics({ ...base, description: '1行目\n2行目' }), 'DESCRIPTION').startsWith('DESCRIPTION:1行目\\n2行目\\n主催: 主催'));

// A phase without a published end is still open: it must not be announced as ended.
const iois = events.find(e => e.id === 'conf-int-iois-2027');
const view = (event, date) => run(`renderRegistrationHtml(${JSON.stringify(event)}, new Date('${date}'))`).replace(/<[^>]+>/g, '');
assert.equal(view(iois, '2027-03-31T12:00+09:00'), '事前参加登録：3月31日 締切');
assert.equal(view(iois, '2027-04-10T12:00+09:00'), '事前参加登録：4月1日開始');
const ended = { ...iois, registration: { type: 'domestic', timeZone: 'Asia/Tokyo', periods: [
  { label: '事前通常登録', start: '2026-08-21', deadline: '2026-11-19', category: 'regular', advanceEligible: true },
  { label: '当日登録', start: '2026-12-25', deadline: '2027-01-31', category: 'onsite', advanceEligible: false }] } };
assert.equal(view(ended, '2026-12-24T12:00+09:00'), '事前参加登録：11月19日 締切済');
assert.equal(view(ended, '2026-12-26T12:00+09:00'), '事前参加登録：11月19日 締切済', 'A closed advance registration stays marked as ended');
const nextYear = { ...ended, registration: { ...ended.registration, periods: [ended.registration.periods[0], { ...ended.registration.periods[1], label: '後期登録', category: 'regular', advanceEligible: null }] } };
assert.equal(view(nextYear, '2026-12-24T12:00+09:00'), '事前参加登録：11月19日 締切済後期登録：2026年12月25日開始／2027年1月31日締切');
console.log(`PASS: calendar export covers the whole period of ${allDay} conferences; escaping, folding, open-ended registration`);
