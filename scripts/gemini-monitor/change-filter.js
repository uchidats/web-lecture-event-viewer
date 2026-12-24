const { isNotationOnlyTitleChange } = require('../auto-updater/titles');
const { samePlace } = require('../shadow-review/places');
const { normText, isEmptyValue, valueKey } = require('../shadow-review/normalize');

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const day = value => (typeof value === 'string' ? value.slice(0, 10) : '');

/** True when the proposal says the same thing as the stored value in another notation. */
function isNotationOnly(event, change, todayStr, hasOtherAbstractChange) {
  const { field, after } = change;
  if (typeof after !== 'string') return false;
  if (field === 'title') return isNotationOnlyTitleChange(event.title, after, String(event.date || '').slice(0, 4));
  if (field === 'cityCountry') return Boolean(samePlace(event.cityCountry, after));
  if (field === 'venue') return Boolean(event.venue) && normText(event.venue) === normText(after);
  // The site derives "closed" from the stored deadline, so writing it adds nothing. "upcoming" -> "open" is still needed.
  if (field === 'abstractSubmission.status') {
    const deadline = day(event.abstractSubmission?.deadline);
    return after === 'closed' && Boolean(deadline) && deadline < todayStr && !hasOtherAbstractChange;
  }
  return false;
}

/**
 * Separate proposals into those that may continue (changes) and those a human must decide (guarded).
 * Notation-only proposals are dropped: they would replace curated display values with an equivalent.
 */
function filterFieldChanges(event, fieldChanges, todayStr) {
  const changes = [], guarded = [];
  const isAbstract = c => c.field.startsWith('abstractSubmission.');
  const deadline = fieldChanges.find(c => c.field === 'abstractSubmission.deadline');
  // An accepted deadline is extended in practice, not advanced: an earlier date is typically a start date read as the deadline.
  // Its companions (status, start date, ...) were derived from the same reading, so they are held together.
  const backdated = Boolean(deadline && day(deadline.before) && day(deadline.after) && day(deadline.after) < day(deadline.before));
  const hasOtherAbstractChange = fieldChanges.some(c => isAbstract(c) && c.field !== 'abstractSubmission.status');

  for (const change of fieldChanges) {
    if (isNotationOnly(event, change, todayStr, hasOtherAbstractChange)) continue;
    if (backdated && isAbstract(change)) {
      guarded.push({ ...change, validationReason: '登録済みの演題締切より前の日付への変更のため、公式ページでの確認が必要です' });
    } else if (['title', 'cityCountry', 'venue'].includes(change.field) && typeof change.after === 'string' &&
      JAPANESE.test(event[change.field] || '') && !JAPANESE.test(change.after)) {
      guarded.push({ ...change, validationReason: '日本語表記を英語表記に置き換える案のため、自動では反映しません' });
    } else changes.push(change);
  }
  return { changes, guarded };
}

/** Remove changes without a proposed value: there is nothing an administrator could adopt. */
function splitUnresolved(items) {
  const actionable = [], unresolved = [];
  for (const item of items) {
    const changes = Array.isArray(item.fieldChanges) ? item.fieldChanges : [];
    const empty = changes.filter(c => isEmptyValue(c.after));
    if (empty.length) unresolved.push({ ...item, fieldChanges: empty });
    if (!changes.length || empty.length < changes.length) actionable.push(empty.length ? { ...item, fieldChanges: changes.filter(c => !isEmptyValue(c.after)) } : item);
  }
  return { actionable, unresolved };
}

/** Stable identities of what an item asks the administrator to decide. Free-text reasons vary per run and are not used. */
function reviewItemKeys(item) {
  const changes = (item.fieldChanges || []).filter(c => !isEmptyValue(c.after));
  if (!changes.length) return [`${item.eventId}|${item.structuredReason?.code || 'review'}`];
  return changes.map(c => `${item.eventId}|${c.field}|${valueKey(c.after)}`);
}

module.exports = { filterFieldChanges, splitUnresolved, reviewItemKeys };
