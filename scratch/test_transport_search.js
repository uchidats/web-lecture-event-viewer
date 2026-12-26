// 「交通」: 乗換案内と国内線のリンク、日程、手段の出し分け、保存した駅。Googleには接続しない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const context = vm.createContext({ document: { getElementById: () => null, addEventListener: () => {} }, console, setTimeout, clearTimeout, btoa, URL });
for (const file of ['japan-holidays.js', 'venues.js', 'companies.js', 'events.js', 'hotel-search.js', 'flight-search.js', 'transport-search.js', 'script.js']) vm.runInContext(read(file), context, { filename: file });
const json = code => JSON.parse(vm.runInContext(`JSON.stringify(${code}) ?? 'null'`, context));
const call = (name, ...args) => json(`TransportSearch.${name}(${args.map(a => JSON.stringify(a)).join(',')})`);

// 前日か当日の朝に行き、最終日に帰る。前日が過ぎていれば当日だけ。始まった学会はなし。
const event = { date: '2027-02-26', endDate: '2027-02-28' };
assert.deepEqual(call('defaultTrip', event, '2026-12-26'), { firstDay: '2027-02-26', dayBefore: '2027-02-25', lastDay: '2027-02-28' });
assert.deepEqual(call('defaultTrip', { date: '2027-02-26' }, '2027-02-26'), { firstDay: '2027-02-26', dayBefore: null, lastDay: '2027-02-26' });
assert.equal(call('defaultTrip', event, '2027-02-27'), null);
assert.equal(call('defaultTrip', { date: '未定' }, '2026-12-26'), null);

// 2026-12-26 にブラウザで開いて確認した形のリンク。8j は現地の時刻を UTC とみなした秒。
const trip = { from: '東京駅', to: '福岡国際会議場', date: '2027-01-14', time: '18:00' };
const url = call('googleTransitUrl', trip);
assert.equal(url, `https://www.google.com/maps/dir/${encodeURIComponent('東京駅')}/${encodeURIComponent('福岡国際会議場')}/data=!4m6!4m5!2m3!6e0!7e2!8j${Date.UTC(2027, 0, 14, 18) / 1000}!3e3?hl=ja&gl=jp`);
assert.match(call('googleTransitUrl', { ...trip, time: '08:30', arrive: true }), new RegExp(`!6e1!7e2!8j${Date.UTC(2027, 0, 14, 8, 30) / 1000}!3e3`));
assert.match(call('googleTransitUrl', { ...trip, to: 'A/B 会場?#&' }), /\/A%2FB%20%E4%BC%9A%E5%A0%B4%3F%23%26\/data=/);
for (const wrong of [{ from: '' }, { to: '' }, { date: '2027-02-30' }, { date: '' }, { time: '24:00' }, { time: '' }]) assert.equal(call('googleTransitUrl', { ...trip, ...wrong }), null, JSON.stringify(wrong));

// 90日より先は、行きと帰りを同じ週数だけ早め、4週間以上先の同じ曜日にする。祝日と年末年始は避ける。
assert.equal(call('timetableShift', '2027-03-24', '2027-03-26', '2026-12-26'), 0);
assert.equal(call('timetableShift', '2027-06-11', '2027-06-13', '2026-12-26'), 133, '1/29〜1/31');
assert.equal(call('timetableShift', '2027-05-10', '2027-05-11', '2026-12-14'), 112, '1/11 は成人の日なので 1/18〜1/19');
assert.equal(call('timetableShift', '2027-05-06', '2027-05-07', '2026-12-01'), 119, '12/31〜1/1 は年末年始なので 1/7〜1/8');
assert.equal(call('timetableShift', '2027-01-05', '2027-06-01', '2026-12-26'), 0);
const isHoliday = json('OPHTHAL_JAPAN_HOLIDAYS'), dayAt = n => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
for (let i = 0; i < 400; i++) {
  const ahead = 91 + i % 40, gap = i % 5, shift = call('timetableShift', dayAt(i + ahead), dayAt(i + ahead + gap), dayAt(i));
  assert.ok(shift > 0 && shift % 7 === 0 && ahead - shift >= 28 && ahead + gap - shift <= 90, `${dayAt(i)} ${shift}`);
  for (const day of [dayAt(i + ahead - shift), dayAt(i + ahead + gap - shift)]) assert.ok(!isHoliday[day] && !(day.slice(5) >= '12-28' || day.slice(5) <= '01-04'), day);
}

