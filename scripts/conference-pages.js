// 学会ごとのページ、学会の一覧、sitemap.xml を events.js から作る。仕様: docs/conference-pages.md
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { SITE, pagePath, pageUrl } = require('../conference-page');
const { listDeadlines, describeTime } = require('../deadline-calendar');

const DIALOGS = ['deadline-calendar-modal', 'hotel-search-modal', 'flight-search-modal', 'transport-search-modal'];
const SCRIPTS = ['japan-holidays.js', 'hotel-search.js', 'flight-search.js', 'transport-search.js', 'deadline-calendar.js', 'conference-page.js'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const embed = data => JSON.stringify(data).replace(/</g, '\\u003c');
const safeUrl = value => { try { const url = new URL(value); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } };

/** 会場名や会長名の整え方は、一覧のカードと同じ関数(script.js)を使う。 */
function loadCardHelpers(root) {
  const context = vm.createContext({ sampleEvents: [], document: { getElementById: () => null, addEventListener: () => {} }, console, setTimeout, clearTimeout, btoa, URL });
  for (const file of ['venues.js', 'companies.js', 'hotel-search.js', 'script.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  const describe = vm.runInContext(`json => { const event = JSON.parse(json), venueNames = getPhysicalVenueNames(event); return JSON.stringify({
    city: getEventCityDisplay(event).value, chair: event.conferenceChair ? getConferenceChairDisplayLabel(event) : '', credit: getEventCreditLabel(event),
    category: event.conferenceCategory ? getConferenceCategoryDisplayLabel(event.conferenceCategory) : '', kind: event.conferenceRegion === 'international' ? '国際学会' : '国内学会',
    venue: getEventVenueName(event) || '', venueHtml: renderVenueHtml(event), venueNames, areas: HotelSearch.searchAreas(event, venueNames, venueMaster),
    periods: getRegistrationPeriods(event), calendarUrl: buildGoogleCalendarTemplateUrl(event) }); }`, context);
  return event => JSON.parse(describe(JSON.stringify(event)));
}

/** 受付期間1つ。状態(受付中など)は、開いた時点で conference-page.js が入れる。 */
function reception(event, { label, heading = 'p', start, deadline, timeZone, open = false, closed = false, extended = false, url, note = '' }) {
  const from = describeTime(event, start, timeZone, { end: false }), to = describeTime(event, deadline, timeZone), link = safeUrl(url);
  const status = closed ? '<span class="reception-status closed">受付終了</span>' : note ? '' : `<span class="reception-status" hidden${from ? ` data-start="${from.instant}"` : ''}${to ? ` data-end="${to.instant}"` : ''}${open ? ' data-open="true"' : ''}></span>`;
  const lines = [from && `開始 ${from.text}`, to && `締切 ${to.text}${extended ? '（延長）' : ''}`, note].filter(Boolean);
  return `<div class="reception"><${heading} class="reception-head">${esc(label)}${status}</${heading}>${lines.map(line => `<p>${esc(line)}</p>`).join('')}`
    + `${link ? `<p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">公式ページで確認する</a></p>` : ''}</div>`;
}
const UNKNOWN = '未発表、または未確認です。';
function abstractHtml(event) {
  const sub = event.abstractSubmission || {}, status = sub.status || 'unknown';
  const note = status === 'unknown' ? (sub.deadline ? '受付が始まっているかは未確認です。' : UNKNOWN) : '';
  return reception(event, { label: '演題募集', heading: 'h2', closed: status === 'closed', start: sub.startDate, deadline: sub.deadline ?? sub.currentDeadline, timeZone: sub.timeZone || event.registration?.timeZone, open: status === 'open', extended: sub.extended === true, url: sub.url, note });
}
function registrationHtml(event, periods) {
  const known = periods.filter(period => period.start || period.deadline);
  if (!known.length) return `<div class="reception"><p>${UNKNOWN}</p></div>`;
  return known.map((period, i) => reception(event, { label: period.label, start: period.start, deadline: period.deadline, timeZone: event.registration?.timeZone,
    url: known[i + 1]?.sourceUrl === period.sourceUrl ? null : period.sourceUrl })).join(''); // 同じ公式ページは最後に1回だけ
}

const deadlineText = entry => `${entry.kind}締切${entry.detail && entry.detail !== entry.kind ? `(${entry.detail})` : ''} ${entry.whenText}`;
const isTentative = event => /予定|未定/.test(event.period || '');

function head({ title, description, url, depth, extra = '' }) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)} - OphthalConf</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="OphthalConf">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${SITE}ogp.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="${depth}style.css">
  <link rel="stylesheet" href="${depth}conference-page.css">
${extra}</head>`;
}

