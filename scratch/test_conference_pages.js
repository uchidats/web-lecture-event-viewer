// 学会ごとのページ: すべての学会のページ、締切の書き方、受付状態、リンクの共有。通信はしない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildConferencePages, ROBOTS } = require('../scripts/conference-pages');
const { loadEvents } = require('../scripts/auto-updater/storage');
const { describeTime } = require('../deadline-calendar');
const { receptionStatus, pageUrl, share } = require('../conference-page');
const root = path.resolve(__dirname, '..'), read = name => fs.readFileSync(path.join(root, name), 'utf8');
const { events } = loadEvents(root), conferences = events.filter(event => event.isConference);
const pages = new Map(buildConferencePages(root, events, new Date('2026-12-26T03:00:00Z')).map(({ file, content }) => [file, content]));
const page = id => pages.get(`conferences/${id}/index.html`);
const unescape = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// どの学会にもページがあり、一覧と sitemap.xml に載っている。学会以外のページは作らない。
assert.equal(pages.size, conferences.length + 2);
const list = pages.get('conferences/index.html'), sitemap = pages.get('sitemap.xml');
for (const event of conferences) {
  const html = page(event.id), url = `https://medconf.jp/ophthalconf/conferences/${event.id}/`;
  assert.equal(unescape(html.match(/<h1>(.*?)<\/h1>/)[1]), event.title, event.id);
  assert.ok(unescape(html).includes(event.period || event.date), event.id);
  assert.ok(html.includes(`<link rel="canonical" href="${url}">`) && html.includes(`<meta property="og:url" content="${url}">`), event.id);
  assert.equal(list.split(`href="${event.id}/"`).length, 2, event.id); assert.equal(sitemap.split(`<loc>${url}</loc>`).length, 2, event.id);
  assert.ok(!/undefined|\[object|NaN|>null</.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), event.id);
  assert.equal(JSON.parse(html.match(/id="conference-data">(.*?)<\/script>/)[1]).event.id, event.id);
  const structured = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/);
  if (structured) { const data = JSON.parse(structured[1]); assert.deepEqual([data['@type'], data.name, data.startDate, data.url], ['Event', event.title, event.date, url]); assert.ok(data.location.address); }
  else assert.ok(/予定|未定/.test(event.period) || /未定/.test(event.cityCountry || '未定'), `${event.id}: 日程と開催地が決まっていれば構造化データを付ける`);
  const ids = [...html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, `${event.id}: id の重複`);
}
assert.match(ROBOTS, /^User-agent: \*\nAllow: \/\n/);
assert.throws(() => buildConferencePages(root, [{ ...conferences[0], id: 'a/../b' }]), /cannot be used/);

