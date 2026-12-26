// 「航空券」: 日程・空港・条件からのリンク、対象の学会、保存した条件。Googleには接続しない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const context = vm.createContext({ document: { getElementById: () => null, addEventListener: () => {} }, console, setTimeout, clearTimeout, btoa, URL });
for (const file of ['venues.js', 'companies.js', 'events.js', 'hotel-search.js', 'flight-search.js', 'script.js']) vm.runInContext(read(file), context, { filename: file });
const json = code => JSON.parse(vm.runInContext(`JSON.stringify(${code}) ?? 'null'`, context));
const call = (name, ...args) => json(`FlightSearch.${name}(${args.map(a => JSON.stringify(a)).join(',')})`);

// 前日に出て、最終日の翌日に帰る。開会当日は当日発。始まった学会はなし。
const event = { date: '2027-02-26', endDate: '2027-02-28' };
assert.deepEqual(call('defaultTrip', event, '2026-12-26'), { departure: '2027-02-25', lastDay: '2027-02-28', nextDay: '2027-03-01' });
assert.deepEqual(call('defaultTrip', { date: '2028-01-01' }, '2026-12-26'), { departure: '2027-12-31', lastDay: '2028-01-01', nextDay: '2028-01-02' });
assert.equal(call('defaultTrip', event, '2027-02-26').departure, '2027-02-26');
assert.equal(call('defaultTrip', event, '2027-02-27'), null);
assert.equal(call('defaultTrip', { date: '未定' }, '2026-12-26'), null);

// 2026-12-26 に人がブラウザで開いて確認したリンク。
const singapore = { departure: '2027-03-17', returnDate: '2027-03-22', to: ['SIN'] };
assert.equal(call('googleFlightsUrl', singapore), 'https://www.google.com/travel/flights/search?tfs=CBwQAhonEgoyMDI3LTAzLTE3agcIARIDSE5EagcIARIDTlJUcgcIARIDU0lOGicSCjIwMjctMDMtMjJqBwgBEgNTSU5yBwgBEgNITkRyBwgBEgNOUlRAAUgBcAGYAQE&hl=ja&gl=jp&curr=JPY');

// tfs を読み戻し、条件がそのまま入っていることを確かめる。
function decode(data) {
  const fields = []; let i = 0;
  const varint = () => { let value = 0, shift = 0, byte; do { byte = data[i++]; value += (byte & 127) * 2 ** shift; shift += 7; } while (byte > 127); return value; };
  while (i < data.length) { const key = varint(), length = varint(); if (key & 7) { fields.push([key >> 3, data.subarray(i, i + length)]); i += length; } else fields.push([key >> 3, length]); }
  return number => fields.filter(f => f[0] === number).map(f => f[1]);
}
function search(options) {
  const url = new URL(call('googleFlightsUrl', { ...singapore, ...options }));
  assert.match(url.searchParams.get('tfs'), /^[\w-]+$/);
  const all = decode(Buffer.from(url.searchParams.get('tfs'), 'base64url'));
  return { adults: all(8), cabin: all(9), trip: all(19), legs: all(3).map(leg => { const get = decode(leg), codes = n => get(n).map(p => { assert.deepEqual(decode(p)(1), [1]); return decode(p)(2)[0].toString(); }); return { date: get(2)[0].toString(), from: codes(13), to: codes(14) }; }) };
}
assert.deepEqual(search({ origin: 'osaka', to: ['LHR', 'LGW'], adults: 3, cabin: 'business' }), { adults: [1, 1, 1], cabin: [3], trip: [1],
  legs: [{ date: '2027-03-17', from: ['KIX'], to: ['LHR', 'LGW'] }, { date: '2027-03-22', from: ['LHR', 'LGW'], to: ['KIX'] }] });
assert.deepEqual(search({ cabin: 'premium' }).cabin, [2]);
for (const wrong of [{ departure: '2027-02-30' }, { returnDate: '2027-03-16' }, { returnDate: '' }, { to: [] }, { origin: 'x' }, { origin: 'constructor' }, { cabin: 'x' }, { adults: 0 }, { adults: 5 }]) {
  assert.equal(call('googleFlightsUrl', { ...singapore, ...wrong }), null, JSON.stringify(wrong));
}

