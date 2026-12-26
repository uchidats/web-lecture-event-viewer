// 「近くのホテル」: 会期・人数・条件からのリンク、対象の学会、お勧めの駅。Googleには接続しない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const context = vm.createContext({ document: { getElementById: () => null, addEventListener: () => {} }, console, setTimeout, clearTimeout, btoa, URL });
for (const file of ['venues.js', 'companies.js', 'events.js', 'hotel-search.js', 'script.js']) vm.runInContext(read(file), context, { filename: file });
const run = code => vm.runInContext(code, context);
const json = code => JSON.parse(run(`JSON.stringify(${code}) ?? 'null'`));
const call = (name, ...args) => json(`HotelSearch.${name}(${args.map(a => JSON.stringify(a)).join(',')})`);

// 前日から最終日まで。会期中は今日から。残りがなければなし。
const event = { date: '2027-01-29', endDate: '2027-01-31' };
assert.deepEqual(call('defaultStay', event, '2026-12-26'), { checkIn: '2027-01-28', nights: 3 });
assert.deepEqual(call('defaultStay', { date: '2027-03-01' }, '2026-12-26'), { checkIn: '2027-02-28', nights: 1 });
assert.deepEqual(call('defaultStay', event, '2027-01-30'), { checkIn: '2027-01-30', nights: 1 });
assert.equal(call('defaultStay', event, '2027-01-31'), null);
// 海外の学会は翌日に帰るので、最終日も泊まる。日本で開かれる国際学会は国内と同じ。
const abroad = { ...event, isConference: true, conferenceRegion: 'international', cityCountry: 'サンディエゴ / 米国' };
assert.deepEqual(call('defaultStay', abroad, '2026-12-26'), { checkIn: '2027-01-28', nights: 4 });
assert.deepEqual(call('defaultStay', abroad, '2027-01-31'), { checkIn: '2027-01-31', nights: 1 });
assert.deepEqual(call('defaultStay', { ...abroad, cityCountry: '京都市 / 日本' }, '2026-12-26'), { checkIn: '2027-01-28', nights: 3 });
assert.equal(call('defaultStay', { date: '未定' }, '2026-12-26'), null);

// 2026-12-26 に Google ホテルで、1名・日付・4.0以上・ビジネスホテル・安い順の表示を確認したリンク。
const url = call('googleHotelsUrl', { place: '東京国際フォーラム', checkIn: '2027-01-28', nights: 3, business: true });
assert.equal(url, 'https://www.google.com/travel/search?q=%E6%9D%B1%E4%BA%AC%E5%9B%BD%E9%9A%9B%E3%83%95%E3%82%A9%E3%83%BC%E3%83%A9%E3%83%A0%20%E5%91%A8%E8%BE%BA%E3%81%AE%E3%83%9B%E3%83%86%E3%83%AB&hl=ja&gl=jp&ts=CAESBgoCCAMQARoaEhgSEgoHCOsPEAEYHBIHCOsPEAEYHzICCAAqEAoKKAM6A0pQWVoBFxoAKAg&qs=CAE4DQ');
const bytes = options => Buffer.from(new URL(call('googleHotelsUrl', { place: 'x', checkIn: '2027-01-28', nights: 3, ...options })).searchParams.get('ts'), 'base64').toString('hex');
assert.equal((bytes({}).match(/0a020803/g) || []).length, 1, '1名が初期値');
assert.equal((bytes({ adults: 3 }).match(/0a020803/g) || []).length, 3);
assert.ok(!bytes({}).includes('5a0117') && bytes({ business: true }).includes('5a0117'));
assert.ok(bytes({}).endsWith('1a002808'), '評価4.0以上');
assert.ok(bytes({ checkIn: '2027-12-30' }).includes('08eb0f100c181e') && bytes({ checkIn: '2027-12-30' }).includes('08ec0f10011802'), '年をまたぐ');
assert.equal(new URL(call('googleHotelsUrl', { place: 'San Diego Convention Center', checkIn: '2027-04-01', nights: 4, domestic: false })).searchParams.get('q'), 'Hotels near San Diego Convention Center');
for (const wrong of [{ checkIn: '2027-02-30' }, { nights: 0 }, { nights: 15 }, { adults: 0 }, { adults: 5 }, { place: '' }]) {
  assert.equal(call('googleHotelsUrl', { place: 'x', checkIn: '2027-01-28', nights: 1, ...wrong }), null, JSON.stringify(wrong));
}