// JRの指定席は1か月前。前の月に同じ日がなければ乗車月の1日。
for (const [ride, sale] of [['2027-04-10', '2027-03-10'], ['2027-01-14', '2026-12-14'], ['2027-03-28', '2027-02-28'], ['2027-03-29', '2027-03-01'], ['2027-03-31', '2027-03-01'], ['2028-03-29', '2028-02-29'], ['2028-03-30', '2028-03-01'], ['2027-05-31', '2027-05-01'], ['2027-07-31', '2027-07-01'], ['2027-10-31', '2027-10-01'], ['2027-12-31', '2027-12-01']]) assert.equal(call('ticketSaleDate', ride), sale, ride);
assert.equal(call('ticketNote', '2027-01-14', '2027-04-10', '2026-12-26'), 'JRの指定席の発売は、行きが発売中、帰りが2027年3月10日(水)の午前10時からです。');

assert.equal(call('ticketNote', '2027-06-11', '2027-06-13', '2026-12-26'), 'JRの指定席の発売は、行きが2027年5月11日(火)の午前10時から、帰りが5月13日(木)の午前10時からです。');
assert.match(call('ticketNote', '2027-01-26', '2027-01-27', '2026-12-26'), /行きが今日の午前10時から、帰りが12月27日\(日\)の/);

// 開催地と手段。同じ地域は電車だけ、300km以上は飛行機も、島をまたぐときは飛行機だけ。
const place = (cityCountry, rest = {}) => call('location', { isConference: true, conferenceRegion: 'domestic', cityCountry, ...rest });
const codes = p => p.airports.map(airport => airport.code);
assert.deepEqual(codes(place('福岡市（福岡県） / 日本')), ['FUK']);
assert.deepEqual(codes(place('米子市（鳥取県） / 日本')), ['YGJ']);
assert.equal(place('東京都 / 日本').city, '東京都');
for (const none of ['未定 / 日本', '', undefined]) assert.equal(place(none), null, String(none));
assert.equal(place('福岡市（福岡県） / 日本', { isConference: false }), null);
assert.equal(place('サンディエゴ / 米国', { conferenceRegion: 'international' }), null);
const means = (cityCountry, origin) => { const m = call('means', place(cityCountry), origin); return [m.local && 'local', m.rail && 'rail', m.flight && 'flight'].filter(Boolean).join(' '); };
for (const [city, origin, expected] of [['横浜市（神奈川県）', 'tokyo', 'local rail'], ['京都市（京都府）', 'osaka', 'local rail'], ['札幌市（北海道）', 'sapporo', 'local rail'], ['福岡市（福岡県）', 'fukuoka', 'local rail'], ['名古屋市（愛知県）', 'tokyo', 'rail'],
  ['福岡市（福岡県）', 'tokyo', 'rail flight'], ['京都市（京都府）', 'tokyo', 'rail flight'], ['宜野湾市（沖縄県）', 'tokyo', 'flight'], ['札幌市（北海道）', 'tokyo', 'flight'], ['青森市（青森県）', 'sapporo', 'flight'], ['函館市（北海道）', 'sapporo', 'rail']]) assert.equal(means(`${city} / 日本`, origin), expected, `${origin} → ${city}`);
const prefectures = json('TransportSearch.PREFECTURES'), airports = [...Object.values(prefectures), ...json('Object.values(TransportSearch.CITIES)')].map(p => p[2]).concat(json('Object.values(TransportSearch.ORIGINS)').map(o => o.airports));
assert.equal(Object.keys(prefectures).length, 47);
for (const text of airports) assert.match(text, /^[^\s:]+:[A-Z]{3}( [^\s:]+:[A-Z]{3})*$/);
assert.deepEqual(json('Object.keys(TransportSearch.ORIGINS)'), json('Object.keys(FlightSearch.ORIGINS)'), '出発地は航空券と共通');

