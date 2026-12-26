// 締切カレンダー: 対象の締切、日本時間への変換、配信ファイル(.ics)の形式、購読リンク、カードのボタン。外部には接続しない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const { FEEDS, listDeadlines, upcomingDeadlines, buildIcs, buildFeeds, googleTemplateUrl, subscriptionLinks } = require('../deadline-calendar');
const { events } = require('../scripts/auto-updater/storage').loadEvents(root);
const NOW = new Date('2026-12-26T00:00:00Z');

const conference = { id: 'x', title: '第1回 テスト学会', isConference: true, conferenceRegion: 'domestic', region: '関東', date: '2027-06-25', endDate: '2027-06-27', eventOfficialUrl: 'https://example.org/' };
const one = (abstractSubmission, extra = {}) => listDeadlines({ ...conference, ...extra, abstractSubmission })[0];
const periods = list => listDeadlines({ ...conference, registration: { timeZone: 'Asia/Tokyo', periods: list } });

// 国内の締切: 時刻があれば題名に出し、なければ補わない。
let entry = one({ deadline: '2027-02-01T12:00', timeZone: 'Asia/Tokyo', url: 'https://example.org/abstract' });
assert.equal(entry.title, '演題締切 12:00｜第1回 テスト学会');
assert.equal(entry.date, '2027-02-01'); assert.equal(entry.whenText, '2027年2月1日(月) 12:00');
assert.equal(entry.instant, Date.parse('2027-02-01T03:00Z')); assert.equal(entry.url, 'https://example.org/abstract');
entry = one({ deadline: '2027-02-05' });
assert.equal(entry.title, '演題締切｜第1回 テスト学会'); assert.equal(entry.instant, Date.parse('2027-02-05T14:59Z'), '時刻がなければその日の終わりまで');
assert.ok(entry.lines.includes('時刻は公式ページで確認してください。')); assert.equal(entry.url, 'https://example.org/');
assert.equal(one({ deadline: null, currentDeadline: '2027-02-06 17:00' }).title, '演題締切 17:00｜第1回 テスト学会');

// 海外の締切: 日本時間を示し、公式の日付と日本時間の日付の早いほうに置く。
const abroad = { region: '海外', conferenceRegion: 'international' };
entry = one({ deadline: '2027-01-19T23:59', timeZone: 'Etc/UTC' }, abroad);
assert.equal(entry.date, '2027-01-19'); assert.equal(entry.title, '演題締切(日本時間 1/20 08:59)｜第1回 テスト学会');
assert.ok(entry.lines.includes('公式の表記: 2027年1月19日(火) 23:59(協定世界時)'));
entry = one({ deadline: '2027-03-01T23:59', timeZone: 'America/New_York' }, abroad);
assert.equal(entry.date, '2027-03-01'); assert.match(entry.title, /日本時間 3\/2 13:59/);
assert.match(one({ deadline: '2027-04-01T23:59', timeZone: 'America/New_York' }, abroad).title, /日本時間 4\/2 12:59/, '夏時間');
entry = one({ deadline: '2027-01-20T01:00', timeZone: 'Pacific/Auckland' }, abroad);
assert.equal(entry.date, '2027-01-19', '日本のほうが早い日付になる地域'); assert.equal(entry.title, '演題締切(日本時間 21:00)｜第1回 テスト学会');
entry = one({ deadline: '2027-01-20', timeZone: 'Etc/UTC' }, abroad);
assert.equal(entry.title, '演題締切(現地の日付)｜第1回 テスト学会'); assert.equal(entry.date, '2027-01-20');
entry = one({ deadline: '2027-01-20T17:00' }, abroad);
assert.equal(entry.title, '演題締切(現地時間 17:00)｜第1回 テスト学会', '時間帯が不明なら日本時間に直さない');
assert.equal(entry.instant, Date.parse('2027-01-21T05:00Z'), '不明なときは、最も遅い地域で過ぎるまで残す');

// 参加登録: 当日参加の受付、会期に入ってからの期限、締切日のない受付は対象外。
const list = periods([
  { label: '早期登録', deadline: '2027-04-05T15:00', category: 'early', advanceEligible: true, sourceUrl: 'https://example.org/reg' },
  { label: '事前登録', deadline: '2027-05-20', category: 'regular', advanceEligible: true },
  { label: '追加登録', deadline: '2027-06-01', category: 'regular', advanceEligible: null },
  { label: '通常登録', deadline: '2027-06-27', category: 'regular', advanceEligible: true },
  { label: '初日まで', deadline: '2027-06-25', category: null, advanceEligible: null },
  { label: '当日登録', deadline: '2027-06-20', category: 'onsite', advanceEligible: false },
  { label: '締切なし', start: '2027-04-06', category: 'regular', advanceEligible: true }]);
assert.deepEqual(list.map(e => e.title), ['早期登録締切 15:00｜第1回 テスト学会', '参加登録締切｜第1回 テスト学会', '参加登録締切｜第1回 テスト学会']);
assert.deepEqual(list.map(e => e.uid), ['x-registration-early@medconf.jp', 'x-registration-regular@medconf.jp', 'x-registration-regular-2@medconf.jp']);
assert.equal(list[0].detail, '早期登録'); assert.equal(list[0].url, 'https://example.org/reg');

