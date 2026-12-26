const { text, compact, blocks } = require('../auto-updater/extract');
const { plain, dates } = require('../auto-updater/deadline-evidence');

/** One line that keeps the spaces between words: "19 January 2027" must not become "19January2027". */
const oneLine = value => text(value).replace(/\s+/g, ' ').trim();

const EXCERPT_LIMIT = 6000;
const PERIOD_WORDS = /募集|締め?切|受付期間|登録期間|参加登録|事前登録|演題登録|延長|abstract|submission|deadline|registration|early.?bird|\b(?:before|after|until|by)\b/i;

/**
 * Lines with a date, together with their neighbours: a heading such as 「演題募集期間」 and its dates are
 * usually on separate lines, and a reader that sees only one of them cannot tell what the date means.
 */
function datedExcerpt(html, event = {}, limit = EXCERPT_LIMIT) {
  const lines = plain(html).split('\n').map(line => line.trim()).filter(Boolean);
  const base = { ...event, date: event.date || '2000-01-01' };
  const kept = new Set();
  lines.forEach((line, i) => {
    if (line.length > 1500 || !dates(line, base).some(d => d.value)) return;
    const near = lines.slice(Math.max(0, i - 2), i + 3).join('\n');
    if (!PERIOD_WORDS.test(near)) return;
    for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j++) kept.add(j);
  });
  const parts = [];
  let previous = -1, size = 0;
  for (const i of [...kept].sort((a, b) => a - b)) {
    const line = lines[i].slice(0, 400);
    if (size + line.length > limit) { parts.push('…'); break; }
    if (previous >= 0 && i > previous + 1) parts.push('…');
    parts.push(line);
    size += line.length + 1;
    previous = i;
  }
  return parts.join('\n');
}

/** A linked page titled for another year belongs to a past or later conference. */
function isOtherYear(html, event) {
  const title = oneLine(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const heading = oneLine(html.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1] || '');
  const year = String(event.date || '').slice(0, 4);
  const years = [...`${title} ${heading}`.matchAll(/(?<!\d)20\d{2}(?!\d)/g)].map(m => m[0]);
  return Boolean(year) && years.length > 0 && !years.includes(year);
}

/**
 * Everything the AI reads: the summary of the official page and the dated lines of it and of its linked pages.
 * @param {Array<{url: string, html: string}>} pages - official registration and abstract pages, one hop away
 */
