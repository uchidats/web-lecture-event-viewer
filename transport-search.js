// 国内学会のカードの「交通」。日時を入れた Google マップの乗換案内と、Google フライトの検索結果を開く。
// ・時刻・便・料金は取得しない。リンクを開くだけ。
// ・マップの data= とフライトの tfs= は非公式のURLパラメータ(2026-12-26 に確認)。日時なしの公式リンクも添える。
// ・仕様: docs/transport-search.md
(function (root) {
  'use strict';
  const { isDomestic, toTime, addDays, daysBetween, today, placeName, transitUrl } = root.HotelSearch;
  const { googleFlightsUrl, searchableFrom } = root.FlightSearch;
  const KEY = 'ophthalconf_transport_search_v1'; // 出発駅。出発地は航空券と共通(FlightSearch.KEY)
  const LOCAL_KM = 60, FLIGHT_KM = 300; // これより近ければ同じ地域 / 飛行機を出さない
  const TIMETABLE_DAYS = 90; // マップの時刻は約100日先まで表示された
  const EVENING = '18:00', MORNING = '08:30', CLOSING = '16:00';

  const ORIGINS = Object.freeze({
    tokyo: { label: '東京', station: '東京駅', airports: '羽田:HND 成田:NRT', at: [35.68, 139.77] },
    osaka: { label: '大阪', station: '新大阪駅', airports: '伊丹:ITM 関西:KIX 神戸:UKB', at: [34.73, 135.50] },
    nagoya: { label: '名古屋', station: '名古屋駅', airports: '中部:NGO 小牧:NKM', at: [35.17, 136.88] },
    fukuoka: { label: '福岡', station: '博多駅', airports: '福岡:FUK', at: [33.59, 130.42] },
    sapporo: { label: '札幌', station: '札幌駅', airports: '新千歳:CTS 丘珠:OKD', at: [43.07, 141.35], island: '北海道' }
  });
  // 都道府県庁の位置と、使う空港。県庁から遠い都市は CITIES で上書きする。
  const TOKYO = '羽田:HND 成田:NRT', KANSAI = '伊丹:ITM 関西:KIX 神戸:UKB';
  const PREFECTURES = {
    北海道: [43.06, 141.35, '新千歳:CTS 丘珠:OKD'], 青森県: [40.82, 140.74, '青森:AOJ'], 岩手県: [39.70, 141.15, '花巻:HNA'], 宮城県: [38.27, 140.87, '仙台:SDJ'],
    秋田県: [39.72, 140.10, '秋田:AXT'], 山形県: [38.24, 140.36, '山形:GAJ'], 福島県: [37.75, 140.47, '福島:FKS'], 茨城県: [36.34, 140.45, '茨城:IBR 羽田:HND 成田:NRT'],
    栃木県: [36.57, 139.88, TOKYO], 群馬県: [36.39, 139.06, TOKYO], 埼玉県: [35.86, 139.65, TOKYO], 千葉県: [35.61, 140.12, TOKYO], 東京都: [35.69, 139.69, TOKYO], 神奈川県: [35.45, 139.64, TOKYO],
    新潟県: [37.90, 139.02, '新潟:KIJ'], 富山県: [36.70, 137.21, '富山:TOY'], 石川県: [36.59, 136.63, '小松:KMQ'], 福井県: [36.07, 136.22, '小松:KMQ'], 山梨県: [35.66, 138.57, TOKYO], 長野県: [36.65, 138.18, '松本:MMJ'],
    岐阜県: [35.39, 136.72, '中部:NGO 小牧:NKM'], 静岡県: [34.98, 138.38, '静岡:FSZ'], 愛知県: [35.18, 136.91, '中部:NGO 小牧:NKM'], 三重県: [34.73, 136.51, '中部:NGO'],
    滋賀県: [35.00, 135.87, KANSAI], 京都府: [35.02, 135.76, KANSAI], 大阪府: [34.69, 135.52, KANSAI], 兵庫県: [34.69, 135.18, KANSAI], 奈良県: [34.69, 135.83, KANSAI], 和歌山県: [34.23, 135.17, '関西:KIX'],
    鳥取県: [35.50, 134.24, '鳥取:TTJ'], 島根県: [35.47, 133.05, '出雲:IZO 米子:YGJ'], 岡山県: [34.66, 133.93, '岡山:OKJ'], 広島県: [34.40, 132.46, '広島:HIJ'], 山口県: [34.19, 131.47, '山口宇部:UBJ'],
    徳島県: [34.07, 134.56, '徳島:TKS'], 香川県: [34.34, 134.04, '高松:TAK'], 愛媛県: [33.84, 132.77, '松山:MYJ'], 高知県: [33.56, 133.53, '高知:KCZ'],
    福岡県: [33.61, 130.42, '福岡:FUK'], 佐賀県: [33.25, 130.30, '佐賀:HSG 福岡:FUK'], 長崎県: [32.74, 129.87, '長崎:NGS'], 熊本県: [32.79, 130.74, '熊本:KMJ'], 大分県: [33.24, 131.61, '大分:OIT'],
    宮崎県: [31.91, 131.42, '宮崎:KMI'], 鹿児島県: [31.56, 130.56, '鹿児島:KOJ'], 沖縄県: [26.21, 127.68, '那覇:OKA']
  };
  const CITIES = { 米子市: [35.43, 133.33, '米子:YGJ'], 北九州市: [33.88, 130.88, '北九州:KKJ 福岡:FUK'], 函館市: [41.77, 140.73, '函館:HKD'], 旭川市: [43.77, 142.37, '旭川:AKJ'] };
  const ISLANDS = ['北海道', '沖縄県']; // 本州などから鉄道で行くのは現実的でない

  const airportList = text => text.split(' ').map(pair => pair.split(':')).map(([name, code]) => ({ name, code }));
  function distanceKm([lat1, lng1], [lat2, lng2]) {
    const rad = Math.PI / 180, half = x => Math.sin(x * rad / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(half(lat2 - lat1) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * half(lng2 - lng1)));
  }

  /** 国内学会の開催地。海外の学会や、都道府県が分からない学会は null。 */
  function location(event) {
    if (!event?.isConference || !isDomestic(event)) return null;
    const text = String(event.cityCountry || ''), prefecture = Object.keys(PREFECTURES).find(name => text.includes(name));
    if (!prefecture) return null;
    const city = text.split(/[/（(]/)[0].trim(), [lat, lng, airports] = CITIES[city] || PREFECTURES[prefecture];
    return { city, prefecture, at: [lat, lng], airports: airportList(airports) };
  }

  /** 出発地ごとに出す手段。同じ地域なら会場までの電車だけ。 */
  function means(place, originKey) {
    const origin = ORIGINS[originKey], km = distanceKm(origin.at, place.at);
    const from = origin.island || '', to = ISLANDS.includes(place.prefecture) ? place.prefecture : '';
    const local = km < LOCAL_KM, rail = local || from === to;
    return { local, rail, flight: !local && (km >= FLIGHT_KM || !rail) };
  }

  /** 前日の夕方か当日の朝に行き、最終日の閉会後に帰る。始まった学会は null。 */
  function defaultTrip(event, todayStr = today()) {
    if (toTime(event?.date) === null || event.date < todayStr) return null;
    const dayBefore = addDays(event.date, -1);
    return { firstDay: event.date, dayBefore: dayBefore < todayStr ? null : dayBefore, lastDay: toTime(event.endDate) !== null && event.endDate > event.date ? event.endDate : event.date };
  }

  /** 会場ごとの行き先。会場名だけでは場所が決まらないことがあるので(天童ホテルなど)、都市名を添える。会場が未定なら都市。 */
  function destinations(event, venueNames) {
    const venues = [...new Set(venueNames.map(placeName).filter(Boolean))], { city } = location(event);
    return venues.length ? venues.map(name => ({ name: name.includes(city) ? name : `${name} ${city}`, label: name })) : [{ name: city, label: `${city}（会場未定）` }];
  }

  /** 時刻がまだ出ない日程は、行きと帰りを同じ週数だけ早めて、約4週間先の同じ曜日で代える。祝日と年末年始は避ける。早める日数を返す。 */
  function timetableShift(go, back, todayStr = today()) {
    if (daysBetween(todayStr, back) <= TIMETABLE_DAYS) return 0;
    const special = iso => !!root.OPHTHAL_JAPAN_HOLIDAYS?.[iso] || iso.slice(5) >= '12-28' || iso.slice(5) <= '01-04';
    let shift = Math.floor((daysBetween(todayStr, go) - 28) / 7) * 7;
    while (shift > 0 && [go, back].some(date => special(addDays(date, -shift)))) shift -= 7;
    return Math.max(shift, 0);
  }

  /** JRの指定席は乗車日の1か月前に発売。前の月に同じ日がなければ、その月の1日。 */
  function ticketSaleDate(date) {
    const [y, m, d] = date.split('-').map(Number), sale = new Date(Date.UTC(y, m - 2, d));
    return sale.getUTCDate() === d ? sale.toISOString().slice(0, 10) : `${date.slice(0, 8)}01`;
  }

  const isTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  /** 日時を入れた乗換案内。8j は現地の時刻を UTC とみなした秒。条件が正しくなければ null。 */
  function googleTransitUrl({ from, to, date, time, arrive = false }) {
    if (!from || !to || toTime(date) === null || !isTime(time)) return null;
    const [h, m] = time.split(':').map(Number);
    return `https://www.google.com/maps/dir/${encodeURIComponent(from)}/${encodeURIComponent(to)}/data=!4m6!4m5!2m3!6e${arrive ? 1 : 0}!7e2!8j${toTime(date) / 1000 + h * 3600 + m * 60}!3e3?hl=ja&gl=jp`;
  }

  const cleanStation = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  function loadStations(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEY))?.stations || {};
      return Object.fromEntries(Object.keys(ORIGINS).filter(key => typeof saved[key] === 'string' && cleanStation(saved[key])).map(key => [key, cleanStation(saved[key])]));
    } catch { return {}; }
  }
  function saveStation(storage, origin, station) {
    const stations = loadStations(storage), name = cleanStation(station);
    if (!name || name === ORIGINS[origin].station) delete stations[origin]; else stations[origin] = name;
    try { storage.setItem(KEY, JSON.stringify({ stations })); } catch { /* 保存できなくても検索はできる */ }
  }

  const dateLabel = iso => `${Number(iso.slice(5, 7))}月${Number(iso.slice(8))}日(${'日月火水木金土'[new Date(toTime(iso)).getUTCDay()]})`;
  const withYear = (iso, known) => `${iso.slice(0, 4) === known.slice(0, 4) ? '' : `${Number(iso.slice(0, 4))}年`}${dateLabel(iso)}`; // 年は、前に書いた年と違うときだけ
  function ticketNote(go, back, todayStr = today()) {
    let known = todayStr;
    const when = date => {
      const sale = ticketSaleDate(date);
      if (sale <= todayStr) return sale === todayStr ? '今日の午前10時から' : '発売中';
      const label = withYear(sale, known); known = sale;
      return `${label}の午前10時から`;
    };
    return `JRの指定席の発売は、行きが${when(go)}、帰りが${when(back)}です。`;
  }

  const get = id => root.document.getElementById(id);
  let current = null;
  function open(event, venueNames) {
    const dialog = get('transport-search-modal'), place = location(event), trip = defaultTrip(event);
    if (!dialog || !place || !trip) return;
    current = { place, trip, arrive: false };
    if (!dialog.dataset.ready) {
      dialog.dataset.ready = 'true';
      for (const [key, origin] of Object.entries(ORIGINS)) get('transport-origin').add(new Option(origin.label, key));
      get('transport-origin').addEventListener('change', () => {
        const preference = root.FlightSearch.loadPreference(root.localStorage);
        root.FlightSearch.savePreference(root.localStorage, { ...preference, origin: get('transport-origin').value });
        showOrigin();
      });
      get('transport-station').addEventListener('change', () => { saveStation(root.localStorage, get('transport-origin').value, get('transport-station').value); render(); });
      get('transport-go-evening').addEventListener('change', () => setOutbound(false));
      get('transport-go-morning').addEventListener('change', () => setOutbound(true));
      for (const id of ['transport-to', 'transport-go-date', 'transport-go-time', 'transport-back-date', 'transport-back-time']) get(id).addEventListener('change', render);
      for (const id of ['close-transport-search', 'dismiss-transport-search']) get(id).addEventListener('click', () => dialog.close());
    }
    get('transport-search-event').textContent = event.title;
    get('transport-search-period').textContent = event.period || event.date;
    const places = destinations(event, venueNames);
    get('transport-to').replaceChildren(...places.map(({ name, label }) => new Option(label, name)));
    get('transport-to-choice').hidden = places.length < 2; get('transport-to-one').hidden = places.length > 1;
    get('transport-to-name').textContent = places[0].label;
    get('transport-go-date').min = get('transport-back-date').min = today();
    get('transport-go-evening-date').textContent = trip.dayBefore ? dateLabel(trip.dayBefore) : ''; get('transport-go-morning-date').textContent = dateLabel(trip.firstDay);
    get('transport-times').open = false;
    get('transport-back-date').value = trip.lastDay; get('transport-back-time').value = CLOSING;
    get('transport-origin').value = root.FlightSearch.loadPreference(root.localStorage).origin;
    showOrigin();
    dialog.showModal();
  }
  /** 出発地を変えたら、出発駅と行きの初期値を入れ直す。 */
  function showOrigin() {
    const origin = get('transport-origin').value;
    get('transport-station').value = loadStations(root.localStorage)[origin] || ORIGINS[origin].station;
    setOutbound(means(current.place, origin).local || !current.trip.dayBefore);
  }
  function setOutbound(morning) {
    current.arrive = morning;
    get('transport-go-date').value = morning ? current.trip.firstDay : current.trip.dayBefore;
    get('transport-go-time').value = morning ? MORNING : EVENING;
    render();
  }
  function setLink(id, href) {
    get(id).hidden = !href;
    if (href) get(id).href = href; else get(id).removeAttribute('href');
  }
  function render() {
    const { place, trip, arrive } = current, originKey = get('transport-origin').value, { local, rail, flight } = means(place, originKey);
    const station = cleanStation(get('transport-station').value) || ORIGINS[originKey].station, to = get('transport-to').value;
    const go = { date: get('transport-go-date').value, time: get('transport-go-time').value }, back = { date: get('transport-back-date').value, time: get('transport-back-time').value };
    // 飛行機だけのときは、日付のほかは使わない。
    for (const field of get('transport-search-modal').querySelectorAll('.transport-rail-only')) field.hidden = !rail;
    const valid = [go, back].every(leg => toTime(leg.date) !== null && (!rail || isTime(leg.time))) && go.date >= today()
      && (rail ? `${back.date} ${back.time}` > `${go.date} ${go.time}` : back.date >= go.date);
    get('transport-go-choice').hidden = local || !trip.dayBefore;
    get('transport-go-evening').checked = !arrive && go.date === trip.dayBefore; get('transport-go-morning').checked = arrive && go.date === trip.firstDay;
    get('transport-go-time-label').textContent = arrive ? '会場に着く時刻' : '出発時刻';
    get('transport-search-error').hidden = valid;

    get('transport-rail').hidden = !valid || !rail;
    if (valid && rail) {
      const shift = timetableShift(go.date, back.date), goDay = addDays(go.date, -shift), backDay = addDays(back.date, -shift);
      get('transport-rail-title').textContent = local ? '会場までの電車' : '新幹線・電車';
      get('transport-rail-times').textContent = `行き ${dateLabel(go.date)} ${go.time}${arrive ? '着' : '発'}、帰り ${dateLabel(back.date)} ${back.time}発`;
      setLink('transport-rail-go', googleTransitUrl({ from: station, to, date: goDay, time: go.time, arrive }));
      setLink('transport-rail-back', googleTransitUrl({ from: to, to: station, date: backDay, time: back.time }));
      get('transport-rail-estimate').hidden = !shift;
      get('transport-rail-estimate').textContent = shift ? `先の日程でまだ時刻が出ていないため、同じ曜日の${[...new Set([goDay, backDay])].map(dateLabel).join('と')}の時刻で開きます。目安としてご覧ください。` : '';
      get('transport-ticket-note').hidden = local;
      get('transport-ticket-note').textContent = local ? '' : ticketNote(go.date, back.date);
      setLink('transport-rail-plain', transitUrl(station, to));
    }
    get('transport-flight').hidden = !valid || !flight;
    if (valid && flight) {
      const from = airportList(ORIGINS[originKey].airports), opens = searchableFrom(back.date), names = airports => airports.map(airport => airport.name).join('・');
      get('transport-flight-route').textContent = `${names(from)} ⇔ ${names(place.airports)}（行き ${dateLabel(go.date)}、帰り ${dateLabel(back.date)}）`;
      setLink('transport-flight-link', opens ? null : googleFlightsUrl({ departure: go.date, returnDate: back.date, from: from.map(a => a.code), to: place.airports.map(a => a.code) }));
      get('transport-flight-far').hidden = !opens;
      get('transport-flight-far').textContent = opens ? `この日程の便は、まだ検索できません。${withYear(opens, today())}ごろから検索できます。` : '';
    }
  }

  root.TransportSearch = { KEY, ORIGINS, PREFECTURES, CITIES, airportList, distanceKm, location, means, defaultTrip, destinations, timetableShift, ticketSaleDate, ticketNote, googleTransitUrl, loadStations, saveStation, open };
})(typeof window !== 'undefined' ? window : globalThis);