// 書き込まれた文字をタグとして扱わない。
const hostile = { ...conferences.find(event => event.id === 'oph-011'), title: '<img src=x onerror=1>"', subtitle: '</script><script>1', period: '<b>', eventOfficialUrl: 'javascript:alert(1)', officialUrl: 'https://user:pass@example.com/' };
const escaped = buildConferencePages(root, [hostile])[0].content;
assert.ok(!/<img src=x|<\/script><script>1|<b>|href="javascript:|href="[^"]*user:pass/.test(escaped));
assert.ok(!escaped.includes('公式サイトを開く'));

// 日時は年・曜日・時刻まで書き、海外の時刻には日本時間を添える。
const at = iso => Date.parse(iso), domestic = { region: '関東' }, abroad = { region: '海外' };
assert.deepEqual(describeTime(domestic, '2026-11-10T17:00', 'Asia/Tokyo'), { instant: at('2026-11-10T08:00:59.999Z'), text: '2026年11月10日(火) 17:00' });
assert.deepEqual(describeTime(domestic, '2027-01-14'), { instant: at('2027-01-14T14:59:59.999Z'), text: '2027年1月14日(木)' });
assert.deepEqual(describeTime(domestic, '2026-08-21', null, { end: false }), { instant: at('2026-08-20T15:00:00Z'), text: '2026年8月21日(金)' });
assert.deepEqual(describeTime(abroad, '2026-12-04T17:00', 'America/New_York'), { instant: at('2026-12-04T22:00:59.999Z'), text: '日本時間 2026年12月5日(土) 07:00（現地 2026年12月4日(金) 17:00）' });
assert.equal(describeTime(abroad, '2027-03-10', 'America/New_York').text, '2027年3月10日(水)（現地の日付）');
assert.equal(describeTime(abroad, '2027-03-10T12:00').text, '2027年3月10日(水) 12:00（現地時間）');
for (const none of [null, undefined, '', '未定', '2027-02-30']) assert.equal(describeTime(domestic, none), null);

// 演題募集の欄。状態ごとの書き分け。
const abstract = (abstractSubmission, rest = {}) => buildConferencePages(root, [{ ...hostile, title: 'x', subtitle: '', period: 'x', ...rest, abstractSubmission }])[0].content.match(/<h2 class="reception-head">演題募集[\s\S]*?(?=<h2>参加登録)/)[0];
const open = abstract({ status: 'open', startDate: '2026-12-01', deadline: '2027-02-01T12:00', timeZone: 'Asia/Tokyo', extended: true, url: 'https://example.com/a' });
assert.match(open, /hidden data-start="\d+" data-end="\d+" data-open="true"/); assert.match(open, /締切 2027年2月1日\(月\) 12:00（延長）/); assert.match(open, /href="https:\/\/example\.com\/a"/);
assert.match(abstract({ status: 'closed', deadline: null }), /<span class="reception-status closed">受付終了<\/span>/);
assert.match(abstract({ status: 'unknown', deadline: null }), /未発表、または未確認です。/);
assert.match(abstract({ status: 'unknown', deadline: '2027-02-01' }), /締切 2027年2月1日\(月\)<\/p><p>受付が始まっているかは未確認です。/);
assert.match(buildConferencePages(root, [{ ...hostile, registration: undefined, earlyBirdDeadline: '未定' }])[0].content, /<h2>参加登録<\/h2>\s*<div class="reception"><p>未発表、または未確認です。/);

// 受付状態は開いた時点で決まる。
const now = at('2026-12-26T03:00:00Z'), DAY = 86400000, status = options => { const s = receptionStatus(options, now); return s && `${s.kind} ${s.text}`; };
assert.equal(status({ start: now - DAY, end: now + 36.5 * DAY }), 'open 受付中・あと36日');
assert.equal(status({ start: now - DAY, end: now + DAY / 2 }), 'open 受付中・残り24時間以内');
assert.equal(status({ start: now - 9 * DAY, end: now - 1 }), 'closed 締切済');
assert.equal(status({ start: now + 1, end: now + DAY }), 'upcoming 受付前');
assert.equal(status({ start: now - 1 }), 'open 受付中');
assert.equal(status({ end: now + 2 * DAY }), 'open 締切まであと2日');
assert.equal(status({ end: now + 2 * DAY, open: true }), 'open 受付中・あと2日');
assert.equal(status({}), null);

// 終了した学会のページも残り、一覧では分けて載る。
assert.ok(list.indexOf('href="oph-011/"') < list.indexOf('終了した学会'));
const later = buildConferencePages(root, events, new Date(Date.parse(conferences.find(event => event.id === 'oph-011').endDate) + 15 * 3600000)).find(({ file }) => file === 'conferences/index.html').content;
assert.ok(later.indexOf('href="oph-011/"') > later.indexOf('終了した学会'));

// 共有: スマートフォンは共有画面、それ以外はコピー。
async function sharing() {
  const event = { id: 'oph-011', title: '第131回 日本眼科学会総会' }, url = pageUrl('oph-011');
  const run = async ({ coarse, share: open, write }) => {
    const calls = [], keep = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { ...(open ? { share: async data => { calls.push(data); await open(); } } : {}), clipboard: { writeText: async text => { calls.push(text); await write?.(); } } } });
    globalThis.matchMedia = () => ({ matches: coarse });
    try { return [await share(event), calls]; } finally { Object.defineProperty(globalThis, 'navigator', keep); delete globalThis.matchMedia; }
  };
  const fail = name => async () => { throw Object.assign(new Error(name), { name }); };
  assert.deepEqual(await run({ coarse: true, share: async () => {} }), ['shared', [{ title: event.title, url }]]);
  assert.deepEqual(await run({ coarse: true, share: fail('AbortError') }), ['cancelled', [{ title: event.title, url }]]);
  assert.deepEqual(await run({ coarse: true, share: fail('NotAllowedError') }), ['copied', [{ title: event.title, url }, url]]);
  assert.deepEqual(await run({ coarse: false, share: async () => {} }), ['copied', [url]]);
  assert.deepEqual(await run({ coarse: false, write: fail('NotAllowedError') }), ['failed', [url]]);
}

// ページのボタンとダイアログは、conference-page.js が使う id と一致する。
const sample = page('oph-011'), used = [...read('conference-page.js').matchAll(/'(conference-[a-z-]+)'/g)].map(match => match[1]);
assert.ok(used.length >= 8);
for (const id of used) assert.equal(sample.split(`id="${id}"`).length, 2, id);
const index = read('index.html');
assert.ok(index.indexOf('src="conference-page.js"') > 0 && index.indexOf('src="conference-page.js"') < index.indexOf('src="script.js"'));
assert.match(index, /<meta name="description" content="[^"]{40,}">/); assert.match(index, /href="conferences\/"/);
const png = fs.readFileSync(path.join(root, 'ogp.png')); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);

sharing().then(() => console.log(`PASS: ${conferences.length} conference pages, list, sitemap, escaping, Japan times, reception status, sharing`)).catch(error => { console.error(error); process.exitCode = 1; });
