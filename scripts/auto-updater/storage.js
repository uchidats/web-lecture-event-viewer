const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { normalizeDate } = require('./extract');
const { validRegistration } = require('./registration');
const { auditConferenceIdentities } = require('../conference-identity');

function loadEvents(root) {
  const file = path.join(root, 'events.js');
  const original = fs.readFileSync(file, 'utf8');
  const match = original.match(/^([\s\S]*?\bconst sampleEvents\s*=\s*)(\[[\s\S]*\])(\s*;\s*)$/);
  if (!match) throw new Error('events.js must contain a JSON-compatible sampleEvents array');
  // Parse JSON, never execute a downloaded or modified JS dataset.
  const events = JSON.parse(match[2]);
  validateEvents(events);
  return { file, original, events, serialize: data => match[1] + JSON.stringify(data, null, 2).replace(/\n/g, original.includes('\r\n') ? '\r\n' : '\n') + match[3] };
}

function validateEvents(events, baseline) {
  if (!Array.isArray(events) || !events.length) throw new Error('Empty/invalid event array');
  const ids = new Set();
  for (const e of events) {
    if (!e.id || ids.has(e.id)) throw new Error('Duplicate/missing event ID');
    if (e.venues !== undefined && (!Array.isArray(e.venues) || !e.venues.length || e.venues.some(v=>!v||typeof v.name!=='string'||!v.name.trim()||
      (v.mapUrl!==undefined&&(!URL.canParse(v.mapUrl)||new URL(v.mapUrl).protocol!=='https:'||new URL(v.mapUrl).username||new URL(v.mapUrl).password))))) throw new Error('Invalid venues');
    ids.add(e.id);
    if (e.specialty !== undefined) {
      const specialties = Array.isArray(e.specialty) ? e.specialty : [e.specialty];
      if (!specialties.length || specialties.some(value => typeof value !== 'string' || !value.trim()) || new Set(specialties).size !== specialties.length) throw new Error('Invalid specialty labels');
    }
    if (e.registration && !validRegistration(e.registration)) throw new Error(`Invalid registration periods: ${e.id}`);
    for (const field of ['eventOfficialUrl', 'societyUrl']) if (e[field]) {
      const url = new URL(e[field]);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid official URL');
    }
    for (const field of ['date', 'endDate']) if (e[field] && (!/^\d{4}-\d{2}-\d{2}$/.test(e[field]) || !normalizeDate(e[field]))) throw new Error('Invalid event date format');
    if (e.date && e.endDate && e.endDate < e.date) throw new Error('Invalid event date order');
  }
  for (const e of events) if (e.parentConferenceId && !events.some(p => p.id === e.parentConferenceId && p.isConference)) throw new Error('Invalid parentConferenceId');
  const identityIssues = auditConferenceIdentities(events);
  if (identityIssues.length) throw new Error(`Conference identity conflict: ${JSON.stringify(identityIssues)}`);
  if (baseline && (events.length !== baseline.length || events.some((e, i) => e.id !== baseline[i].id))) throw new Error('Records/IDs/order must not change');
}

function readJson(file, fallback) { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : structuredClone(fallback); }
function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, file);
}
function writeJson(file, value) { atomicWrite(file, JSON.stringify(value, null, 2) + '\n'); }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function mergeReview(previous, entries, checkedAt) {
  if (!Array.isArray(previous.items)) throw new Error('Invalid review queue schema');
  const items = structuredClone(previous.items);
  for (const entry of entries) {
    const identity = [entry.eventId, entry.field, entry.value, entry.reason, entry.url];
    const legacyId = hash(JSON.stringify(identity));
    const id = entry.candidateUrl ? hash(JSON.stringify([...identity, entry.candidateUrl])) : legacyId;
    // Inspection-only discovery candidates have null values: preserve each distinct URL.
    const existing = items.find(item => item.id === id ||
      (entry.candidateUrl && item.id === legacyId && item.candidateUrl === entry.candidateUrl));
    if (existing) { existing.lastSeen = checkedAt; existing.occurrences++; }
    else items.push({ ...entry, id, status: 'needs-review', firstSeen: checkedAt, lastSeen: checkedAt, occurrences: 1 });
  }
  // Exceptions are never silently discarded, even if a later fetch cannot reproduce them.
  return { version: 1, updatedAt: checkedAt, items };
}

