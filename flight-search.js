// 海外学会のカードの「航空券」。日程・空港・人数・座席を入れた Google フライトの検索結果を開く。
// ・便や料金は取得しない。リンクを開くだけ(Google は検索結果ページの自動取得を robots.txt で禁じている)。
// ・tfs= は非公式のURLパラメータ(2026-12-26 に確認)。日付と海外判定は hotel-search.js のものを使う。
// ・仕様: docs/flight-search.md
(function (root) {
  'use strict';
  const { isDomestic, toTime, addDays, daysBetween, today, varint } = root.HotelSearch;
  const KEY = 'ophthalconf_flight_search_v1';
  const HORIZON_DAYS = 330; // 航空会社の発売は出発の約11か月前から
  const MAX_ADULTS = 4;
  const ORIGINS = Object.freeze({
    tokyo: { label: '羽田・成田', airports: ['HND', 'NRT'] },
    osaka: { label: '関西', airports: ['KIX'] },
    nagoya: { label: '中部', airports: ['NGO'] },
    fukuoka: { label: '福岡', airports: ['FUK'] },
    sapporo: { label: '新千歳', airports: ['CTS'] }
  });
  const CABINS = Object.freeze({ economy: { label: 'エコノミー', code: 1 }, premium: { label: 'プレミアムエコノミー', code: 2 }, business: { label: 'ビジネス', code: 3 } });
  const DEFAULTS = Object.freeze({ origin: 'tokyo', adults: 1, cabin: 'economy' });

  // 開催地と空港。開催地は cityCountry の都市名(日本語・英語)と一致したときだけ使う。
  // 都市が載っていない学会にはボタンを出さない。新しい都市はここに足す。
  // far: 欧米・中東など、現地を出た翌日に日本へ着く地域。
  const CITIES = [
    ['シンガポール', 'Singapore', 'SIN'], ['バンコク', 'Bangkok', 'BKK DMK'], ['パタヤ', 'Pattaya', 'BKK DMK'], ['プーケット', 'Phuket', 'HKT'], ['チェンマイ', 'Chiang Mai', 'CNX'],
    ['バリ', 'Bali', 'DPS'], ['ジャカルタ', 'Jakarta', 'CGK'], ['クアラルンプール', 'Kuala Lumpur', 'KUL'], ['マニラ', 'Manila', 'MNL'], ['セブ', 'Cebu', 'CEB'],
    ['ハノイ', 'Hanoi', 'HAN'], ['ホーチミン', 'Ho Chi Minh City', 'SGN'], ['ダナン', 'Da Nang', 'DAD'], ['ソウル', 'Seoul', 'ICN GMP'], ['釜山', 'Busan', 'PUS'],
    ['台北', 'Taipei', 'TPE TSA'], ['高雄', 'Kaohsiung', 'KHH'], ['香港', 'Hong Kong', 'HKG'], ['マカオ', 'Macau', 'MFM'], ['上海', 'Shanghai', 'PVG SHA'], ['北京', 'Beijing', 'PEK PKX'],
    ['広州', 'Guangzhou', 'CAN'], ['深圳', 'Shenzhen', 'SZX'], ['デリー', 'Delhi', 'DEL'], ['ニューデリー', 'New Delhi', 'DEL'], ['ムンバイ', 'Mumbai', 'BOM'], ['コロンボ', 'Colombo', 'CMB'],
    ['シドニー', 'Sydney', 'SYD'], ['メルボルン', 'Melbourne', 'MEL'], ['ブリスベン', 'Brisbane', 'BNE'], ['オークランド', 'Auckland', 'AKL']
  ].map(city => [...city, false]).concat([
    ['サンディエゴ', 'San Diego', 'SAN'], ['ロサンゼルス', 'Los Angeles', 'LAX'], ['サンフランシスコ', 'San Francisco', 'SFO'], ['ラスベガス', 'Las Vegas', 'LAS'], ['シアトル', 'Seattle', 'SEA'],
    ['デンバー', 'Denver', 'DEN'], ['ソルトレイクシティ', 'Salt Lake City', 'SLC'], ['フェニックス', 'Phoenix', 'PHX'], ['ダラス', 'Dallas', 'DFW'], ['ヒューストン', 'Houston', 'IAH'],
    ['ニューオーリンズ', 'New Orleans', 'MSY'], ['アトランタ', 'Atlanta', 'ATL'], ['オーランド', 'Orlando', 'MCO'], ['マイアミ', 'Miami', 'MIA'], ['シカゴ', 'Chicago', 'ORD'],
    ['ボストン', 'Boston', 'BOS'], ['ニューヨーク', 'New York', 'JFK EWR'], ['フィラデルフィア', 'Philadelphia', 'PHL'], ['ワシントンD.C.', 'Washington', 'IAD DCA'], ['ホノルル', 'Honolulu', 'HNL'],
    ['トロント', 'Toronto', 'YYZ'], ['バンクーバー', 'Vancouver', 'YVR'], ['モントリオール', 'Montreal', 'YUL'], ['メキシコシティ', 'Mexico City', 'MEX'], ['サンパウロ', 'Sao Paulo', 'GRU'],
    ['ロンドン', 'London', 'LHR LGW'], ['マンチェスター', 'Manchester', 'MAN'], ['エディンバラ', 'Edinburgh', 'EDI'], ['グラスゴー', 'Glasgow', 'GLA'], ['ダブリン', 'Dublin', 'DUB'],
    ['パリ', 'Paris', 'CDG ORY'], ['ニース', 'Nice', 'NCE'], ['リヨン', 'Lyon', 'LYS'], ['アムステルダム', 'Amsterdam', 'AMS'], ['ロッテルダム', 'Rotterdam', 'AMS'], ['ブリュッセル', 'Brussels', 'BRU'],
    ['フランクフルト', 'Frankfurt', 'FRA'], ['ベルリン', 'Berlin', 'BER'], ['ミュンヘン', 'Munich', 'MUC'], ['ハンブルク', 'Hamburg', 'HAM'], ['ジュネーブ', 'Geneva', 'GVA'], ['チューリッヒ', 'Zurich', 'ZRH'],
    ['ウィーン', 'Vienna', 'VIE'], ['プラハ', 'Prague', 'PRG'], ['ブダペスト', 'Budapest', 'BUD'], ['ワルシャワ', 'Warsaw', 'WAW'], ['コペンハーゲン', 'Copenhagen', 'CPH'],
    ['ストックホルム', 'Stockholm', 'ARN'], ['オスロ', 'Oslo', 'OSL'], ['ヘルシンキ', 'Helsinki', 'HEL'], ['バルセロナ', 'Barcelona', 'BCN'], ['マドリード', 'Madrid', 'MAD'], ['バレンシア', 'Valencia', 'VLC'],
    ['リスボン', 'Lisbon', 'LIS'], ['ポルト', 'Porto', 'OPO'], ['ローマ', 'Rome', 'FCO'], ['ミラノ', 'Milan', 'MXP LIN'], ['フィレンツェ', 'Florence', 'FLR'], ['アテネ', 'Athens', 'ATH'],
    ['イスタンブール', 'Istanbul', 'IST'], ['ドバイ', 'Dubai', 'DXB'], ['アブダビ', 'Abu Dhabi', 'AUH']
  ].map(city => [...city, true])).map(([ja, en, airports, far]) => ({ name: ja, en, airports: airports.split(' '), far }));

  /** 学会の開催地の空港。国内の学会や、開催地が未定・未登録の学会は null。 */
  function destination(event) {
    if (!event?.isConference || isDomestic(event)) return null;
    const name = String(event.cityCountry || '').split(/[/／,、（(]/)[0].trim().toLowerCase();
    return CITIES.find(city => city.name.toLowerCase() === name || city.en.toLowerCase() === name) || null;
  }

  /** 開会前日に日本を出て、最終日の翌日に現地を出る。開会当日は当日発。始まった学会は null。 */
  function defaultTrip(event, todayStr = today()) {
    if (toTime(event?.date) === null || event.date < todayStr) return null;
    const lastDay = toTime(event.endDate) !== null && event.endDate > event.date ? event.endDate : event.date;
    const dayBefore = addDays(event.date, -1);
    return { departure: dayBefore < todayStr ? todayStr : dayBefore, lastDay, nextDay: addDays(lastDay, 1) };
  }

  /** 帰りの便まで検索できるようになる日。もう検索できれば null。 */
  const searchableFrom = (returnDate, todayStr = today()) => daysBetween(todayStr, returnDate) > HORIZON_DAYS ? addDays(returnDate, -HORIZON_DAYS) : null;

  const number = (field, value) => [...varint(field << 3), value];
  const bytes = (field, value) => {
    const data = typeof value === 'string' ? [...value].map(c => c.charCodeAt(0)) : value;
    return [...varint(field << 3 | 2), ...varint(data.length), ...data];
  };
  function searchParameter({ departure, returnDate, from, to, adults, cabin }) {
    const places = (field, airports) => airports.flatMap(code => bytes(field, [...number(1, 1), ...bytes(2, code)]));
    const leg = (date, start, end) => bytes(3, [...bytes(2, date), ...places(13, start), ...places(14, end)]);
    const message = [...number(1, 28), ...number(2, 2), ...leg(departure, from, to), ...leg(returnDate, to, from),
      ...Array.from({ length: adults }, () => number(8, 1)).flat(), ...number(9, CABINS[cabin].code), ...number(14, 1), ...number(19, 1)]; // 19: 往復
    return btoa(String.fromCharCode(...message)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** 条件が正しくなければ null。from は出発空港。省略すると origin の空港。 */
  function googleFlightsUrl({ departure, returnDate, to, origin = DEFAULTS.origin, from = Object.hasOwn(ORIGINS, origin) ? ORIGINS[origin].airports : null, adults = DEFAULTS.adults, cabin = DEFAULTS.cabin }) {
    if (toTime(departure) === null || toTime(returnDate) === null || returnDate < departure || !to?.length || !from?.length
      || !Object.hasOwn(CABINS, cabin) || !validAdults(adults)) return null;
    return `https://www.google.com/travel/flights/search?tfs=${searchParameter({ departure, returnDate, from, to, adults, cabin })}&hl=ja&gl=jp&curr=JPY`;
  }

  const validAdults = value => Number.isInteger(value) && value >= 1 && value <= MAX_ADULTS;
  function loadPreference(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEY)) || {};
      return { origin: Object.hasOwn(ORIGINS, saved.origin) ? saved.origin : DEFAULTS.origin,
        adults: validAdults(saved.adults) ? saved.adults : DEFAULTS.adults,
        cabin: Object.hasOwn(CABINS, saved.cabin) ? saved.cabin : DEFAULTS.cabin };
    } catch { return { ...DEFAULTS }; }
  }
  function savePreference(storage, { origin, adults, cabin }) {
    try { storage.setItem(KEY, JSON.stringify({ origin, adults, cabin })); } catch { /* 保存できなくても検索はできる */ }
  }

  const dateLabel = iso => `${Number(iso.slice(5, 7))}月${Number(iso.slice(8))}日(${'日月火水木金土'[new Date(toTime(iso)).getUTCDay()]})`;
  const arrivalNote = (returnDate, far) => far ? `日本に着くのは${dateLabel(addDays(returnDate, 1))}ごろです。` : `日本に着くのは${dateLabel(returnDate)}か、夜発の便なら翌朝です。`;

  let current = null;
  function open(event) {
    const doc = root.document, get = id => doc.getElementById(id), dialog = get('flight-search-modal');
    const city = destination(event), trip = defaultTrip(event);
    if (!dialog || !city || !trip) return;
    current = { city, trip };
    if (!dialog.dataset.ready) {
      dialog.dataset.ready = 'true';
      const fill = (id, entries) => { for (const [value, label] of entries) get(id).add(new Option(label, value)); };
      fill('flight-origin', Object.entries(ORIGINS).map(([key, origin]) => [key, origin.label]));
      fill('flight-adults', Array.from({ length: MAX_ADULTS }, (_, i) => [i + 1, `${i + 1}名`]));
      fill('flight-cabin', Object.entries(CABINS).map(([key, cabin]) => [key, cabin.label]));
      for (const id of ['flight-departure', 'flight-return']) get(id).addEventListener('change', render);
      for (const id of ['flight-origin', 'flight-adults', 'flight-cabin']) get(id).addEventListener('change', () => { savePreference(root.localStorage, choice()); render(); });
      for (const [id, day] of [['flight-return-next', 'nextDay'], ['flight-return-last', 'lastDay']]) get(id).addEventListener('change', () => { get('flight-return').value = current.trip[day]; render(); });
      for (const id of ['close-flight-search', 'dismiss-flight-search']) get(id).addEventListener('click', () => dialog.close());
    }
    const preference = loadPreference(root.localStorage);
    get('flight-search-event').textContent = event.title;
    get('flight-search-period').textContent = event.period || event.date;
    get('flight-destination').textContent = `${city.name} (${city.airports.join('・')})`;
    get('flight-departure').min = get('flight-return').min = today();
    get('flight-departure').value = trip.departure; get('flight-return').value = trip.nextDay;
    get('flight-return-next-date').textContent = dateLabel(trip.nextDay); get('flight-return-last-date').textContent = dateLabel(trip.lastDay);
    get('flight-origin').value = preference.origin; get('flight-adults').value = String(preference.adults); get('flight-cabin').value = preference.cabin;
    render();
    dialog.showModal();
  }
  function choice() {
    const get = id => root.document.getElementById(id);
    return { origin: get('flight-origin').value, adults: Number(get('flight-adults').value), cabin: get('flight-cabin').value };
  }
  function render() {
    const get = id => root.document.getElementById(id), { city, trip } = current;
    const departure = get('flight-departure').value, returnDate = get('flight-return').value;
    const url = departure >= today() ? googleFlightsUrl({ departure, returnDate, to: city.airports, ...choice() }) : null;
    const opens = url && searchableFrom(returnDate);
    get('flight-return-next').checked = returnDate === trip.nextDay; get('flight-return-last').checked = returnDate === trip.lastDay;
    get('flight-search-error').hidden = !!url;
    get('flight-arrival').textContent = url ? arrivalNote(returnDate, city.far) : '';
    get('flight-far-note').hidden = !opens;
    get('flight-far-note').textContent = opens ? `この日程の便は、まだ検索できません。${Number(opens.slice(0, 4))}年${Number(opens.slice(5, 7))}月${Number(opens.slice(8))}日ごろから検索できます。` : '';
    get('flight-search-link').hidden = !url || !!opens;
    if (url && !opens) get('flight-search-link').href = url; else get('flight-search-link').removeAttribute('href');
  }

  root.FlightSearch = { KEY, ORIGINS, CABINS, CITIES, destination, defaultTrip, searchableFrom, googleFlightsUrl, arrivalNote, loadPreference, savePreference, open };
})(typeof window !== 'undefined' ? window : globalThis);