/** 検索エンジンやAIが読む構造化データ。日程か開催地が決まっていない学会には付けない。 */
function structuredData(event, view, url) {
  if (isTentative(event) || !view.city || /未定/.test(view.city)) return '';
  const mode = { Web: 'Online', ハイブリッド: 'Mixed' }[event.format] || 'Offline';
  return `  <script type="application/ld+json">${embed({
    '@context': 'https://schema.org', '@type': 'Event', name: event.title, startDate: event.date, endDate: event.endDate || event.date, url,
    eventAttendanceMode: `https://schema.org/${mode}EventAttendanceMode`,
    location: { '@type': 'Place', name: view.venueNames.join('、') || view.city, address: view.city },
    ...(event.sponsor ? { organizer: { '@type': 'Organization', name: event.sponsor, ...(safeUrl(event.societyUrl) ? { url: safeUrl(event.societyUrl) } : {}) } } : {}),
    ...(safeUrl(event.eventOfficialUrl) ? { sameAs: safeUrl(event.eventOfficialUrl) } : {})
  })}</script>\n`;
}

const button = (id, text) => `<button type="button" id="${id}" class="btn btn-outline" hidden>${text}</button>`;

function conferencePage(event, view, dialogs) {
  const url = pageUrl(event.id), depth = '../../', period = event.period || event.date, official = safeUrl(event.eventOfficialUrl) || safeUrl(event.officialUrl);
  const deadlines = listDeadlines(event), place = /未定/.test(view.city) ? '' : view.city.split('（')[0].trim();
  const { calendarStatus, tags, ...data } = event;
  const facts = [['会期', esc(period)], ['会場', view.venue ? view.venueHtml : '未定'], ['開催地', esc(view.city)], ['会長', esc(view.chair)], ['主催', esc(event.sponsor)], ['認定単位', esc(view.credit)]].filter(([, value]) => value);
  return `${head({ url, depth, title: `${event.title}｜${[period, place].filter(Boolean).join('・')}`,
    description: [`会期 ${period}`, `会場 ${view.venue || '未定'}${place ? `（${place}）` : ''}`, ...deadlines.map(deadlineText)].join('。') + '。', extra: structuredData(event, view, url) })}
<body class="conference-page">
  <header class="conference-page-header"><a href="${depth}" class="conference-page-brand">OphthalConf</a><a href="../">学会の一覧</a></header>
  <main>
    <p class="conference-page-kind">${esc([view.kind, view.category].filter(Boolean).join('・'))}</p>
    <h1>${esc(event.title)}</h1>
    ${event.subtitle ? `<p class="conference-page-subtitle">${esc(event.subtitle)}</p>` : ''}
    <p id="conference-ended" class="conference-page-ended" hidden>この学会は終了しました。</p>
    <dl class="conference-page-card">
      ${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('\n      ')}
    </dl>
    ${official ? `<a class="btn btn-primary conference-page-official" href="${esc(official)}" target="_blank" rel="noopener noreferrer">公式サイトを開く</a>` : ''}
    <section class="conference-page-card">
      ${abstractHtml(event)}
      <h2>参加登録</h2>
      ${registrationHtml(event, view.periods)}
    </section>
    <div class="conference-page-actions">
      <a id="conference-add-calendar" class="btn btn-outline" href="${esc(view.calendarUrl)}" target="_blank" rel="noopener noreferrer">Googleカレンダーに追加</a>
      ${button('conference-deadline', '締切を追加')}
      ${button('conference-hotel', '近くのホテル')}
      ${button('conference-flight', '航空券')}
      ${button('conference-transport', '交通')}
      ${button('conference-share', 'リンクを共有')}
    </div>
    <p id="conference-share-result" class="conference-page-note" role="status"></p>
    <p class="conference-page-note">日程や締切は変更されることがあります。申し込む前に、必ず公式サイトで確認してください。</p>
    <p><a href="${depth}">ほかの眼科の学会を見る</a></p>
  </main>
  ${dialogs}
  <script type="application/json" id="conference-data">${embed({ event: data, venueNames: view.venueNames, areas: view.areas })}</script>