// 会場名、お勧めの駅、複数会場。
assert.equal(call('placeName', '大阪国際会議場（グランキューブ大阪）'), '大阪国際会議場');
assert.equal(call('placeName', 'ホテル プラム（横浜市）'), 'ホテル プラム 横浜市');
assert.equal(call('placeName', '東京国際フォーラム / Web同時配信'), '東京国際フォーラム');
const areas = venues => json(`HotelSearch.searchAreas({}, ${JSON.stringify(venues)}, venueMaster)`);
assert.deepEqual(areas(['国立京都国際会館']).map(a => a.label), ['京都駅 周辺', '国立京都国際会館 周辺']);
assert.match(areas(['国立京都国際会館'])[0].note, /約20分、徒歩5分/);
assert.equal(new URL(areas(['神戸国際会議場'])[0].routeUrl).searchParams.get('travelmode'), 'transit');
assert.deepEqual(areas(['神戸国際会議場', '神戸国際展示場 1号館']).map(a => a.note), ['神戸国際会議場まで ポートライナーで約10分、市民広場駅から徒歩', '', '']);
assert.deepEqual(areas(['大阪国際会議場（グランキューブ大阪）']).map(a => a.place), ['大阪国際会議場', '大阪駅']);
assert.deepEqual(areas(['会場A', '会場B', '会場A']).map(a => a.place), ['会場A', '会場B']);
for (const area of json('Object.values(venueMaster).flatMap(v => v.accommodation.recommendedAreas)')) {
  assert.ok(area.name && area.access && /^https:/.test(area.sourceUrl) && /^\d{4}-\d\d-\d\d$/.test(area.verifiedAt), area.name);
  assert.ok(!area.durationMinutes || area.durationMinutes.max <= 30, `${area.name}: 30分以内`);
}

// ボタンは、会場の決まった、これから泊まれる学会にだけ出す。
const shown = json('sampleEvents.map(e => ({ id: e.id, date: e.date, isConference: !!e.isConference, venue: getEventVenueName(e), physical: [getEventVenueName(e), ...(e.venues || []).map(v => v.name)].some(isPhysicalVenue), ended: isConferenceEnded(e), stay: HotelSearch.defaultStay(e), areas: getHotelSearchAreas(e).length, card: createEventCardHtml(e).includes(\'data-action="find-hotel"\') }))');
for (const e of shown) {
  assert.equal(e.card, e.areas > 0, e.id);
  assert.equal(e.card, e.isConference && !e.ended && !!e.stay && e.physical, e.id);
}
assert.equal(json('getHotelSearchAreas({ isConference: true, date: "2099-01-10", venue: "東京国際フォーラム" }).length'), 1);
assert.equal(json('getHotelSearchAreas({ date: "2099-01-10", venue: "東京国際フォーラム" }).length'), 0, '学会以外には出さない');
assert.equal(json('getHotelSearchAreas({ isConference: true, date: "2099-01-10", venue: "会場未定" }).length'), 0);

// 保存した人数と種類。壊れた値は初期値(1名・ビジネスホテル)に戻す。
const preference = saved => json(`HotelSearch.loadPreference({ getItem: () => ${JSON.stringify(saved)} })`);
assert.deepEqual(preference(null), { adults: 1, business: true });
assert.deepEqual(preference('{"adults":2,"business":false}'), { adults: 2, business: false });
assert.deepEqual(preference('{"adults":99,"business":"x"}'), { adults: 1, business: true });
assert.deepEqual(preference('{'), { adults: 1, business: true });
assert.deepEqual(json('HotelSearch.loadPreference({ getItem() { throw new Error("blocked"); } })'), { adults: 1, business: true });
assert.equal(json('[{conferenceRegion:"international",isConference:true,cityCountry:"京都市 / 日本"},{conferenceRegion:"international",isConference:true,cityCountry:"サンディエゴ / 米国"}].map(HotelSearch.isDomestic).join()'), 'true,false');

const html = read('index.html');
for (const id of ['hotel-search-modal', 'hotel-check-in', 'hotel-nights', 'hotel-adults', 'hotel-business', 'hotel-area-list', 'hotel-far-note', 'hotel-search-error']) assert.equal(html.split(`id="${id}"`).length, 2, id);
assert.ok(html.indexOf('src="hotel-search.js"') < html.indexOf('src="script.js"'));
console.log(`PASS: hotel search links, stay dates, ${shown.filter(e => e.card).length} conferences with a hotel button, recommended stations, preferences`);