// 誤った値、会期より後の演題締切、学会以外からは作らない。
for (const deadline of ['', null, '未定', '2027-02-30', '2027-02-01T25:00', '2027-07-01', '締切済']) assert.equal(one({ deadline }), undefined, String(deadline));
assert.deepEqual(listDeadlines({ ...conference, isConference: false, abstractSubmission: { deadline: '2027-02-01' } }), []);
assert.equal(one({ deadline: '2027-02-01', url: 'javascript:alert(1)' }).url, 'https://example.org/', '安全でないURLは使わない');
const timed = { ...conference, abstractSubmission: { deadline: '2027-02-01T12:00' } };
assert.equal(upcomingDeadlines(timed, Date.parse('2027-02-01T03:00Z')).length, 1); assert.equal(upcomingDeadlines(timed, Date.parse('2027-02-01T03:01Z')).length, 0);
// 延長しても同じ予定として扱われる。
assert.equal(one({ deadline: '2027-02-01' }).uid, one({ deadline: '2027-02-15' }).uid);

// iCalendarの形式。
function parse(text) {
  assert.ok(text.endsWith('END:VCALENDAR\r\n')); assert.ok(!/[^\r]\n/.test(text), '改行はCRLF');
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `75オクテット以内: ${line}`);
  const lines = text.replace(/\r\n /g, '').split('\r\n'), blocks = [];
  let current = null, alarm = false;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = { alarms: [] }; blocks.push(current); } else if (line === 'END:VEVENT') current = null;
    else if (line === 'BEGIN:VALARM') alarm = true; else if (line === 'END:VALARM') alarm = false;
    else if (current) { const at = line.indexOf(':'); assert.ok(at > 0, line); if (alarm) { if (line.startsWith('TRIGGER')) current.alarms.push(line.slice(at + 1)); } else current[line.slice(0, at)] = line.slice(at + 1); }
  }
  return { lines, blocks };
}
const single = parse(buildIcs([one({ deadline: '2026-12-31T12:00' }, { title: '学会; A, B\\C' })], { now: NOW })).blocks[0];
assert.equal(single.SUMMARY, '演題締切 12:00｜学会\\; A\\, B\\\\C');
assert.equal(single['DTSTART;VALUE=DATE'], '20261231'); assert.equal(single['DTEND;VALUE=DATE'], '20270101', '終日予定の終わりは翌日');
assert.equal(single.DTSTAMP, '20261226T000000Z'); assert.deepEqual(single.alarms, ['-P6DT15H', '-PT15H'], '1週間前と前日の午前9時');

// 配信ファイル: 国内と国際を合わせると「すべて」になり、UIDは重ならない。実データの締切がそのまま入る。
const feeds = Object.fromEntries(buildFeeds(events, NOW).map(feed => [feed.file, parse(feed.content)]));
assert.deepEqual(Object.keys(feeds), FEEDS.map(feed => feed.file));
const uids = file => feeds[file].blocks.map(block => block.UID), all = uids('calendar/deadlines.ics');
assert.equal(new Set(all).size, all.length);
assert.deepEqual([...uids('calendar/deadlines-domestic.ics'), ...uids('calendar/deadlines-international.ics')].sort(), [...all].sort());
for (const feed of FEEDS) { assert.ok(feeds[feed.file].lines.includes(`X-WR-CALNAME:${feed.name}`)); assert.ok(feeds[feed.file].lines.includes('REFRESH-INTERVAL;VALUE=DURATION:PT12H')); }
for (const event of events.filter(e => e.isConference)) {
  const deadline = event.abstractSubmission?.deadline;
  assert.equal(all.includes(`${event.id}-abstract@medconf.jp`), !!deadline && deadline.slice(0, 10) <= event.date, `${event.id}: 演題締切`);
}
for (const block of feeds['calendar/deadlines.ics'].blocks) assert.match(block.DESCRIPTION, /^締切: \d{4}年/);
assert.equal(buildFeeds(events, NOW)[0].content, buildFeeds([...events].reverse(), NOW)[0].content, '並び順が入力に左右されない');

// リンク。
const template = new URL(googleTemplateUrl(one({ deadline: '2026-12-31T12:00' })));
assert.equal(template.host, 'calendar.google.com'); assert.equal(template.searchParams.get('dates'), '20261231/20270101');
assert.equal(template.searchParams.get('text'), '演題締切 12:00｜第1回 テスト学会');
const links = subscriptionLinks('domestic');
assert.equal(links.url, 'https://medconf.jp/ophthalconf/calendar/deadlines-domestic.ics'); assert.equal(links.webcal, 'webcal://medconf.jp/ophthalconf/calendar/deadlines-domestic.ics');
assert.equal(new URL(links.google).searchParams.get('cid'), links.webcal);
assert.equal(subscriptionLinks('unknown').url, subscriptionLinks('all').url);

// カードのボタンは、これからの締切がある学会にだけ出す。
const context = vm.createContext({ document: { getElementById: () => null, addEventListener: () => {} }, console, setTimeout, clearTimeout, URL });
for (const file of ['venues.js', 'companies.js', 'events.js', 'deadline-calendar.js', 'script.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
const cards = JSON.parse(vm.runInContext(`JSON.stringify(sampleEvents.map(e => ({ id: e.id, button: createEventCardHtml(e).includes('data-action="add-deadline"') })))`, context));
const now = Date.now();
for (const { id, button } of cards) assert.equal(button, upcomingDeadlines(events.find(e => e.id === id), now).length > 0, id);

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), source = fs.readFileSync(path.join(root, 'deadline-calendar.js'), 'utf8');
for (const [, id] of source.matchAll(/get\('([a-z-]+)'\)/g)) assert.equal(html.split(`id="${id}"`).length, 2, id);
for (const id of ['open-deadline-calendar', 'close-deadline-calendar', 'dismiss-deadline-calendar']) assert.equal(html.split(`id="${id}"`).length, 2, id);
assert.ok(html.indexOf('src="deadline-calendar.js"') < html.indexOf('src="script.js"'));
console.log(`PASS: ${all.length} deadlines in the feed, Japan time conversion, iCalendar format, subscription links, ${cards.filter(c => c.button).length} cards with a deadline button`);
