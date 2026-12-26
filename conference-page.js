// 学会ごとのページ(conferences/<学会ID>/)のボタンと受付状態。リンクの共有は、一覧のカードでも使う。
// ページは scripts/conference-pages.js が公開のたびに作る。仕様: docs/conference-pages.md
(function (root) {
  'use strict';
  const SITE = 'https://medconf.jp/ophthalconf/', DAY = 86400000;
  const pagePath = id => `conferences/${id}/`;
  const pageUrl = id => SITE + pagePath(id); // どの画面から共有しても、公開中のページを指す

  /** スマートフォンでは共有画面を開き、それ以外ではリンクをコピーする。 */
  async function share({ id, title }) {
    const url = pageUrl(id), { navigator } = root;
    if (navigator.share && root.matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, url }); return 'shared'; } catch (error) { if (error.name === 'AbortError') return 'cancelled'; }
    }
    try { await navigator.clipboard.writeText(url); return 'copied'; } catch { return 'failed'; }
  }

  /** 開いた時点の受付状態。start と end は時刻(ミリ秒)か null。open は、受付中と分かっている期間。 */
  function receptionStatus({ start = null, end = null, open = false }, now = Date.now()) {
    if (end !== null && now > end) return { kind: 'closed', text: '締切済' };
    if (start !== null && now < start) return { kind: 'upcoming', text: '受付前' };
    const rest = end === null ? '' : end - now < DAY ? '残り24時間以内' : `あと${Math.floor((end - now) / DAY)}日`;
    if (open || start !== null) return { kind: 'open', text: `受付中${rest && `・${rest}`}` };
    return rest ? { kind: 'open', text: `締切まで${rest}` } : null;
  }

  function init(document) {
    const { event, venueNames, areas } = JSON.parse(document.getElementById('conference-data').textContent);
    const get = id => document.getElementById(id), { HotelSearch, FlightSearch, TransportSearch, DeadlineCalendar } = root;
    const show = (id, visible, action) => { get(id).hidden = !visible; if (visible) get(id).addEventListener('click', action); };
    const ended = (event.endDate || event.date) < HotelSearch.today();
    get('conference-ended').hidden = !ended;
    get('conference-add-calendar').hidden = ended;
    show('conference-deadline', DeadlineCalendar.upcomingDeadlines(event).length > 0, () => DeadlineCalendar.open(event));
    show('conference-hotel', areas.length > 0 && !!HotelSearch.defaultStay(event), () => HotelSearch.open(event, areas));
    show('conference-flight', !!FlightSearch.destination(event) && !!FlightSearch.defaultTrip(event), () => FlightSearch.open(event));
    show('conference-transport', !!TransportSearch.location(event) && !!TransportSearch.defaultTrip(event), () => TransportSearch.open(event, venueNames));
    show('conference-share', true, async () => {
      const result = await share(event);
      get('conference-share-result').textContent = { copied: 'リンクをコピーしました。', failed: 'コピーできませんでした。アドレス欄のリンクをお使いください。' }[result] || '';
    });
    for (const node of document.querySelectorAll('.reception-status:not(.closed)')) {
      const time = name => node.dataset[name] ? Number(node.dataset[name]) : null;
      const status = receptionStatus({ start: time('start'), end: time('end'), open: node.dataset.open === 'true' });
      node.textContent = status?.text || ''; node.className = `reception-status ${status?.kind || ''}`; node.hidden = !status;
    }
  }

  const api = { SITE, pagePath, pageUrl, share, receptionStatus };
  root.ConferencePage = api;
  if (root.document?.getElementById('conference-data')) init(root.document);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