function buildMonitoringContext(rawHtml, event, pages = []) {
  const context = extractMonitoringContext(rawHtml, event);
  const sections = [];
  const main = datedExcerpt(rawHtml || '', event);
  if (main) sections.push(`[Lines around dates on the target page]\n${main}`);
  context.registrationPages = [];
  for (const page of pages) {
    if (isOtherYear(page.html, event)) continue;
    const title = oneLine(page.html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const excerpt = datedExcerpt(page.html, event);
    context.registrationPages.push({ url: page.url, title, excerpt });
    sections.push(`[Linked official page] ${title}\nURL: ${page.url}\n${excerpt || '(no dated line about submission or registration)'}`);
  }
  if (sections.length) context.summaryPromptText += `\n\n${sections.join('\n\n')}`;
  return context;
}

/**
 * Extract concise structured facts from HTML so Gemini receives only relevant content.
 * Avoids passing entire multi-megabyte HTML documents.
 */
function extractMonitoringContext(html, currentEvent = {}) {
  if (!html) {
    return {
      title: '',
      headings: [],
      overviewPairs: [],
      datesText: '',
      venueText: '',
      abstractText: '',
      registrationText: '',
      nextMeetingNotice: '',
      detectedYears: [],
      detectedEditions: [],
      summaryPromptText: 'HTML content is empty.'
    };
  }

  // Strip scripts, styles, navigations, footers
  const cleanHtml = html
    .replace(/<(script|style|noscript|iframe|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  // 1. Page title
  const titleMatch = cleanHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? oneLine(titleMatch[1]) : '';

  // 2. Headings (h1 - h3)
  const headings = [...cleanHtml.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
    .map(m => oneLine(m[1]))
    .filter(h => h.length > 0 && h.length < 300)
    .slice(0, 15);

  // 3. Key-value overview blocks (dl, table, etc.)
  const rawPairs = blocks(cleanHtml);
  const overviewPairs = [];
  let datesText = '';
  let venueText = '';
  const multipleVenueCandidates=[];
  let venueCountUnconfirmed = false;
  let abstractText = '';
  let registrationText = '';
  let nextMeetingNotice = '';

  // Only structured locations belonging to this exact event/edition are candidates.
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1]);
      const nodes = Array.isArray(parsed) ? parsed : parsed['@graph'] || [parsed];
      for (const node of nodes) {
        if (node['@type'] !== 'Event' || !currentEvent.title || compact(node.name) !== compact(currentEvent.title) ||
            String(node.startDate || '').slice(0, 4) !== String(currentEvent.date || '').slice(0, 4)) continue;
        const venues = require('../auto-updater/venues').venuesFromLocations(node.location);
        if (venues) multipleVenueCandidates.push(venues);
      }
    } catch (_) { /* Invalid or unrelated structured data cannot establish venues. */ }
  }

  for (const [key, val] of rawPairs) {
    const k = compact(key);
    const v = oneLine(val);
    if (!k || !v) continue;

    if (/^(学会名|大会名|会議名|名称|会名|Title|Meeting)$/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 200) });
    } else if (/^(会期|日程|日時|開催期間|Dates?)$/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 200) });
      datesText += ` ${v}`;
    } else if (/^(会場|会場名|開催会場|開催地|開催都市|Venue|Location|City)$/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 200) });
      venueText += ` ${v}`;
      if(/^(会場|会場名|開催会場|Venue|Location)$/i.test(k)){
        const extracted=require('../auto-updater/venues').extractVenueSection(val,text);
        if(extracted.venues)multipleVenueCandidates.push(extracted.venues);
        if(extracted.ambiguous)venueCountUnconfirmed = true;
      }
    } else if (/^(主催|主催学会|主催団体|会長|Organizer|President)$/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 200) });
    } else if (/^(テーマ|大会テーマ|Theme)$/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 200) });
    } else if (/演題|Abstract/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 300) });
      abstractText += ` ${k}: ${v}`;
    } else if (/参加登録|Registration/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 300) });
      registrationText += ` ${k}: ${v}`;
    } else if (/次回|Next/i.test(k)) {
      overviewPairs.push({ label: k, value: v.slice(0, 300) });
      nextMeetingNotice += ` ${k}: ${v}`;
    }
  }

  // 4. Fallback search for abstract / registration / next meeting in text paragraphs if overview is empty
  const plainText = text(cleanHtml);
  if (!datesText) {
    const scheduleMatches = plainText.match(/(?:会期|開催日(?:程)?|開催期間|Conference Dates?)\s*[:：]?[^\n]{0,200}/gi);
    if (scheduleMatches) datesText = scheduleMatches.slice(0, 2).join(' | ');
  }
  if (!abstractText) {
    const abstractMatches = plainText.match(/(?:演題(?:募集|登録|締切)|Call for Abstracts)[^\n]{0,250}/gi);
    if (abstractMatches) abstractText = abstractMatches.slice(0, 3).join(' | ');
  }
  if (!registrationText) {
    const regMatches = plainText.match(/(?:参加登録|事前参加登録|Registration Period|Early bird)[^\n]{0,250}/gi);
    if (regMatches) registrationText = regMatches.slice(0, 3).join(' | ');
  }
  if (!nextMeetingNotice) {
    const nextMatches = plainText.match(/(?:次回開催|次期開催|次回学術集会|Next Annual Meeting)[^\n]{0,300}/gi);
    if (nextMatches) nextMeetingNotice = nextMatches.slice(0, 2).join(' | ');
  }

  // 5. Detect years and editions
  const detectedYears = [...new Set([...plainText.matchAll(/\b(202[0-9])年?\b/g)].map(m => Number(m[1])))].sort();
  const detectedEditions = [...new Set([...plainText.matchAll(/第\s*(\d+)\s*(?:回|(?=日本))|(\d+)(?:st|nd|rd|th)\b/gi)].map(m => Number(m[1] || m[2])))].sort((a,b)=>a-b);

  // 6. Build compact representation for prompt
  const lines = [];
  if (pageTitle) lines.push(`[Page Title]: ${pageTitle}`);
  if (headings.length) lines.push(`[Key Headings]: ${headings.join(' / ')}`);
  if (overviewPairs.length) {
    lines.push('[Overview Details]:');
    for (const p of overviewPairs.slice(0, 10)) {
      lines.push(`  - ${p.label}: ${p.value}`);
    }
  }
  if (datesText) lines.push(`[Dates Mentioned]: ${datesText.trim()}`);
  if (venueText) lines.push(`[Venue Mentioned]: ${venueText.trim()}`);
  if (abstractText) lines.push(`[Abstract Submission]: ${abstractText.trim()}`);
  if (registrationText) lines.push(`[Registration]: ${registrationText.trim()}`);
  if (nextMeetingNotice) lines.push(`[Next Meeting Notice]: ${nextMeetingNotice.trim()}`);
  if (detectedYears.length) lines.push(`[Auxiliary Years in Body (not conference-year evidence)]: ${detectedYears.join(', ')}`);
  if (detectedEditions.length) lines.push(`[Auxiliary Editions in Body]: ${detectedEditions.join(', ')}`);

  return {
    pageTitle,
    headings,
    overviewPairs,
    datesText: datesText.trim(),
    venueText: venueText.trim(),
    multipleVenueCandidates,
    venueCountUnconfirmed,
    abstractText: abstractText.trim(),
    registrationText: registrationText.trim(),
    nextMeetingNotice: nextMeetingNotice.trim(),
    detectedYears,
    detectedEditions,
    summaryPromptText: lines.join('\n')
  };
}

