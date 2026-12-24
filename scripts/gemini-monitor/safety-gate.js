const { loadEvents, atomicWrite, runChecks } = require('../auto-updater/storage');

const failedCommand = result => (result.results || []).find(r => !r.passed)?.command || 'regression check';

/**
 * Validate the updated events.js with the regression suite. When it fails, keep the events that pass and
 * restore only the ones that break it, so a single bad proposal cannot block every other verified update.
 *
 * @param {string} root - Repository root whose events.js was just updated
 * @param {string} originalText - events.js content before this run
 * @param {Object} [options] - { check } replaceable check runner: root => ({ passed, results })
 * @returns {{ held: Array<{eventId: string, failedCheck: string}>, checked: boolean }}
 */
function isolateFailingUpdates(root, originalText, options = {}) {
  const check = options.check || runChecks;
  const updated = loadEvents(root);
  if (updated.original === originalText) return { held: [], checked: false };
  const full = check(root);
  if (full.passed) return { held: [], checked: true };

  atomicWrite(updated.file, originalText);
  const base = loadEvents(root);
  const changed = updated.events.filter((event, i) => JSON.stringify(event) !== JSON.stringify(base.events[i]));
  if (changed.length === 1) return { held: [{ eventId: changed[0].id, failedCheck: failedCommand(full) }], checked: true };

  let accepted = base.events, acceptedText = originalText;
  const held = [];
  for (const event of changed) {
    const candidate = accepted.map(current => (current.id === event.id ? event : current));
    const text = base.serialize(candidate);
    atomicWrite(base.file, text);
    const result = check(root);
    if (result.passed) { accepted = candidate; acceptedText = text; } else {
      held.push({ eventId: event.id, failedCheck: failedCommand(result) });
      atomicWrite(base.file, acceptedText);
    }
  }
  return { held, checked: true };
}

module.exports = { isolateFailingUpdates };
