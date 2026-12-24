// Edition abbreviations are supplemental metadata, not part of the official name.
// Deliberately scoped to the Japanese Clinical Ophthalmology Congress.
function normalizeConferenceTitle(title) {
  if (typeof title !== 'string') return title;
  const match = title.match(/^\s*第\s*([0-9０-９]+)\s*回\s*日本臨床眼科学会(?:\s*[（(]\s*臨眼\s*[0-9０-９]{4}\s*[）)])?\s*$/u);
  return match ? `第${match[1].normalize('NFKC')}回 日本臨床眼科学会` : title;
}
// Compare textual content without changing its word order, edition or year.
// Retain subtitle contents; ignore an auxiliary English article only at an
// explicit subtitle boundary, never inside an organization or congress name.
function isFormatOnlyTitleChange(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string' || before === after) return false;
  const key = value => value.normalize('NFKC')
    .replace(/([(:\u2013\u2014])\s*The\s+(?=\S)/gu, '$1')
    .replace(/[\p{White_Space}\p{Punctuation}]/gu, '');
  const original = key(before);
  return !!original && original === key(after);
}
const TITLE_YEAR = /(?<!\d)20\d{2}(?!\d)/g;
const TITLE_EDITION = /第\s*(\d+)\s*回|(?<!\d)(\d+)(?:st|nd|rd|th)\b/gi;
function titleFacts(title) {
  const text = title.normalize('NFKC');
  const editions = [...text.matchAll(TITLE_EDITION)].map(m => Number(m[1] || m[2])).sort((a, b) => a - b);
  const years = [...new Set([...text.matchAll(TITLE_YEAR)].map(m => Number(m[0])))];
  // Main name, bracketed aliases and explicit subtitles are compared as separate names.
  const names = text.split(/[()]|\s[-\u2013\u2014]\s|:\s/u).map(part => part.replace(TITLE_EDITION, ' ').replace(TITLE_YEAR, ' ')
    .replace(/^\s*The\s+/iu, '').replace(/(\S.*?)\s+Annual Meeting\s*$/iu, '$1')
    .replace(/[\p{White_Space}\p{Punctuation}]/gu, '').toLowerCase()).filter(Boolean);
  return { editions, years, names };
}
// True when a proposal only reorders, drops or re-spells what the curated title already says:
// "第5回 日本老視学会学術総会" / "日本老視学会第5回学術総会", "World Glaucoma Congress 2027 (WGC 2027)" / "12th World Glaucoma Congress".
// A different edition, a year other than the event's own, or any new name is a real change.
function isNotationOnlyTitleChange(before, after, eventYear) {
  if (typeof before !== 'string' || typeof after !== 'string' || before === after) return false;
  const current = titleFacts(before), proposed = titleFacts(after);
  if (!current.names.length || !proposed.names.length) return false;
  if (current.editions.length && proposed.editions.length && String(current.editions) !== String(proposed.editions)) return false;
  const knownYears = current.years.length ? current.years : [Number(eventYear)];
  if (proposed.years.some(year => !knownYears.includes(year))) return false;
  return proposed.names.every(name => current.names.includes(name));
}
module.exports = { normalizeConferenceTitle, isFormatOnlyTitleChange, isNotationOnlyTitleChange };
