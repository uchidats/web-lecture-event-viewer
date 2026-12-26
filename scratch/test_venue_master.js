const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
function load(original = false) {
  const context = vm.createContext({
    document: { getElementById: () => null, addEventListener: () => {} },
    console, setTimeout, clearTimeout
  });
  vm.runInContext(read('venues.js'), context);
  vm.runInContext(read('companies.js'), context);
  vm.runInContext(read('events.js'), context);
  vm.runInContext(original && process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : read('script.js'), context);
  return code => vm.runInContext(code, context);
}
const run = load();
const before = load(true);
const originalCredits = run('sampleEvents.find(e=>e.id==="oph-001").credits');
assert.equal(run('getEventCreditLabel(sampleEvents.find(e=>e.id==="oph-001"))'),'日本眼科学会生涯教育 8単位');
assert.equal(run('sampleEvents.find(e=>e.id==="oph-001").credits'),originalCredits);
for(const [credits,expected] of [
  ['日本眼科学会生涯教育 8単位 / 専門医制度認定 / CME 2単位','日本眼科学会生涯教育 8単位 / CME 2単位'],
  ['日本眼科学会生涯教育 8単位／専門医制度認定','日本眼科学会生涯教育 8単位'],
  ['日本眼科学会専門医制度 8単位','日本眼科学会専門医制度 8単位'],
  ['教育 8単位 / 専門医制度認定対象外','教育 8単位 / 専門医制度認定対象外']
])assert.equal(run(`getEventCreditLabel({creditUnits:8,credits:${JSON.stringify(credits)}})`),expected);
const lowvision2027 = JSON.parse(run('JSON.stringify(sampleEvents.find(e=>e.id==="conf-jp-lowvision-2027"))'));
assert.equal(lowvision2027.date, '2027-05-22');
assert.equal(lowvision2027.endDate, '2027-05-23');
assert.equal(lowvision2027.venue, '大阪国際会議場（グランキューブ大阪）');
assert.equal(lowvision2027.cityCountry, '大阪市（大阪府） / 日本');
assert.equal(lowvision2027.specialty, 'ロービジョン');
assert.equal(lowvision2027.subtitle, '未来を視る ー ワクワクする明日へ');
assert.equal(lowvision2027.conferenceChair, '阿曽沼 早苗（中之島アイセンター/大阪大学）');
assert.equal(lowvision2027.eventOfficialUrl, 'https://www.ganki.jp/lowvision2027/information.html');
assert.equal(lowvision2027.officialUrl, lowvision2027.eventOfficialUrl);
const lowvisionCard = run('createEventCardHtml(sampleEvents.find(e=>e.id==="conf-jp-lowvision-2027"))');
assert.ok(lowvisionCard.includes('阿曽沼 早苗') && lowvisionCard.includes('未来を視る'));
assert.ok(lowvisionCard.includes('google.com/maps') && !lowvisionCard.includes('[関西]'));
const euretina = JSON.parse(run('JSON.stringify(sampleEvents.find(e => e.id === "conf-int-euretina-2027"))'));
assert.equal(euretina.date, '2027-09-16');
assert.equal(euretina.endDate, '2027-09-19');
assert.equal(euretina.venue, 'Bella Center');
assert.equal(euretina.cityCountry, 'コペンハーゲン / デンマーク');
assert.equal(euretina.eventOfficialUrl, 'https://euretina.org/copenhagen-27/');
assert.equal(euretina.officialUrl, 'https://euretina.org/');
assert.equal(run('getEventVenueRegionLabel(sampleEvents.find(e => e.id === "conf-int-euretina-2027"))'), 'デンマーク');
const euretinaVenueHtml = run('renderVenueHtml(sampleEvents.find(e => e.id === "conf-int-euretina-2027"))');
const euretinaMaps = new URL(euretinaVenueHtml.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
assert.equal(euretinaMaps.searchParams.get('query'), 'Bella Center コペンハーゲン');
const gigan38 = JSON.parse(run('JSON.stringify(sampleEvents.find(e => e.id === "conf-jp-eyelid-2027"))'));
assert.equal(gigan38.date, '2027-02-20');
assert.equal(gigan38.endDate, '2027-02-20');
assert.equal(gigan38.venue, '京都府立医科大学附属図書館ホール');
assert.equal(gigan38.cityCountry, '京都市（京都府） / 日本');
assert.equal(gigan38.region, '関西');
assert.equal(gigan38.subtitle, '独創と信頼発信');
assert.equal(gigan38.conferenceChair, '渡辺 彰英（京都府立医科大学）');
assert.equal(gigan38.eventOfficialUrl, 'https://convention.jtbcom.co.jp/gigan38/index.html');
assert.equal(gigan38.officialUrl, gigan38.eventOfficialUrl);
assert.equal(gigan38.abstractSubmission.deadline, '2026-11-12T12:00'); // extended from 2026-11-05T12:00
assert.equal(gigan38.registration.periods.length, 2);
assert.equal(gigan38.credits, '');
const giganCard = run('createEventCardHtml(sampleEvents.find(e => e.id === "conf-jp-eyelid-2027"))');
assert.ok(giganCard.includes('渡辺 彰英') && giganCard.includes('京都府立医科大学附属図書館ホール'));
assert.ok(!giganCard.includes('眼瞼・義眼床手術の新たなスタンダード'));
const giganVenueHtml = run('renderVenueHtml(sampleEvents.find(e => e.id === "conf-jp-eyelid-2027"))');
const giganMaps = new URL(giganVenueHtml.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
assert.equal(giganMaps.searchParams.get('query'), '京都府立医科大学附属図書館ホール 京都市（京都府）');
assert.equal(run('Object.keys(venueMaster).length'), 10);
assert.equal(run('sampleEvents.filter(e => e.venueId).length'), 10); // APACRS corrected away from Singapore.
assert.equal(run('sampleEvents.find(e=>e.id==="oph-010").venueId'),undefined);
assert.ok(run('sampleEvents.every(e => !e.venueId || getEventVenue(e)?.venueId === e.venueId)'));
assert.equal(run('getEventVenue({venueId:"toString"})'), null);
assert.equal(run('getEventVenue({venueId:"missing"})'), null);
assert.ok(run('Object.values(venueMaster).every(v => v.name && v.city && v.prefecture && v.country && v.googleMaps.searchQuery && Array.isArray(v.access.airports) && Array.isArray(v.accommodation.hotels))'));

const events = JSON.parse(run('JSON.stringify(sampleEvents)'));
const originalData = run('JSON.stringify(sampleEvents)');
for (const event of events) {
  const card = run(`createEventCardHtml(${JSON.stringify(event)})`);
  const overseasConference = event.isConference && (event.conferenceRegion === 'international' || event.eventType === '海外学会');
  assert.equal(card.includes('<span class="card-meta-label">認定単位:</span>'), !overseasConference && typeof event.creditUnits === 'number', event.id);
  assert.equal(card.includes('<p class="card-desc">'), !event.isConference || overseasConference, event.id);
  assert.ok(card.includes(`<p class="card-subtitle">${run(`escapeHtml(${JSON.stringify(event.subtitle)})`)}</p>`), event.id);
  if (!event.isConference || overseasConference) {
    const description = overseasConference && event.description.endsWith('。') ? event.description.slice(0, -1) : event.description;
    assert.ok(card.includes(`<p class="card-desc">${run(`escapeHtml(${JSON.stringify(description)})`)}</p>`), event.id);
  }
}
assert.equal(run('JSON.stringify(sampleEvents)'), originalData, 'Card display must not modify stored credits');
for (const units of [null, '', '未定', '未確認', '2', undefined, -1, NaN, Infinity]) {
  run('var creditFixture = {...sampleEvents.find(e => e.id === "oph-001")};');
  run(`creditFixture.creditUnits = ${units === undefined ? 'undefined' : Number.isNaN(units) ? 'NaN' : units === Infinity ? 'Infinity' : JSON.stringify(units)};`);
  assert.equal(run('getEventCreditLabel(creditFixture)'), '');
  assert.ok(!run('createEventCardHtml(creditFixture)').includes('認定単位:'));
}
for (const units of [0, 2, 1.5]) {
  run(`creditFixture.creditUnits = ${units}; creditFixture.credits = "日本眼科学会専門医制度";`);
  assert.equal(run('getEventCreditLabel(creditFixture)'), `日本眼科学会専門医制度 ${units}単位`);
  assert.ok(run('createEventCardHtml(creditFixture)').includes('認定単位:'));
}
run('creditFixture.creditUnits = null;');
assert.ok(!run('createEventCardHtml(creditFixture)').includes('認定単位:'));
run('creditFixture.creditUnits = 2;');
assert.ok(run('createEventCardHtml(creditFixture)').includes('日本眼科学会専門医制度 2単位'));
for (const [event, label, value] of [
  [{ cityCountry: '京都市（京都府） / 日本', region: '関西' }, '開催都市', '京都市（京都府）'],
  [{ cityCountry: '東京 ／ 日本', region: '関東', conferenceRegion: 'international' }, '開催都市', '東京'],
  [{ cityCountry: 'New Orleans, LA / 米国', region: '海外' }, '開催都市・国', 'New Orleans, LA / 米国'],
  [{ cityCountry: 'ウィーン / オーストリア', venueId: 'messe-wien' }, '開催都市・国', 'ウィーン / オーストリア'],
  [{ cityCountry: '京都市（京都府）', venueId: 'kyoto-international-conference-center' }, '開催都市', '京都市（京都府）'],
  [{ region: '関東', venue: '会場未定' }, '開催都市', '会場未定'],
  [{ cityCountry: '未定 / 欧州', region: '海外' }, '開催都市・国', '未定 / 欧州'],
  [{ cityCountry: null, venueId: 'tokyo-international-forum' }, '開催都市', '東京国際フォーラム']
]) {
  const display = JSON.parse(run(`JSON.stringify(getEventCityDisplay(${JSON.stringify(event)}))`));
  assert.deepEqual(display, { label, value });
}
for (const event of events.filter(e => e.isConference)) {
  const serialized = JSON.stringify(event);
  const display = JSON.parse(run(`JSON.stringify(getEventCityDisplay(${serialized}))`));
  const card = run(`createEventCardHtml(${serialized})`);
  const cityLabel = display.label === '開催都市・国'
    ? '<span class="city-label-full">開催都市・国：</span><span class="city-label-mobile">都市：</span>'
    : `${display.label}：`;
  assert.ok(card.includes(`<span class="conf-label conf-city-label">${cityLabel}</span>`), event.id);
  assert.ok(card.includes(`<span class="conf-val">${run(`escapeHtml(${JSON.stringify(display.value)})`)}</span>`), event.id);
  if (event.cityCountry?.split(/[/／]/)[1]?.trim() === '日本') {
    assert.equal(display.label, '開催都市');
    assert.ok(!display.value.includes('/ 日本'));
  }
}
for (const event of events) {
  if (!event.venueId) {
    const expr = `renderVenueHtml(${JSON.stringify(event)})`;
    assert.equal(run(expr), before(expr), event.id);
  } else {
    const html = run(`renderVenueHtml(${JSON.stringify(event)})`);
    const query = run(`getEventVenue(${JSON.stringify(event)}).googleMaps.searchQuery`);
    // Events listing several venues carry a reviewed map link for each of them instead of the master query.
    if (!event.venues) assert.ok(html.includes(encodeURIComponent(query)), event.id);
    for (const name of event.venues?.map(v => v.name) || [event.venue]) {
      assert.ok(html.includes(run(`escapeHtml(formatVenueDisplayName(${JSON.stringify(event)},${JSON.stringify(name)}))`)), event.id);
    }
  }
}
for (const venue of ['', '未定', 'Web', 'オンライン', 'Zoom会議', '東京国際フォーラム / Web同時配信', '<会場>&"']) {
  const event = { venue, venueId: 'missing', cityCountry: '東京 / 日本' };
  const expr = `renderVenueHtml(${JSON.stringify(event)})`;
  assert.equal(run(expr), before(expr));
}
assert.ok(run('renderVenueHtml({venueId:"tokyo-international-forum"})').includes('東京国際フォーラム</a>'));
assert.equal(run('getEventVenueName({venueId:"tokyo-international-forum"})'), '東京国際フォーラム');
assert.equal(run('getEventVenueName({venueId:"tokyo-international-forum",venue:"Room A"})'), 'Room A');

// 国名表示は開催地を参照し、国際学会分類やフィルター値を変えない。
for (const [event, expected] of [
  [{ region: '海外', cityCountry: 'ウィーン / オーストリア' }, 'オーストリア'],
  [{ region: '海外', cityCountry: 'ニューオーリンズ / 米国' }, '米国'],
  [{ region: '海外', cityCountry: 'シンガポール / シンガポール共和国' }, 'シンガポール'],
  [{ region: '海外', cityCountry: 'マニラ ／ フィリピン', venueId: 'missing' }, 'フィリピン'],
  [{ region: '海外', cityCountry: '未定 / 欧州' }, ''],
  [{ region: '海外', cityCountry: '未定 / 未定' }, ''],
  [{ region: '海外', cityCountry: 'ウィーン' }, ''],
  [{ region: '海外', cityCountry: null }, ''],
  [{ region: '国内', cityCountry: '東京 / 日本' }, '東京'],
  [{ region: '関東', conferenceRegion: 'international', cityCountry: '東京 / 日本' }, '東京'],
  [{ region: '海外', cityCountry: 'ウィーン / オーストリア', venueId: 'tokyo-international-forum' }, ''],
  [{ region: '関東', cityCountry: '横浜市（神奈川県） / 日本', venue: 'ロイヤルホールヨコハマ' }, '横浜'],
  [{ region: '中部', cityCountry: '岐阜市（岐阜県） / 日本', venue: 'じゅうろくプラザ' }, '岐阜'],
  [{ region: '関東', venueId: 'tokyo-international-forum', venue: '東京国際フォーラム' }, '']
]) {
  assert.equal(run(`getEventVenueRegionLabel(${JSON.stringify(event)})`), expected);
}
run('venueMaster["test-foreign"] = {country:"シンガポール共和国", name:"Test", googleMaps:{searchQuery:"Test Singapore"}};');
assert.equal(run('getEventVenueRegionLabel({region:"海外",venueId:"test-foreign",cityCountry:"Vienna / オーストリア"})'), 'シンガポール');
run('venueMaster["test-foreign"].country = " ";');
assert.equal(run('getEventVenueRegionLabel({region:"海外",venueId:"test-foreign",cityCountry:"Vienna / オーストリア"})'), 'オーストリア');
run('delete venueMaster["test-foreign"];');
for (const event of events) {
  const serialized = JSON.stringify(event);
  const label = run(`getEventVenueRegionLabel(${serialized})`);
  const card = run(`createEventCardHtml(${serialized})`);
  assert.ok(label ? card.includes(`[${run(`escapeHtml(${JSON.stringify(label)})`)}]`) : !card.includes('[]'), event.id);
  if (process.argv[2]) {
    // 国名ラベルを除き、全94カードのHTMLとMapsリンクが変更前と一致する。
    const normalized = card.replace(`[${run(`escapeHtml(${JSON.stringify(label)})`)}]`, `[${event.region}]`);
    assert.equal(normalized, before(`createEventCardHtml(${serialized})`), event.id);
  }
}
const escapedEvent = { ...events.find(e => e.region === '海外'), venueId: 'missing', cityCountry: 'City / <国>&"' };
assert.ok(run(`createEventCardHtml(${JSON.stringify(escapedEvent)})`).includes('[&lt;国&gt;&amp;&quot;]'));

// 実際のフィルター・カード生成を変更前の実装と比較する。
for (const setup of [
  '',
  'state.filters.includeEndedConferences = true;',
  'state.filters.year.add("2027");',
  'state.filters.keyword = "眼科";',
  'state.filters.region.add("関西");',
  'state.filters.registeredOnly = true;',
  'state.attendingConferences.add("conf-jp-jos-2026");',
  'state.hiddenConferences.add("conf-jp-jrvs-2026");'
]) {
  const current = load();
  const baseline = load(true);
  for (const evaluate of [current, baseline]) {
    evaluate('getTodayString = () => "2026-10-04";');
    evaluate(setup);
  }
  assert.equal(current('JSON.stringify(getFilteredEvents().map(e => e.id))'), baseline('JSON.stringify(getFilteredEvents().map(e => e.id))'));
}
assert.ok(run('sampleEvents.every(e => typeof createEventCardHtml(e) === "string")'));
const html = read('index.html');
assert.ok(html.indexOf('src="venues.js"') < html.indexOf('src="events.js"'));
// Google Calendar / ICS の場所と登録状態を実際の関数で検証する。
run(`
  renderEvents = () => {};
  updateRegisteredBadge = () => {};
  showToast = () => {};
  var openedUrl, downloadedIcs;
  var window = { open: url => { openedUrl = url; } };
  var Blob = class { constructor(parts) { downloadedIcs = parts.join(''); } };
  var URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} };
  document.createElement = () => ({ click() {} });
  document.body = { appendChild() {}, removeChild() {} };
`);
for (const event of [events.find(e => e.venueId), events.find(e => !e.venueId), events.find(e => e.id === 'oph-004'), {
  ...events.find(e => e.venueId), venue: ''
}]) {
  const serialized = JSON.stringify(event);
  const location = run(`getEventVenueName(${serialized})`);
  run(`state.calendarSettings.defaultCalendar = 'google'; var calendarEvent = ${serialized}; addToCalendar(calendarEvent);`);
  const url = new URL(run('openedUrl'));
  assert.equal(url.searchParams.get('location'), location);
  assert.ok(url.searchParams.get('details').includes('単位: ' + event.credits));
  assert.ok(url.searchParams.get('details').includes(event.description));
  assert.equal(run('JSON.stringify(calendarEvent)'), serialized, 'Opening a Google template must not mark the event as registered');
  run(`state.calendarSettings.defaultCalendar = 'icloud'; addToCalendar(${serialized});`);
  // Unfold RFC 5545 lines and undo the escaping before comparing.
  const ics = run('downloadedIcs').replace(/\r\n /g, '').replace(/\\([,;\\])/g, '$1');
  assert.ok(ics.includes(`LOCATION:${location}\r\n`));
  assert.ok(ics.includes(`単位: ${event.credits}\\n公式:`));
  assert.ok(ics.includes(`DESCRIPTION:${event.description.replace(/\n/g, '\\n')}`));
}
console.log('PASS: venue master, Maps fallback, all event cards and filter regressions');