// 330日より先は、検索できるようになる日を出す。
assert.equal(call('searchableFrom', '2027-11-21', '2026-12-26'), null);
assert.equal(call('searchableFrom', '2027-11-22', '2026-12-26'), '2026-12-27');
assert.equal(call('arrivalNote', '2027-04-06', true), '日本に着くのは4月7日(水)ごろです。');
assert.equal(call('arrivalNote', '2027-03-22', false), '日本に着くのは3月22日(月)か、夜発の便なら翌朝です。');

// 開催地から空港。
const place = (cityCountry, rest = {}) => call('destination', { isConference: true, conferenceRegion: 'international', cityCountry, ...rest });
assert.deepEqual(place('サンディエゴ（カリフォルニア州） / 米国').airports, ['SAN']);
assert.deepEqual(place('Singapore').airports, ['SIN']);
assert.deepEqual(place('Pattaya / Thailand').airports, ['BKK', 'DMK']);
assert.deepEqual(place('San Diego, CA').airports, ['SAN']);
for (const none of ['未定 / 欧州', '東京都 / 日本', 'どこにもない街 / 国', '', undefined]) assert.equal(place(none), null, String(none));
assert.equal(place('Singapore', { isConference: false }), null);
assert.equal(place('Singapore', { conferenceRegion: 'domestic' }), null);
const cities = json('FlightSearch.CITIES'), names = cities.flatMap(city => [city.name, city.en]);
assert.equal(new Set(names).size, names.length, '都市名の重複');
for (const airport of [...cities, ...json('Object.values(FlightSearch.ORIGINS)')].flatMap(c => c.airports)) assert.match(airport, /^[A-Z]{3}$/);

// ボタンは、開催地の空港が分かる、これからの海外学会にだけ出す。
const shown = json('sampleEvents.map(e => ({ id: e.id, city: e.cityCountry, abroad: !!e.isConference && !HotelSearch.isDomestic(e), trip: !!FlightSearch.defaultTrip(e), known: !!FlightSearch.destination(e), card: createEventCardHtml(e).includes(\'data-action="find-flight"\') }))');
for (const e of shown) assert.equal(e.card, e.abroad && e.trip && e.known, e.id);
const card = date => json(`createEventCardHtml({ ...sampleEvents.find(e => e.isConference), conferenceRegion: 'international', cityCountry: 'サンディエゴ / 米国', date: '${date}', endDate: '${date}' }).includes('data-action="find-flight"')`);
assert.deepEqual([card('2099-04-02'), card('2020-04-02')], [true, false]);

// 保存した条件。壊れた値は初期値に戻す。
const preference = saved => json(`FlightSearch.loadPreference({ getItem: () => ${JSON.stringify(saved)} })`), initial = { origin: 'tokyo', adults: 1, cabin: 'economy' };
assert.deepEqual(preference(null), initial);
assert.deepEqual(preference('{"origin":"fukuoka","adults":2,"cabin":"business"}'), { origin: 'fukuoka', adults: 2, cabin: 'business' });
assert.deepEqual(preference('{"origin":"toString","adults":"2","cabin":9}'), initial);
assert.deepEqual(preference('{'), initial);
assert.deepEqual(json('FlightSearch.loadPreference({ getItem() { throw new Error("blocked"); } })'), initial);

const html = read('index.html');
for (const id of new Set([...read('flight-search.js').matchAll(/'(flight-[a-z-]+|(?:close|dismiss)-flight-search)'/g)].map(m => m[1]))) assert.equal(html.split(`id="${id}"`).length, 2, id);
const order = ['hotel-search.js', 'flight-search.js', 'script.js'].map(file => html.indexOf(`src="${file}"`));
assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
const missing = shown.filter(e => e.abroad && e.trip && !e.known);
console.log(`PASS: flight search links, trip dates, ${shown.filter(e => e.card).length} conferences with a flight button, preferences; no airport yet: ${missing.map(e => `${e.id} (${e.city})`).join(', ') || 'none'}`);