const checks = [
  ...['events.js', 'script.js', 'analytics.js', 'companies.js', 'venues.js', 'conference-sources.js', 'scripts/update-conferences.js',
    'scripts/auto-updater/fetch.js', 'scripts/auto-updater/extract.js', 'scripts/auto-updater/policy.js',
    'scripts/auto-updater/storage.js', 'scripts/auto-updater/pipeline.js', 'scripts/auto-updater/mass-change.js', 'scripts/auto-updater/registration.js', 'scripts/auto-updater/event-urls.js',
    'scripts/auto-updater/deadline-evidence.js','scripts/auto-updater/image-evidence.js','scripts/auto-updater/important-followup.js','scripts/auto-updater/registration-followup.js','scripts/audit-2027-h1-deadlines.js',
    'conference-discovery-sources.js', 'scripts/auto-updater/discovery.js', 'scripts/apply-reviewed-event-urls.js',
    'scripts/gemini-monitor/constants.js', 'scripts/gemini-monitor/scheduler.js', 'scripts/gemini-monitor/fetcher.js',
    'scripts/gemini-monitor/extractor.js', 'scripts/gemini-monitor/gemini-analyzer.js', 'scripts/gemini-monitor/classifier.js',
    'scripts/gemini-monitor/rollback-manager.js', 'scripts/gemini-monitor/notifier.js', 'scripts/gemini-monitor/firestore-client.js',
    'scripts/gemini-monitor/applier.js', 'scripts/gemini-monitor/monitor.js', 'scripts/run-gemini-monitor.js',
    'scripts/gemini-monitor/google-url-discoverer.js', 'scripts/gemini-monitor/change-filter.js', 'scripts/gemini-monitor/safety-gate.js',
    'scripts/gemini-monitor/notification-policy.js', 'scripts/send-gemini-monitor-notification.js'].map(file => ['--check', file]),
  ['scratch/test_live_calendar_only.js'], ['scratch/test_deadline_review_policy.js'], ['scratch/test_ended_conferences.js'], ['scratch/test_calendar_ended_visibility.js'], ['scratch/test_conference_history.js'], ['scratch/test_domestic_conference_chairs.js'],
  ['scratch/test_venue_master.js'], ['scratch/test_multiple_venues.js'], ['scratch/test_multiple_venues_updater.js'], ['scratch/test_comprehensive_regression.js'],
  ['scratch/test_abstract_submission.js'], ['scratch/test_abstract_deadline_boundaries.js'], ['scratch/test_auto_updater.js'],
  ['scratch/test_brand_storage.js'], ['scratch/test_companies.js'], ['scratch/test_time_zones.js'],
  ['scratch/test_venue_update_policy.js'], ['scratch/test_registration.js'], ['scratch/test_registration_phases.js'], ['scratch/test_registration_sort.js'], ['scratch/test_registration_timezones.js'], ['scratch/test_filter_state.js'], ['scratch/test_event_urls.js'], ['scratch/test_event_url_discovery.js'], ['scratch/test_bot_protected_event_urls.js'], ['scratch/test_ascrs_2027_official.js'],
  ['scratch/test_gemini_monitor_regression.js'], ['scratch/test_registration_followup.js'], ['scratch/test_important_followup.js'],
  ['scratch/test_gemini_notifications_and_acknowledgements.js'],
  ['scratch/test_gemini_staged_auto_updater.js'],
  ['scratch/test_google_url_discovery.js'],
  ['scratch/test_gigan_url_pattern.js'],
  ['scratch/test_gemini_discovery_grounding.js'],
  ['scratch/test_gemini_year_evidence.js'], ['scratch/test_monitor_reading.js'],
  ['scratch/test_calendar_view.js'], ['scratch/test_calendar_wheel.js'], ['scratch/test_public_demo_removal.js'], ['scratch/test_joint_conference_titles.js'], ['scratch/test_gemini_registration_safety.js'],
  ['scratch/test_multiple_specialties.js'],
  ['scratch/test_pediatric_2026_identity.js'], ['scratch/test_ringan_titles.js'], ['scratch/test_international_venue_display.js'], ['scratch/test_registration_display.js'],
  ['scratch/test_attendance_registration.js'], ['scratch/test_conference_region_labels.js'], ['scratch/test_conference_card_tags.js'], ['scratch/test_card_deadline_labels.js'], ['scratch/test_monitor_zero_update_delivery.js'],
  ['scratch/test_gemini_notification_policy.js'], ['scratch/test_monitor_mail_reduction.js'], ['scratch/test_verified_auto_apply.js'], ['scratch/test_analytics.js'], ['scratch/test_calendar_export.js'], ['scratch/test_hotel_search.js'], ['scratch/test_flight_search.js'], ['scratch/test_transport_search.js'], ['scratch/test_conference_pages.js'], ['scratch/test_deadline_calendar.js']
];
function runChecks(root) {
  const results = [];
  for (const args of checks) {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 60000 });
    results.push({ command: `node ${args.join(' ')}`, passed: result.status === 0 && !result.error,
      output: ((result.stdout || '') + (result.stderr || '')).trim(), error: result.error?.message });
    if (!results.at(-1).passed) return { passed: false, results };
  }
  return { passed: true, results };
}

function assertCleanMain(root) {
  const git = args => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr || 'Git check failed');
    return r.stdout.trim();
  };
  if (git(['branch', '--show-current']) !== 'main') throw new Error('Apply requires main');
  if (git(['status', '--porcelain'])) throw new Error('Apply requires a clean working tree');
  return git(['rev-parse', 'HEAD']);
}

module.exports = { loadEvents, validateEvents, readJson, atomicWrite, writeJson, hash, mergeReview, runChecks, assertCleanMain };