${SCRIPTS.map(file => `  <script src="${depth}${file}"></script>`).join('\n')}
</body>
</html>
`;
}

function listPage(conferences, today) {
  const row = ({ event, view }) => `<tr><td>${esc(event.period || event.date)}</td><th scope="row"><a href="${esc(event.id)}/">${esc(event.title)}</a></th><td>${esc(view.city)}</td><td>${listDeadlines(event).map(entry => esc(deadlineText(entry))).join('<br>') || '—'}</td></tr>`;
  const table = items => `<table class="conference-page-table">
      <thead><tr><th scope="col">会期</th><th scope="col">学会</th><th scope="col">開催地</th><th scope="col">締切</th></tr></thead>
      <tbody>
        ${items.map(row).join('\n        ')}
      </tbody>
    </table>`;
  const ended = ({ event }) => (event.endDate || event.date) < today, sorted = [...conferences].sort((a, b) => a.event.date < b.event.date ? -1 : a.event.date > b.event.date ? 1 : a.event.id < b.event.id ? -1 : 1);
  const past = sorted.filter(ended).reverse();
  return `${head({ url: `${SITE}conferences/`, depth: '../', title: '眼科の学会一覧(会期・演題締切・参加登録)', description: '眼科の国内学会・国際学会の会期、開催地、演題締切、参加登録の締切の一覧です。' })}
<body class="conference-page conference-page-list">
  <header class="conference-page-header"><a href="../" class="conference-page-brand">OphthalConf</a></header>
  <main>
    <h1>眼科の学会一覧</h1>
    <p class="conference-page-note">「—」は、締切が未発表か未確認の学会です。日程や締切は変更されることがあります。申し込む前に、必ず公式サイトで確認してください。</p>
    <p><a href="../">絞り込みやカレンダー表示で探す</a></p>
    ${table(sorted.filter(item => !ended(item)))}
    ${past.length ? `<h2>終了した学会</h2>\n    ${table(past)}` : ''}
  </main>
</body>
</html>
`;
}

/** 公開するファイルの一覧。終了した学会のページも残す(共有されたリンクが切れないように)。 */
function buildConferencePages(root, events, now = new Date()) {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n'), describe = loadCardHelpers(root);
  const dialogs = DIALOGS.map(id => {
    const match = index.match(new RegExp(`<dialog id="${id}"[\\s\\S]*?</dialog>`));
    if (!match) throw new Error(`Missing dialog in index.html: ${id}`);
    return match[0];
  }).join('\n  ');
  const conferences = events.filter(event => event.isConference).map(event => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.id)) throw new Error(`Conference ID cannot be used in a URL: ${event.id}`);
    return { event, view: describe(event) };
  });
  const today = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10); // 日本の日付
  const urls = [SITE, `${SITE}conferences/`, ...conferences.map(({ event }) => pageUrl(event.id))];
  return [
    ...conferences.map(({ event, view }) => ({ file: `${pagePath(event.id)}index.html`, content: conferencePage(event, view, dialogs) })),
    { file: 'conferences/index.html', content: listPage(conferences, today) },
    { file: 'sitemap.xml', content: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')}\n</urlset>\n` }
  ];
}
const ROBOTS = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`;
module.exports = { buildConferencePages, ROBOTS };
