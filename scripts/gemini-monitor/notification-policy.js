const { reviewItemKeys } = require('./change-filter');

const MAX_ITEMS = 5;
const KEEP_DAYS = 120; // An item still open after this long is announced once more.
const emptyMemory = () => ({ version: 1, failing: false, items: {} });

/**
 * Decide whether a scheduled run has anything the administrator has not been told yet.
 * Pure: the caller stores `memory` only after the email was delivered (or when no email is needed).
 *
 * Reasons to send: a review item that was never announced, or the first failed run after a successful one.
 */
function planNotification(report, previous, today) {
  const memory = { ...emptyMemory(), ...previous, items: { ...(previous?.items || {}) } };
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  for (const [key, date] of Object.entries(memory.items)) if (date < cutoff) delete memory.items[key];

  const failed = Boolean(report.monitorIncomplete || (report.workflowStatus && report.workflowStatus !== 'success'));
  const failureStarted = failed && !memory.failing;
  memory.failing = failed;

  const all = [...(report.adminVisibleItems || []), ...(report.deferredReviewItems || [])];
  const isNew = item => reviewItemKeys(item).some(key => !memory.items[key]);
  const unseen = all.filter(isNew);
  // Only what the email lists counts as announced; the rest follows in the next run.
  const newItems = unseen.slice(0, MAX_ITEMS);
  for (const item of newItems) for (const key of reviewItemKeys(item)) memory.items[key] ||= today;

  return { send: failureStarted || newItems.length > 0, failureStarted, newItems,
    remainingNew: unseen.length - newItems.length, knownCount: all.length - unseen.length, memory };
}

module.exports = { planNotification, emptyMemory };
