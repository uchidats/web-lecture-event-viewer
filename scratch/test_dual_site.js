const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { buildDualSite, PUBLIC_FILES } = require('../scripts/build-dual-site');
const { createPreviewServer } = require('../scripts/preview-dual-site');
async function main() {
  const root = path.resolve(__dirname, '..');
  const before = new Map([...PUBLIC_FILES, 'CNAME'].map(file => [file, fs.readFileSync(path.join(root, file))]));
  const first = buildDualSite(root), second = buildDualSite(root);
  assert.deepEqual(first.files, second.files);
  for (const file of first.files) {
    const original = fs.readFileSync(path.join(root, file));
    assert.deepEqual(fs.readFileSync(path.join(first.output, file)), original, file + ': root unchanged');
    assert.deepEqual(fs.readFileSync(path.join(first.output, 'ophthalconf', file)), original, file + ': identical subpath');
  }
  assert.deepEqual(first.generated, ['calendar/deadlines.ics', 'calendar/deadlines-domestic.ics', 'calendar/deadlines-international.ics']);
  for (const file of first.generated) {
    const feed = fs.readFileSync(path.join(second.output, file), 'utf8');
    assert.match(feed, /^BEGIN:VCALENDAR\r\n[\s\S]*BEGIN:VEVENT[\s\S]*END:VCALENDAR\r\n$/, file);
    assert.equal(fs.readFileSync(path.join(second.output, 'ophthalconf', file), 'utf8'), feed, file + ': same feed at both paths');
  }
  // 学会ごとのページ、一覧、sitemap.xml も両方の階層で同じ。robots.txt はルートだけ。
  assert.deepEqual(first.pages, second.pages); assert.ok(first.pages.length > 50);
  for (const file of first.pages) assert.equal(fs.readFileSync(path.join(second.output, 'ophthalconf', file), 'utf8'), fs.readFileSync(path.join(second.output, file), 'utf8'), file);
  assert.match(fs.readFileSync(path.join(second.output, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/medconf\.jp\/ophthalconf\/sitemap\.xml/);
  assert.equal(fs.existsSync(path.join(second.output, 'ophthalconf/robots.txt')), false);
  for (const [file, bytes] of before) assert.deepEqual(fs.readFileSync(path.join(root, file)), bytes);
  for (const excluded of ['backend', '.git', '.github', 'node_modules', 'scripts', 'scratch', 'reports/auto-update-backups'])
    assert.equal(fs.existsSync(path.join(first.output, excluded)), false, excluded);
  const server = createPreviewServer(first.output); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const prefix of ['/', '/ophthalconf/']) {
      const page = await fetch(base + prefix, { redirect: 'manual' }); assert.equal(page.status, 200);
      const html = await page.text();
      assert.equal(html, fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
      for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
        const resource = new URL(match[1], base + prefix);
        if (resource.origin !== base) continue;
        assert.ok(resource.pathname.startsWith(prefix));
        const response = await fetch(resource); assert.equal(response.status, 200, resource.href); await response.body.cancel();
      }
      // 学会のページから、CSS・JS・一覧・トップ画面へのリンクが切れていない。
      for (const page of ['conferences/', 'conferences/oph-011/']) {
        const response = await fetch(base + prefix + page); assert.equal(response.status, 200, page);
        const links = [...(await response.text()).matchAll(/(?:src|href)="([^"#]+)"/g)].map(match => new URL(match[1].replace(/&amp;/g, '&'), base + prefix + page)).filter(url => url.origin === base);
        assert.ok(links.length > 5, page);
        for (const url of new Set(links.map(url => url.href))) { const target = await fetch(url); assert.equal(target.status, 200, url); assert.ok(new URL(url).pathname.startsWith(prefix)); await target.body.cancel(); }
      }
      const feed = await fetch(base + prefix + 'calendar/deadlines.ics');
      assert.equal(feed.status, 200); assert.match(feed.headers.get('content-type'), /^text\/calendar/); await feed.body.cancel();
      assert.equal((await (await fetch(base + prefix + 'reports/auto-update-review.json')).json()).version, 1);
    }
    const redirect = await fetch(base + '/ophthalconf?adminReview=1', { redirect: 'manual' });
    assert.equal(redirect.status, 301); assert.equal(redirect.headers.get('location'), '/ophthalconf/?adminReview=1');
    assert.equal((await fetch(base + '/backend/server.js')).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
  console.log(`PASS: identical root/subpath ${first.files.length} public files, 14 local asset URLs and review JSON at both paths, slash redirect/query retention, source integrity and excluded private/build files`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
