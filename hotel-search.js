// 学会カードの「近くのホテル」。会期・人数・条件を入れた Google ホテルの検索ページを開く。
// ・料金や宿の情報は取得しない。リンクを開くだけ(Google はホテル検索ページの自動取得を robots.txt で禁じている)。
// ・ts= と qs= は非公式のURLパラメータ(2026-12-26 に確認)。効かなくなった場合も、会場周辺の検索ページは開く。
// ・仕様: docs/hotel-search.md
(function (root) {
  'use strict';
  const KEY = 'ophthalconf_hotel_search_v1';
  const MAX_NIGHTS = 14, MAX_ADULTS = 4, MIN_RATING = 4;
  const DEFAULTS = Object.freeze({ adults: 1, business: true });
  const PRICE_HORIZON_DAYS = 300; // 約10か月先までは料金が表示され、約1年先では表示されなかった
  const DAY = 86400000;

  const toTime = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof iso === 'string' ? iso : '');
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return new Date(t).toISOString().slice(0, 10) === iso ? t : null;
  };
  const addDays = (iso, days) => new Date(toTime(iso) + days * DAY).toISOString().slice(0, 10);
  const daysBetween = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY);
  const intIn = (value, low, high, fallback) => Number.isInteger(value) && value >= low && value <= high ? value : fallback;
  const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  /** 前日から最終日まで。海外は翌日に帰るので最終日も泊まる。会期が始まっていれば今日から。泊まる日が残っていなければ null。 */
  function defaultStay(event, todayStr = today()) {
    if (toTime(event?.date) === null) return null;
    const last = toTime(event.endDate) !== null && event.endDate > event.date ? event.endDate : event.date;
    const dayBefore = addDays(event.date, -1);
    const checkIn = dayBefore < todayStr ? todayStr : dayBefore;
    const nights = daysBetween(checkIn, isDomestic(event) ? last : addDays(last, 1));
    return nights < 1 ? null : { checkIn, nights: Math.min(nights, MAX_NIGHTS) };
  }

  const varint = n => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const block = (tag, bytes) => [tag, bytes.length, ...bytes];
  function searchParameter({ checkIn, nights, adults, rating, business }) {
    const date = iso => { const [y, m, d] = iso.split('-').map(Number); return [0x08, ...varint(y), 0x10, m, 0x18, d]; };
    const guests = [...Array.from({ length: adults }, () => [0x0a, 0x02, 0x08, 0x03]).flat(), 0x10, 0x01];
    const range = [...block(0x0a, date(checkIn)), ...block(0x12, date(addDays(checkIn, nights)))];
    // ビジネスホテルの区分は日本の宿にだけある。
    // 安い順(28 03)・日本円・ビジネスホテル(5a 01 17)・評価の下限(28 <評価×2>)
    const options = [0x28, 0x03, ...block(0x3a, [0x4a, 0x50, 0x59]), ...(business ? [0x5a, 0x01, 0x17] : [])];
    const bytes = [0x08, 0x01, ...block(0x12, guests),
      ...block(0x1a, block(0x12, [...block(0x12, range), 0x32, 0x02, 0x08, 0x00])),
      ...block(0x2a, [...block(0x0a, options), 0x1a, 0x00, 0x28, rating * 2])];
    return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
  }

  /** 条件が正しくなければ null。 */
  function googleHotelsUrl({ place, checkIn, nights, adults = DEFAULTS.adults, business = false, domestic = true }) {
    if (!place || toTime(checkIn) === null || intIn(nights, 1, MAX_NIGHTS, 0) === 0 || intIn(adults, 1, MAX_ADULTS, 0) === 0) return null;
    return `https://www.google.com/travel/search?q=${encodeURIComponent(domestic ? `${place} 周辺のホテル` : `Hotels near ${place}`)}&hl=ja&gl=jp`
      + `&ts=${encodeURIComponent(searchParameter({ checkIn, nights, adults, business, rating: MIN_RATING }))}`
      + (business ? '&qs=CAE4DQ' : ''); // qs がないと、ビジネスホテル以外の種類も混ざる
  }

  const transitUrl = (from, to) => `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=transit`;

  /** 「ホテル プラム（横浜市）」の地名は検索に使い、「（グランキューブ大阪）」のような別名は外す。 */
  function placeName(venue) {
    return String(venue || '').replace(/\s*\/\s*(?:Web|オンライン|ライブ).*$/, '')
      .replace(/[（(]([^）)]*)[）)]/g, (_, inner) => /[都道府県市区町村]$/.test(inner) ? ` ${inner}` : ' ').replace(/\s+/g, ' ').trim();
  }

  /** 会場ごとの「会場周辺」と、会場マスターのお勧めの駅。会場周辺に宿が少ない(preferred)駅は先に並べる。 */
  function searchAreas(event, venueNames, master = {}) {
    const areas = [], stations = [];
    for (const venue of venueNames.filter(Boolean)) {
      const place = placeName(venue);
      if (!place || areas.some(area => area.place === place)) continue;
      areas.push({ place, label: `${place} 周辺`, note: '', routeUrl: null });
      const known = Object.values(master).find(v => v.venueId === event.venueId || place.includes(v.name));
      for (const area of known?.accommodation?.recommendedAreas || []) {
        if (stations.some(station => station.place === area.name)) continue;
        stations.push({ preferred: area.preferred === true, place: area.name, label: `${area.name} 周辺`, note: `${venueNames.length > 1 ? known.name : '会場'}まで ${area.access}`, routeUrl: transitUrl(area.name, known.name) });
      }
    }
    return [...stations.filter(s => s.preferred), ...areas, ...stations.filter(s => !s.preferred)];
  }

  const isDomestic = event => !event.isConference || (event.conferenceRegion !== 'international' && event.eventType !== '海外学会') || /日本\s*$/.test(event.cityCountry || '');

  function loadPreference(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEY)) || {};
      return { adults: intIn(saved.adults, 1, MAX_ADULTS, DEFAULTS.adults), business: typeof saved.business === 'boolean' ? saved.business : DEFAULTS.business };
    } catch { return { ...DEFAULTS }; }
  }
  function savePreference(storage, { adults, business }) {
    try { storage.setItem(KEY, JSON.stringify({ adults, business })); } catch { /* 保存できなくても検索はできる */ }
  }

  let current = null;
  function open(event, areas) {
    const doc = root.document, get = id => doc.getElementById(id), dialog = get('hotel-search-modal');
    const stay = defaultStay(event);
    if (!dialog || !stay || !areas.length) return;
    const domestic = isDomestic(event), preference = loadPreference(root.localStorage);
    const fill = (select, count, unit) => { if (!select.options.length) for (let n = 1; n <= count; n++) select.add(new Option(`${n}${unit}`, n)); };
    fill(get('hotel-nights'), MAX_NIGHTS, '泊'); fill(get('hotel-adults'), MAX_ADULTS, '名');
    get('hotel-search-event').textContent = event.title;
    get('hotel-search-period').textContent = event.period || event.date;
    get('hotel-check-in').min = today(); get('hotel-check-in').value = stay.checkIn;
    get('hotel-nights').value = String(stay.nights); get('hotel-adults').value = String(preference.adults);
    get('hotel-business').checked = preference.business; get('hotel-business-row').hidden = !domestic;
    current = { areas, domestic };
    if (!dialog.dataset.ready) {
      dialog.dataset.ready = 'true';
      for (const id of ['hotel-check-in', 'hotel-nights', 'hotel-adults', 'hotel-business']) get(id).addEventListener('change', update);
      for (const id of ['close-hotel-search', 'dismiss-hotel-search']) get(id).addEventListener('click', () => dialog.close());
    }
    render();
    dialog.showModal();
  }
  function update() {
    const get = id => root.document.getElementById(id);
    savePreference(root.localStorage, { adults: Number(get('hotel-adults').value), business: get('hotel-business').checked });
    render();
  }
  function render() {
    const doc = root.document, get = id => doc.getElementById(id);
    const checkIn = get('hotel-check-in').value, nights = Number(get('hotel-nights').value), adults = Number(get('hotel-adults').value);
    const valid = toTime(checkIn) !== null && checkIn >= today();
    get('hotel-search-error').hidden = valid;
    get('hotel-far-note').hidden = !valid || daysBetween(today(), checkIn) <= PRICE_HORIZON_DAYS;
    get('hotel-check-out').textContent = valid ? `チェックアウト ${Number(addDays(checkIn, nights).slice(5, 7))}月${Number(addDays(checkIn, nights).slice(8))}日` : '';
    get('hotel-area-list').replaceChildren(...(valid ? current.areas : []).map(area => {
      const item = doc.createElement('li'), link = doc.createElement('a');
      link.className = 'btn btn-primary hotel-area-link'; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.href = googleHotelsUrl({ place: area.place, checkIn, nights, adults, domestic: current.domestic, business: current.domestic && get('hotel-business').checked });
      link.textContent = `${area.label}のホテルを見る`;
      item.append(link);
      if (area.note) {
        const note = doc.createElement('span'), route = doc.createElement('a');
        note.className = 'hotel-area-note'; note.textContent = `${area.note} `;
        route.href = area.routeUrl; route.target = '_blank'; route.rel = 'noopener noreferrer'; route.textContent = '経路を見る';
        note.append(route); item.append(note);
      }
      return item;
    }));
  }

  root.HotelSearch = { KEY, defaultStay, googleHotelsUrl, searchAreas, placeName, isDomestic, loadPreference, savePreference, open,
    toTime, addDays, daysBetween, today, varint, transitUrl }; // 2行目は flight-search.js と transport-search.js でも使う
})(typeof window !== 'undefined' ? window : globalThis);
