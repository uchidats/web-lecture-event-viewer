// Build a static artifact with identical root and /ophthalconf/ applications.
const fs = require('node:fs');
const path = require('node:path');
const { loadEvents } = require('./auto-updater/storage');
const { buildFeeds } = require('../deadline-calendar');
const { buildConferencePages, ROBOTS } = require('./conference-pages');
const PUBLIC_FILES = ['index.html', 'style.css', 'review.css', 'venues.js', 'companies.js', 'events.js',
  'google-calendar-config.js', 'google-calendar.js', 'hotel-search.js', 'flight-search.js', 'transport-search.js', 'deadline-calendar.js', 'conference-page.js', 'conference-page.css', 'ogp.png', 'script.js', 'firebase-config.js', 'firebase-auth.js',
  'review-data.js', 'review-config.js', 'review-model.js', 'review-ui.js', 'gemini-review-ui.js',
  'calendar-view.js', 'japan-holidays.js', 'analytics.js', 'analytics.css', 'vendor/fullcalendar-6.1.21/index.global.min.js',
  'vendor/fullcalendar-6.1.21/ja.global.min.js', 'vendor/fullcalendar-6.1.21/LICENSE.md'];
const PUBLIC_REPORTS = ['auto-update-review.json', 'auto-update-report.json', 'venue-corrections.json',
  'event-url-audit-2026-10-07.json', 'event-url-missing-audit-2026-10-08.json', 'event-metadata-audit-2026-10-09.json',
  'gemini-monitor-state.json', 'gemini-rollback-history.json'];

function buildDualSite(root = path.resolve(__dirname, '..')) {
  root = path.resolve(root);
  const output = path.resolve(root, '_site'), marker = path.join(output, '.ophthalconf-generated');
  if (output !== path.join(root, '_site') || output === root) throw new Error('Unsafe output directory');
  // Only remove our own generated directory; never delete a source directory or follow a link.
  if (fs.existsSync(output)) {
    if (fs.lstatSync(output).isSymbolicLink() || !fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') !== 'dual-site-v1')
      throw new Error('Refusing to replace an unrecognized _site directory');
  }
  for (const file of [...PUBLIC_FILES, 'CNAME', 'reports/auto-update-review.json']) {
    if (!fs.existsSync(path.join(root, file)) || !fs.lstatSync(path.join(root, file)).isFile()) throw new Error('Missing public asset: ' + file);
  }
  if (fs.readFileSync(path.join(root, 'CNAME'), 'utf8').trim() !== 'medconf.jp') throw new Error('Unexpected CNAME');
  if (fs.existsSync(output)) fs.rmSync(output, { recursive: true });
  fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(marker, 'dual-site-v1');
  const copied = [];
  function copy(file) {
    const source = path.join(root, file);
    if (fs.lstatSync(source).isSymbolicLink()) throw new Error('Public assets must not be symlinks');
    for (const base of [output, path.join(output, 'ophthalconf')]) {
      const target = path.join(base, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target);
    }
    copied.push(file);
  }
  PUBLIC_FILES.forEach(copy);
  for (const file of PUBLIC_REPORTS) if (fs.existsSync(path.join(root, 'reports', file))) copy('reports/' + file);
  const monitorDir = path.join(root, 'reports', 'gemini-monitor');
  if (fs.existsSync(monitorDir)) {
    for (const entry of fs.readdirSync(monitorDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.json')) copy('reports/gemini-monitor/' + entry.name);
    }
  }
  function copyDocs(directory) {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('Docs must not be symlinks');
      const file = directory + '/' + entry.name;
      if (entry.isDirectory()) copyDocs(file);
      else if (/\.(md|txt|pdf|png|svg|jpg)$/i.test(entry.name)) copy(file);
    }
  }
  if (fs.existsSync(path.join(root, 'docs'))) copyDocs('docs');
  fs.copyFileSync(path.join(root, 'CNAME'), path.join(output, 'CNAME'));
  // カレンダーアプリが定期的に読みに来る締切の配信ファイル。元のファイルはなく、公開のたびに events.js から作る。
  const { events } = loadEvents(root), write = ({ file, content }) => {
    for (const base of [output, path.join(output, 'ophthalconf')]) {
      const target = path.join(base, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content);
    }
    return file;
  };
  const generated = buildFeeds(events).map(write);
  // 学会ごとのページと一覧も、同じく events.js から作る。robots.txt は公開ルートにだけ置く。
  const pages = buildConferencePages(root, events).map(write);
  fs.writeFileSync(path.join(output, 'robots.txt'), ROBOTS);
  return { output, files: copied, generated, pages, rootUrl: 'https://medconf.jp/', applicationUrl: 'https://medconf.jp/ophthalconf/' };
}
if (require.main === module) console.log(JSON.stringify(buildDualSite(), null, 2));
module.exports = { buildDualSite, PUBLIC_FILES, PUBLIC_REPORTS };