// Only facts tied to the target conference can establish its identity.
function getConferenceIdentityEvidence(currentEvent, sourceUrl, context) {
  const years = value => [...new Set([...String(value || '').normalize('NFKC').matchAll(/(?:^|[^0-9])(20\d{2})(?!\d)/g)].map(m => Number(m[1])))];
  const editions = value => [...new Set([...String(value || '').normalize('NFKC').matchAll(/第\s*(\d+)\s*回|(\d+)(?:st|nd|rd|th)\b/gi)].map(m => Number(m[1] || m[2])))];
  const title = String(currentEvent.title || '');
  const name = title.replace(/第\s*\d+\s*回|\b20\d{2}\b|\([^)]*\)|（[^）]*）/g, '').replace(/\s+/g, '');
  const tiedToEvent = value => name && String(value || '').replace(/\s+/g, '').includes(name);
  const namedPairs = (context.overviewPairs || []).filter(p => /^(学会名|大会名|会議名|名称|会名|Title|Meeting)$/i.test(p.label)).map(p => p.value);
  const identityTexts = [context.pageTitle, ...(context.headings || []), ...namedPairs].filter(tiedToEvent);
  // Generic calendars may contain dates for many conferences. Require the target
  // identity on the page before treating overview schedule fields as evidence.
  const isGenericListing = /一覧|カレンダー|学会情報|calendar|listing/i.test(context.pageTitle || '');
  const dedicatedIdentity = (tiedToEvent(context.pageTitle) || (!isGenericListing && (context.headings || []).some(tiedToEvent))) && namedPairs.every(tiedToEvent);
  const scheduleText = dedicatedIdentity ? context.datesText || '' : '';
  let pathname = '';
  try { pathname = new URL(sourceUrl).pathname; } catch {}
  const scheduleYears = years([...scheduleText.normalize('NFKC').matchAll(/20\d{2}\s*[-/年]\s*\d{1,2}\s*[-/月]\s*\d{1,2}/g)].map(m => m[0]).join('\n'));
  return {
    scheduleText,
    scheduleYears,
    identityYears: years(identityTexts.join('\n')),
    identityEditions: editions(identityTexts.join('\n')),
    urlYears: years(pathname),
    hasScheduleYearConflict: scheduleYears.some(year => year !== Number(currentEvent.date?.slice(0, 4)))
  };
}

module.exports = {
  buildMonitoringContext,
  datedExcerpt,
  extractMonitoringContext,
  getConferenceIdentityEvidence
};
