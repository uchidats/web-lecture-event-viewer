// 締切カレンダー。演題締切と参加登録締切を、カレンダーアプリ用の配信ファイル(.ics)と画面のダイアログの両方で使う。
// ・配信ファイルは scripts/build-dual-site.js が公開のたびに events.js から作る。
// ・仕様: docs/deadline-calendar.md
(function (root) {
  'use strict';
  const SITE = 'https://medconf.jp/ophthalconf/';
  const FEEDS = Object.freeze([
    { key: 'all', file: 'calendar/deadlines.ics', label: 'すべての学会', name: '眼科学会の締切' },
    { key: 'domestic', file: 'calendar/deadlines-domestic.ics', label: '国内学会のみ', name: '眼科学会の締切（国内）' },
    { key: 'international', file: 'calendar/deadlines-international.ics', label: '国際学会のみ', name: '眼科学会の締切（国際）' }
  ]);
  const JAPAN = 'Asia/Tokyo', LAST_ZONE = 'Etc/GMT+12', DAY = 86400000; // LAST_ZONE: 日付の終わりが最も遅い地域

  const pad = n => String(n).padStart(2, '0');
  const compact = iso => iso.replace(/-/g, '');
  const addDays = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
  const jpDate = iso => { const [y, m, d] = iso.split('-').map(Number); return `${y}年${m}月${d}日(${'日月火水木金土'[new Date(iso).getUTCDay()]})`; };
  const safeUrl = value => { try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; } };

  /** 「2027-01-19T23:59」「2026-07-31 17:00」「2027-02-05」。時刻がなければ time は null。 */
  function parseLocal(value) {
    const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?$/.exec(typeof value === 'string' ? value : '');
    if (!m || Number.isNaN(Date.parse(m[1])) || new Date(m[1]).toISOString().slice(0, 10) !== m[1] || +m[2] > 23 || +m[3] > 59) return null;
    return { date: m[1], time: m[2] ? `${m[2]}:${m[3]}` : null };
  }
  function inZone(instant, timeZone) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(instant)).map(part => [part.type, part.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }
  function toInstant(date, time, timeZone) {
    const wall = Date.parse(`${date}T${time}Z`);
    let instant = wall;
    for (let i = 0; i < 3; i++) { const shown = inZone(instant, timeZone); instant += wall - Date.parse(`${shown.date}T${shown.time}Z`); }
    return instant;
  }
  const validZone = zone => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return typeof zone === 'string'; } catch { return false; } };
  const zoneName = zone => new Intl.DateTimeFormat('ja-JP', { timeZone: zone, timeZoneName: 'long' }).formatToParts(new Date(0)).find(p => p.type === 'timeZoneName').value;

  const eventZone = (event, timeZone) => [timeZone, event.timeZone, event.region === '海外' ? null : JAPAN].find(validZone) || null;
  /** 学会ごとのページに書く日時と、その時刻。海外の時刻には日本時間を添える。時刻がなければ、開始は0時、締切は23:59とみなす。 */
  function describeTime(event, value, timeZone, { end = true } = {}) {
    const local = parseLocal(value);
    if (!local) return null;
    const zone = eventZone(event, timeZone), instant = toInstant(local.date, local.time || (end ? '23:59' : '00:00'), zone || LAST_ZONE) + (end ? 59999 : 0);
    const text = `${jpDate(local.date)}${local.time ? ` ${local.time}` : ''}`;
    if (zone === JAPAN) return { instant, text };
    if (!zone || !local.time) return { instant, text: `${text}（現地${local.time ? '時間' : 'の日付'}）` };
    const japan = inZone(instant, JAPAN);
    return { instant, text: `日本時間 ${jpDate(japan.date)} ${japan.time}（現地 ${text}）` };
  }

  function createEntry(event, { id, kind, detail, value, timeZone, url }) {
    const local = parseLocal(value);
    if (!local || local.date > event.date) return null; // 会期後の締切は、誤りか、当日参加の受付期間
    const zone = eventZone(event, timeZone);
    const foreign = zone !== JAPAN;
    const instant = toInstant(local.date, local.time || '23:59', zone || LAST_ZONE);
    const japan = zone && local.time ? inZone(instant, JAPAN) : null;
    // 海外の締切は日本時間の翌朝になることが多い。見落とさないよう、公式の日付と日本時間の日付の早いほうに置く。
    const date = japan && japan.date < local.date ? japan.date : local.date;
    const shortDate = iso => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;
    const when = !foreign ? (local.time ? ` ${local.time}` : '')
      : japan ? `(日本時間${japan.date === date ? '' : ` ${shortDate(japan.date)}`} ${japan.time})` : local.time ? `(現地時間 ${local.time})` : '(現地の日付)';
    const whenText = japan ? `${jpDate(japan.date)} ${japan.time}${foreign ? '(日本時間)' : ''}`
      : local.time ? `${jpDate(local.date)} ${local.time}(現地時間)` : `${jpDate(local.date)}${foreign ? '(現地の日付)' : ''}`;
    const lines = [
      `締切: ${whenText}`,
      foreign && japan ? `公式の表記: ${jpDate(local.date)} ${local.time}(${zoneName(zone)})` : null,
      local.time ? null : '時刻は公式ページで確認してください。',
      detail ? `区分: ${detail}` : null,
      `会期: ${event.endDate && event.endDate !== event.date ? `${jpDate(event.date)}～${jpDate(event.endDate)}` : jpDate(event.date)}`
    ].filter(Boolean);
    return {
      uid: `${event.id}-${id}@medconf.jp`, kind, detail: detail || '', date, instant, whenText, title: `${kind}締切${when}｜${event.title}`,
      url: [url, event.eventOfficialUrl, event.officialUrl].find(safeUrl) || null, lines
    };
  }

  /** 1学会の締切。当日参加の受付、会期に入ってからの期限、締切日のない受付は含めない。 */
  function listDeadlines(event) {
    if (!event?.isConference || !parseLocal(event.date)) return [];
    const entries = [], abstract = event.abstractSubmission, registration = event.registration;
    entries.push(createEntry(event, { id: 'abstract', kind: '演題', value: abstract?.deadline ?? abstract?.currentDeadline,
      timeZone: abstract?.timeZone || registration?.timeZone, url: abstract?.url }));
    const used = {};
    for (const period of Array.isArray(registration?.periods) ? registration.periods : []) {
      if (period.category === 'onsite' || period.advanceEligible === false || parseLocal(period.deadline)?.date >= event.date) continue;
      const category = period.category || 'other', count = used[category] = (used[category] || 0) + 1;
      entries.push(createEntry(event, { id: `registration-${category}${count > 1 ? `-${count}` : ''}`, kind: category === 'early' ? '早期登録' : '参加登録', detail: period.label,
        value: period.deadline, timeZone: registration.timeZone, url: period.sourceUrl }));
    }
    return entries.filter(Boolean).sort((a, b) => a.instant - b.instant);
  }
  const upcomingDeadlines = (event, now = Date.now()) => listDeadlines(event).filter(entry => entry.instant >= now);

  const matchesFeed = (event, key) => key === 'all' || (event.conferenceRegion === 'international' || event.eventType === '海外学会' ? 'international' : 'domestic') === key;
  const describe = entry => [...entry.lines, entry.url ? `公式ページ: ${entry.url}` : null, '締切は変更されることがあります。申し込む前に公式ページで確認してください。', SITE].filter(Boolean).join('\n');

  const escapeText = value => String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  /** RFC 5545: 1行を75オクテット以内に折り返す。 */
  function fold(line) {
    let folded = '', size = 0;
    for (const char of line) {
      const code = char.codePointAt(0), bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (size + bytes > 75) { folded += '\r\n '; size = 1; }
      folded += char; size += bytes;
    }
    return folded;
  }
  /** 締切日の終日予定。通知は1週間前と前日の午前9時(購読したGoogleカレンダーでは無視され、カレンダー側の設定が使われる)。 */
  function buildIcs(entries, { name = null, now = new Date() } = {}) {
    const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const alarm = (trigger, entry) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(entry.title)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OphthalConf//Deadlines//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      ...(name ? [`X-WR-CALNAME:${escapeText(name)}`, `X-WR-TIMEZONE:${JAPAN}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H'] : []),
      ...entries.flatMap(entry => [
        'BEGIN:VEVENT', `UID:${entry.uid}`, `DTSTAMP:${stamp}`, `SUMMARY:${escapeText(entry.title)}`, `DESCRIPTION:${escapeText(describe(entry))}`,
        ...(entry.url ? [`URL:${entry.url}`] : []),
        `DTSTART;VALUE=DATE:${compact(entry.date)}`, `DTEND;VALUE=DATE:${compact(addDays(entry.date, 1))}`, 'TRANSP:TRANSPARENT',
        ...alarm('-P6DT15H', entry), ...alarm('-PT15H', entry), 'END:VEVENT'
      ]),
      'END:VCALENDAR', ''
    ].map(fold).join('\r\n');
  }
  /** 公開する配信ファイル。過ぎた締切も残す(消すと、利用者のカレンダーからも消える)。 */
  function buildFeeds(events, now = new Date()) {
    return FEEDS.map(feed => ({ file: feed.file, content: buildIcs(events.filter(event => matchesFeed(event, feed.key)).flatMap(listDeadlines)
      .sort((a, b) => a.instant - b.instant || (a.uid < b.uid ? -1 : 1)), { name: feed.name, now }) }));
  }

  const googleTemplateUrl = entry => 'https://calendar.google.com/calendar/render?action=TEMPLATE'
    + `&text=${encodeURIComponent(entry.title)}&dates=${compact(entry.date)}/${compact(addDays(entry.date, 1))}&details=${encodeURIComponent(describe(entry))}`;
  /** 購読用のリンク。どの画面で開いても、公開中のサイトの配信ファイルを指す。 */
  function subscriptionLinks(key) {
    const url = SITE + (FEEDS.find(feed => feed.key === key) || FEEDS[0]).file, webcal = url.replace(/^https:/, 'webcal:');
    return { url, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
  }

  function download(entry) {
    const doc = root.document, link = doc.createElement('a'), url = URL.createObjectURL(new Blob([buildIcs([entry])], { type: 'text/calendar;charset=utf-8' }));
    link.href = url; link.download = `${entry.uid.split('@')[0]}.ics`;
    doc.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function renderEntry(entry) {
    const doc = root.document, make = (tag, className, text) => { const node = doc.createElement(tag); node.className = className; node.textContent = text; return node; };
    const item = make('li', 'deadline-item', ''), text = make('div', 'deadline-item-text', ''), actions = make('div', 'deadline-item-actions', '');
    text.append(make('strong', '', `${entry.kind}締切${entry.detail && entry.detail !== entry.kind ? `(${entry.detail})` : ''}`), make('span', '', entry.whenText));
    const google = make('a', 'btn btn-outline', 'Google'), file = make('button', 'btn btn-outline', 'iPhone・その他');
    google.href = googleTemplateUrl(entry); google.target = '_blank'; google.rel = 'noopener noreferrer'; google.title = 'Googleカレンダーの登録画面を開く';
    file.type = 'button'; file.title = 'カレンダーファイル(.ics)をダウンロード'; file.addEventListener('click', () => download(entry));
    actions.append(google, file); item.append(text, actions);
    return item;
  }
  function renderLinks() {
    const get = id => root.document.getElementById(id), links = subscriptionLinks(get('deadline-feed').value);
    get('deadline-subscribe-google').href = links.google; get('deadline-subscribe-apple').href = links.webcal; get('deadline-feed-url').value = links.url;
    get('deadline-copy').textContent = 'コピー';
  }
  async function copyUrl() {
    const get = id => root.document.getElementById(id), field = get('deadline-feed-url');
    let copied = false;
    try { await root.navigator.clipboard.writeText(field.value); copied = true; } catch { field.select(); }
    get('deadline-copy').textContent = copied ? 'コピーしました' : '選択しました';
  }
  /** event を渡すと、その学会の締切を先に表示する。 */
  function open(event = null) {
    const get = id => root.document.getElementById(id), dialog = get('deadline-calendar-modal');
    if (!dialog) return;
    if (!dialog.dataset.ready) {
      dialog.dataset.ready = 'true';
      for (const feed of FEEDS) get('deadline-feed').add(new Option(feed.label, feed.key));
      get('deadline-feed').addEventListener('change', renderLinks);
      get('deadline-copy').addEventListener('click', copyUrl);
      for (const id of ['close-deadline-calendar', 'dismiss-deadline-calendar']) get(id).addEventListener('click', () => dialog.close());
    }
    const entries = event ? upcomingDeadlines(event) : [];
    get('deadline-one').hidden = entries.length === 0;
    get('deadline-one-event').textContent = event ? event.title : '';
    get('deadline-one-list').replaceChildren(...entries.map(renderEntry));
    renderLinks();
    dialog.showModal();
    dialog.querySelector('.dialog-body').scrollTop = 0;
  }

  const api = { FEEDS, listDeadlines, upcomingDeadlines, describeTime, buildIcs, buildFeeds, googleTemplateUrl, subscriptionLinks, open };
  root.DeadlineCalendar = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
