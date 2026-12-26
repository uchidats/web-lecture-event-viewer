// Real apply + full regression gate, entirely in an isolated copy (no network).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runUpdater } = require('../scripts/auto-updater/pipeline');
const { loadEvents } = require('../scripts/auto-updater/storage');
const registry = require('../conference-sources');
const {normalizeConferenceTitle}=require('../scripts/auto-updater/titles');
async function main() {
  const root = path.resolve(__dirname, '..');
  const original = fs.readFileSync(path.join(root, 'events.js'), 'utf8');
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'conference-updater-integration-'));
  for (const file of ['events.js', 'script.js', 'deadline-calendar.js', 'analytics.js', 'venues.js', 'companies.js', 'index.html', 'style.css', 'conference-sources.js', 'conference-discovery-sources.js', 'review-model.js', 'firestore.rules', 'calendar-view.js', 'japan-holidays.js', 'google-calendar.js', 'hotel-search.js', 'flight-search.js', 'transport-search.js', 'conference-page.js', 'conference-page.css', 'ogp.png']) fs.copyFileSync(path.join(root, file), path.join(isolated, file));
  for (const dir of ['scripts', 'scratch', 'docs', '.github']) fs.cpSync(path.join(root, dir), path.join(isolated, dir), { recursive: true });
  fs.mkdirSync(path.join(isolated, 'reports'), {recursive: true});
  for (const entry of fs.readdirSync(path.join(root, 'reports'), { withFileTypes: true })) {
    if (entry.isFile()) fs.copyFileSync(path.join(root, 'reports', entry.name), path.join(isolated, 'reports', entry.name));
  }
  const data = loadEvents(isolated);
  const baselines = JSON.parse(fs.readFileSync(path.join(root, 'scratch/fixtures/auto-updater/baseline-pilots.json'), 'utf8'));
  // Restore updater pilot values while retaining newer, unrelated fields such as registration.
  for(const seed of Object.values(baselines))assert.equal(seed.title,normalizeConferenceTitle(seed.title),'Pilot snapshot must contain the official title');
  const seededEvents=data.events.map(e=>{
    const merged=baselines[e.id]?{...e,...baselines[e.id]}:e;
    return {...merged,title:normalizeConferenceTitle(merged.title)};
  });
  const ringan=seededEvents.filter(e=>/^第\d+回 日本臨床眼科学会$/.test(e.title));
  assert.equal(ringan.length,3);
  for(const event of ringan)assert.equal(event.title,data.events.find(e=>e.id===event.id).title,'Seeding preserves the curated official title');
  const isolatedBaseline = data.serialize(seededEvents);
  fs.writeFileSync(path.join(isolated, 'events.js'), isolatedBaseline);
  const source = registry.sources.find(s => s.id === 'conf-jp-surgery-2027');
  const result = await runUpdater({
    root: isolated, config: { ...registry, discovery: { enabled: false }, sources: [source] }, apply: true, enforceGit: false,
    checkedAt: '2026-10-04T13:00:00Z',
    getPage: async page => ({ ...page, html: fs.readFileSync(path.join(root, 'scratch/fixtures/auto-updater', `${source.id}-${page.role}.html`), 'utf8') })
  });
  assert.equal(result.outcome, 'applied', JSON.stringify({ stopReason: result.stopReason, tests: result.tests }));
  assert.ok(result.tests.passed);
  assert.ok(result.tests.results.every(t => t.passed));
  assert.equal(loadEvents(isolated).events.length, 91);
  for(const event of ringan)assert.equal(loadEvents(isolated).events.find(e=>e.id===event.id).title,event.title,'Apply does not restore the abbreviation');
  assert.equal(fs.readFileSync(path.join(isolated, result.backup, 'events.js'), 'utf8'), isolatedBaseline);
  assert.equal(fs.readFileSync(path.join(root, 'events.js'), 'utf8'), original);
  console.log(`PASS: isolated real apply (${result.autoChanges.length} fields) + all ${result.tests.results.length} syntax/regression gates; original main dataset unchanged`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
