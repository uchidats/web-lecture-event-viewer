const { addDays } = require('./scheduler');

const AFTER_REGISTRATION_DAYS = 30;
const BEFORE_DEADLINE_DAYS = 14;
const RETRY_DAYS = 7; // How long an unreadable re-check stays due.

/** Dates on which automatically applied values are read again: 30 days later and 14 days before each deadline. */
function planRechecks(fieldChanges, today) {
  const deadlines = new Set(), fields = new Set();
  for (const { field, after } of fieldChanges) {
    fields.add(field.split('.')[0]);
    if (field === 'abstractSubmission.deadline' && after) deadlines.add(String(after).slice(0, 10));
    if (field === 'registration') for (const p of after?.periods || []) if (p.deadline) deadlines.add(String(p.deadline).slice(0, 10));
  }
  const days = [...deadlines].map(d => addDays(d, -BEFORE_DEADLINE_DAYS));
  const later = addDays(today, AFTER_REGISTRATION_DAYS);
  const last = [...deadlines].sort().at(-1);
  if (fields.size && (!last || later <= last)) days.push(later);
  return [...new Set(days)].filter(day => day > today).sort();
}

const mergeRechecks = (current = [], added = []) => [...new Set([...current, ...added])].sort();
const isRecheckDue = (rechecks, today) => (rechecks || []).some(day => day <= today);

/** Drop the due dates; when nothing could be read, keep them for a few more days. */
function settleRechecks(rechecks, today, readable) {
  return (rechecks || []).filter(day => day > today || (!readable && addDays(day, RETRY_DAYS) > today));
}

module.exports = { planRechecks, mergeRechecks, isRecheckDue, settleRechecks };