// 国内線は出発空港を複数入れる。
const flight = json("FlightSearch.googleFlightsUrl({ departure: '2027-04-07', returnDate: '2027-04-10', from: ['ITM','KIX','UKB'], to: ['OKA'] })"), tfs = Buffer.from(new URL(flight).searchParams.get('tfs'), 'base64url').toString('latin1');
assert.deepEqual(tfs.match(/ITM|KIX|UKB|OKA/g), ['ITM', 'KIX', 'UKB', 'OKA', 'OKA', 'ITM', 'KIX', 'UKB']);
assert.equal(json("FlightSearch.googleFlightsUrl({ departure: '2027-04-07', returnDate: '2027-04-10', from: [], to: ['OKA'] })"), null);

// 行き先は会場。未定なら都市。
const fukuoka = { isConference: true, conferenceRegion: 'domestic', cityCountry: '福岡市（福岡県） / 日本' };
assert.deepEqual(call('destinations', fukuoka, ['福岡国際会議場', '福岡国際会議場', '福岡市美術館']), [{ name: '福岡国際会議場 福岡市', label: '福岡国際会議場' }, { name: '福岡市美術館', label: '福岡市美術館' }]);
assert.deepEqual(call('destinations', fukuoka, []), [{ name: '福岡市', label: '福岡市（会場未定）' }]);

// ボタンは、開催地の都道府県が分かる、これからの国内学会にだけ出す。航空券と同時には出さない。
const shown = json('sampleEvents.map(e => ({ id: e.id, city: e.cityCountry, home: !!e.isConference && HotelSearch.isDomestic(e), trip: !!TransportSearch.defaultTrip(e), known: !!TransportSearch.location(e), card: createEventCardHtml(e).includes(\'data-action="find-transport"\'), flight: createEventCardHtml(e).includes(\'data-action="find-flight"\') }))');
for (const e of shown) { assert.equal(e.card, e.home && e.trip && e.known, e.id); assert.ok(!(e.card && e.flight), e.id); }
const card = date => json(`createEventCardHtml({ ...sampleEvents.find(e => e.isConference), conferenceRegion: 'domestic', cityCountry: '福岡市（福岡県） / 日本', date: '${date}', endDate: '${date}' }).includes('data-action="find-transport"')`);
assert.deepEqual([card('2099-04-02'), card('2020-04-02')], [true, false]);

// 出発駅は端末に保存する。壊れた値は使わない。
const stations = saved => json(`TransportSearch.loadStations({ getItem: () => ${JSON.stringify(saved)} })`);
for (const broken of [null, '{', '{"stations":null}', '{"stations":{"tokyo":5,"x":"駅","osaka":"  "}}']) assert.deepEqual(stations(broken), {}, String(broken));
const saved = json(`(() => { const box = {}, storage = { getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; } }, seen = [];
  for (const [origin, name] of [['tokyo', '  品川駅 '], ['osaka', '京都駅'], ['tokyo', '東京駅'], ['osaka', '${'あ'.repeat(60)}'], ['osaka', '']]) { TransportSearch.saveStation(storage, origin, name); seen.push(TransportSearch.loadStations(storage)); } return seen; })()`);
assert.deepEqual(saved, [{ tokyo: '品川駅' }, { tokyo: '品川駅', osaka: '京都駅' }, { osaka: '京都駅' }, { osaka: 'あ'.repeat(40) }, {}]);
assert.deepEqual(json('TransportSearch.loadStations({ getItem() { throw new Error("blocked"); } })'), {});

const html = read('index.html');
for (const id of new Set([...read('transport-search.js').matchAll(/'(transport-[a-z-]+|(?:close|dismiss)-transport-search)'/g)].map(m => m[1]))) assert.equal(html.split(`id="${id}"`).length, 2, id);
const order = ['japan-holidays.js', 'hotel-search.js', 'flight-search.js', 'transport-search.js', 'script.js'].map(file => html.indexOf(`src="${file}"`));
assert.ok(order[0] > 0 && order.every((position, i) => !i || order[i - 1] < position));
const missing = shown.filter(e => e.home && e.trip && !e.known);
console.log(`PASS: transit and domestic flight links, trip dates, ${shown.filter(e => e.card).length} conferences with a transport button, stations; no prefecture yet: ${missing.map(e => `${e.id} (${e.city})`).join(', ') || 'none'}`);
