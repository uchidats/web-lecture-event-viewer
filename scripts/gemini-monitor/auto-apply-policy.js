const { abstractStatus } = require('../auto-updater/important-followup');
const { isEmptyValue, parseDateTime, compareDates } = require('../shadow-review/normalize');

/*
 * The confidence score is the AI's judgement of the page as a whole; the dates come from the rule-based reader.
 * A high score therefore does not mean that a date is right, so a value is applied without a human only when both
 * readers found it on their own and it fills a blank.
 */

const isBlank = value => isEmptyValue(value) || value === 'unknown';
const isAbstract = change => change.field.startsWith('abstractSubmission.');
const labelKey = label => String(label || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
const AI_ONLY = 'AIの読み取りだけで、プログラムの読み取りでは確認できないため';
const show = value => (value ? String(value).replace('T', ' ') : 'なし');

/** "YYYY-MM-DD" with an optional "THH:MM", or null when the text is not one date. */
function readDate(value) {
  const parsed = parseDateTime(value);
  return parsed ? parsed.date + (parsed.time ? 'T' + parsed.time : '') : null;
}

/** Same calendar day, and the same time when both sides state one. */
const sameDate = (a, b) => ['identical', 'format-only', 'time-added', 'time-dropped'].includes(compareDates(a, b));

function abstractProblem(event, changes, reading, { today, hasRuleReading }) {
  const stored = event.abstractSubmission || {};
  const overwritten = changes.filter(c => c.field !== 'abstractSubmission.status' && !isBlank(c.before));
  if (overwritten.length) return '登録済みの演題募集情報を書き換える変更のため';

  // A status that follows from the stored dates is not a new fact.
  if (changes.every(c => c.field === 'abstractSubmission.status') && stored.deadline && stored.startDate &&
    changes.every(c => c.after === abstractStatus(stored, today))) return null;

  if (!hasRuleReading) return AI_ONLY;
  const projected = { ...stored };
  for (const c of changes) projected[c.field.split('.')[1]] = c.after;
  if (!reading.abstract_deadline) return 'AIの読み取りで演題締切を確認できなかったため';
  if (!sameDate(reading.abstract_deadline, projected.deadline)) {
    return `演題締切の読み取りが一致しないため（プログラム：${show(projected.deadline)}／AI：${show(reading.abstract_deadline)}）`;
  }
  const fillsStartOnly = changes.some(c => c.field === 'abstractSubmission.startDate') && Boolean(stored.deadline);
  if (projected.startDate && (reading.abstract_start_date || fillsStartOnly) && !sameDate(reading.abstract_start_date, projected.startDate)) {
    return `募集開始日の読み取りが一致しないため（プログラム：${show(projected.startDate)}／AI：${show(reading.abstract_start_date)}）`;
  }
  return null;
}

function registrationProblem(change, reading) {
  const before = change.before?.periods || [], after = change.after?.periods;
  if (!Array.isArray(after)) return '参加登録期間をAIとプログラムの両方で確認できなかったため';
  const unconfirmed = [];
  for (const period of after) {
    const old = before.find(p => labelKey(p.label) === labelKey(period.label));
    if (old && ['start', 'deadline'].some(k => old[k] && old[k] !== period[k])) return '登録済みの参加登録期間を書き換える変更のため';
    if (!old || ['start', 'deadline'].some(k => !old[k] && period[k])) unconfirmed.push(period);
  }
  if (before.some(p => !after.some(n => labelKey(n.label) === labelKey(p.label)))) return '登録済みの参加登録期間を書き換える変更のため';

  const readings = Array.isArray(reading.registration_periods) ? reading.registration_periods : [];
  if (unconfirmed.length && !readings.length) return 'AIの読み取りで参加登録期間を確認できなかったため';
  const confirmed = period => readings.some(r => (period.deadline
    ? sameDate(r.deadline, period.deadline) && (!r.start || !period.start || sameDate(r.start, period.start))
    : sameDate(r.start, period.start)));
  const missing = unconfirmed.filter(period => !confirmed(period)).map(p => p.label);
  return missing.length ? `参加登録期間の読み取りが一致しないため（${missing.join('、')}）` : null;
}

/**
 * Split changes that passed every other check into those that may be applied without a human and those that may not.
 * @param {Object} reading - the AI output, including its own dates
 * @param {{ today: string, hasRuleReading: boolean }} context - hasRuleReading: the abstract values came from the rule-based reader
 * @returns {{ verified: Array, held: Array }} held changes carry a validationReason
 */
function splitVerifiedChanges(event, changes, reading, context) {
  const verified = [], held = [];
  const settle = (group, problem) => {
    if (problem) held.push(...group.map(c => ({ ...c, validationReason: problem })));
    else verified.push(...group);
  };
  const abstract = changes.filter(isAbstract);
  if (abstract.length) settle(abstract, abstractProblem(event, abstract, reading, context));
  for (const change of changes) {
    if (isAbstract(change)) continue;
    if (change.field === 'registration') settle([change], registrationProblem(change, reading));
    else settle([change], isBlank(change.before) ? AI_ONLY : '登録済みの内容を書き換える変更のため');
  }
  return { verified, held };
}

/** Scheduled re-check of an applied value: report what the AI now reads differently from the stored record. */
function recheckDifferences(event, reading) {
  const differences = [];
  const stored = event.abstractSubmission?.deadline, read = readDate(reading.abstract_deadline);
  if (stored && read && !sameDate(read, stored)) {
    differences.push({ field: 'abstractSubmission.deadline', before: stored, after: read, severity: 'medium',
      validationReason: '自動登録後の再確認で、AIの読み取りが登録済みの演題締切と異なったため' });
  }
  const readings = (Array.isArray(reading.registration_periods) ? reading.registration_periods : []).filter(r => readDate(r.deadline));
  for (const period of event.registration?.periods || []) {
    if (!period.deadline || readings.some(r => sameDate(r.deadline, period.deadline))) continue;
    const named = readings.find(r => labelKey(r.label) === labelKey(period.label));
    if (named) differences.push({ field: 'registration', before: `${period.label} ${show(period.deadline)}`, after: `${period.label} ${show(readDate(named.deadline))}`,
      severity: 'medium', validationReason: '自動登録後の再確認で、AIの読み取りが登録済みの参加登録期間と異なったため' });
  }
  return differences;
}

/** A deadline the AI reads later than the stored one, while it can still be met. Only a human may accept it. */
function extensionReadByAi(event, reading, today) {
  const stored = readDate(event.abstractSubmission?.deadline), read = readDate(reading.abstract_deadline);
  if (!stored || !read || sameDate(read, stored) || read <= stored || read.slice(0, 10) < today) return null;
  return { field: 'abstractSubmission.deadline', before: event.abstractSubmission.deadline, after: read, severity: 'medium',
    validationReason: 'AIが登録済みより遅い演題締切を読み取ったため（締切延長の可能性）' };
}

module.exports = { splitVerifiedChanges, recheckDifferences, extensionReadByAi, sameDate, readDate };
