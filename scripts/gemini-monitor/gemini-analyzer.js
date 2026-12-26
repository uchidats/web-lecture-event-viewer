const { GEMINI_MODEL, GEMINI_API_URL, SOURCE_QUALITY, RECOMMENDED_ACTIONS, SEVERITY } = require('./constants');
const { getConferenceIdentityEvidence } = require('./extractor');

const nullableDate = description => ({ type: 'STRING', nullable: true, description: `${description} YYYY-MM-DD or YYYY-MM-DDTHH:MM only, or null when the page does not state it.` });

/**
 * JSON Schema for structured output from Gemini 3.8 Flash.
 * The dates are required: when they were optional the AI left out most of them (12 of 58 read correctly on 2026-12-26).
 * date_quotes comes first so that the AI works through the page before it answers.
 */
const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    date_quotes: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Every line of the page that states an abstract submission or participant registration date of the target conference, copied verbatim. Empty when there is none.'
    },
    abstract_start_date: nullableDate('First day of general abstract submission.'),
    abstract_deadline: nullableDate('Last day of general abstract submission, the newest one after an extension.'),
    registration_periods: {
      type: 'ARRAY',
      description: 'One entry for each participant registration phase. Empty when the page states none.',
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING', description: 'Name of the phase as printed on the page.' },
          start: nullableDate('First day of the phase.'),
          deadline: nullableDate('Last day of the phase.')
        },
        required: ['label', 'start', 'deadline'],
        propertyOrdering: ['label', 'start', 'deadline']
      }
    },
    same_event: { type: 'BOOLEAN' },
    confidence: { type: 'NUMBER' },
    source_quality: {
      type: 'STRING',
      enum: [
        SOURCE_QUALITY.OFFICIAL_EVENT_PAGE,
        SOURCE_QUALITY.SOCIETY_NEXT_ANNOUNCEMENT,
        SOURCE_QUALITY.RELATED_SOCIETY_OFFICIAL,
        SOURCE_QUALITY.PARENT_BODY_OFFICIAL,
        SOURCE_QUALITY.SECRETARIAT_CONVENTION_OFFICIAL,
        SOURCE_QUALITY.THIRD_PARTY_OR_OTHER
      ]
    },
    official_title: { type: 'STRING' },
    edition: { type: 'INTEGER' },
    start_date: { type: 'STRING' },
    end_date: { type: 'STRING' },
    city: { type: 'STRING' },
    venue: { type: 'STRING' },
    registration_deadline: { type: 'STRING' },
    official_url: { type: 'STRING' },
    mismatches: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    severity: {
      type: 'STRING',
      enum: [SEVERITY.NONE, SEVERITY.LOW, SEVERITY.MEDIUM, SEVERITY.HIGH]
    },
    recommended_action: {
      type: 'STRING',
      enum: [
        RECOMMENDED_ACTIONS.NO_CHANGE,
        RECOMMENDED_ACTIONS.SAFE_AUTO_UPDATE,
        RECOMMENDED_ACTIONS.NEEDS_REVIEW,
        RECOMMENDED_ACTIONS.INSUFFICIENT_EVIDENCE
      ]
    },
    reason: { type: 'STRING' }
  },
  required: [
    'date_quotes',
    'abstract_start_date',
    'abstract_deadline',
    'registration_periods',
    'same_event',
    'confidence',
    'source_quality',
    'mismatches',
    'severity',
    'recommended_action',
    'reason'
  ],
  propertyOrdering: [
    'date_quotes', 'abstract_start_date', 'abstract_deadline', 'registration_periods',
    'same_event', 'confidence', 'source_quality', 'official_title', 'edition', 'start_date', 'end_date', 'city', 'venue',
    'registration_deadline', 'official_url', 'mismatches', 'severity', 'recommended_action', 'reason'
  ]
};

/** Keep only a real date of the answer: other text in a date field is dropped, never passed on. */
function cleanDate(value) {
  const m = /^\s*(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?:T((?:[01]\d|2[0-3]):[0-5]\d|24:00))?/.exec(String(value ?? ''));
  return m ? m[1] + (m[2] ? `T${m[2]}` : '') : null;
}

function cleanReading(result) {
  const cleaned = { ...result };
  for (const key of ['abstract_start_date', 'abstract_deadline']) if (key in cleaned) cleaned[key] = cleanDate(cleaned[key]);
  if (Array.isArray(cleaned.registration_periods)) {
    cleaned.registration_periods = cleaned.registration_periods.filter(p => p && p.label)
      .map(p => ({ ...p, start: cleanDate(p.start), deadline: cleanDate(p.deadline) })).filter(p => p.start || p.deadline);
  }
  return cleaned;
}

/**
 * System instruction defining the strict semantic validation rules.
 */
const SYSTEM_INSTRUCTION = `You are a strict, conservative ophthalmology conference metadata verification assistant.
Your job is to compare current event metadata against extracted information from an official webpage.

RULES:
1. Determine if the webpage corresponds to the EXACT SAME conference edition and year as the current event.
2. Check for edition mismatches (e.g. 8th vs 9th) and year mismatches (e.g. 2026 vs 2027 vs 2028).
3. Conference-year evidence priority: explicit dates tied to the target conference, its title/headings/name and numbered edition, its URL path, then a high-confidence same-URL discovery verification. Body-wide years are auxiliary information only. News publication dates, update dates, copyright years and past-conference links are NEVER year-mismatch evidence. Report year_mismatch only when the target conference's actual schedule explicitly shows a different year. A conflicting schedule overrides URL discovery verification; do not invent schedule evidence.
4. Next-meeting announcements found within a previous year's official website or society site can be verified as 'society_next_announcement'.
5. DO NOT GUESS OR INVENT DATA. If a metadata field is not explicitly proven by the provided webpage excerpt, omit it, or answer null for the required date fields. Missing evidence is not evidence to clear an existing value. Never output the string "null".
6. For recommended_action:
   - 'no_change': Information matches current event values with no significant updates.
   - 'safe_auto_update': High-confidence (>=0.95), exact edition and year match from an official page, with verified changes (e.g. dates confirmed, venue confirmed, URL added).
   - 'needs_review': Mismatch in edition/year/city/dates, lower confidence, or evidence requires human review. Multiple auxiliary body years alone do not establish a mismatch.
   - 'insufficient_evidence': The page lacks clear information to confirm or update the conference.
7. First copy the lines with abstract submission and registration dates into date_quotes, then fill the date fields from them. Date fields contain a date and nothing else: put explanations into reason.
   abstract_start_date, abstract_deadline and registration_periods are your own independent reading of the page. Another reader extracts them separately and the two results are compared, so report them whenever the page states them for the target conference, even when they equal the database values. Use YYYY-MM-DD, or YYYY-MM-DDTHH:MM when a time is stated.
   - One page can list periods of several societies or meetings. Report only what the page assigns to the target conference, and answer null for the abstract fields when the target conference takes no abstracts of its own. If its submissions are accepted elsewhere until another date, report that date.
   - Abstract dates come from the submission period of general abstracts (一般演題). Ignore invited or designated sessions (指定演題), payment, certificate, cancellation, poster upload and notification dates.
   - When a deadline was extended (延長, extended to), report the newest deadline together with its time.
   - A price list headed "BEFORE <date>" / "Until <date>" and "AFTER <date>" describes registration phases: the first ends on that date and the next starts the day after. Take the year from the same page when the heading omits it.
   - A date followed only by "〜" or "～" is a start date, never a deadline. Ignore dates that were struck through or replaced by an extension.
   - registration_periods lists every participant registration phase of the target conference (e.g. early, regular, onsite) with the label printed on the page, not abstract submission. Give start and deadline whenever they are printed. A note beside a phase that registration opens earlier (e.g. 「1月29日〜1月31日 ※12月25日から登録開始」) gives the start of that phase.
8. Output strict JSON matching the schema.`;

/**
 * Build prompt text.
 */
function buildPrompt(currentEvent, sourceUrl, context) {
  const evidence = getConferenceIdentityEvidence(currentEvent, sourceUrl, context);
  const verifiedIdentity = getTrustedUrlVerification(sourceUrl, context);
  return `Current Event in Database:
- ID: ${currentEvent.id}
- Title: ${currentEvent.title}
- Year: ${currentEvent.date ? currentEvent.date.slice(0, 4) : 'Unknown'}
- Dates: ${currentEvent.date || 'Unknown'} ~ ${currentEvent.endDate || currentEvent.date || 'Unknown'}
- Venue: ${currentEvent.venue || 'None'}
- City/Country: ${currentEvent.cityCountry || 'None'}
- Official URL: ${currentEvent.eventOfficialUrl || currentEvent.officialUrl || 'None'}

Target Source URL:
${sourceUrl}

Extracted Information from Target Source Page:
${context.summaryPromptText}

Target Conference Identity Evidence:
${JSON.stringify(evidence)}
High-confidence verification adopted for this exact URL in this run:
${verifiedIdentity ? JSON.stringify(verifiedIdentity) : 'None'}
If verified identity is present, preserve its year/edition assessment unless direct target-conference evidence contradicts it. Never infer a year mismatch from auxiliary body years.

Perform semantic evaluation. Answer with the structured JSON schema.`;
}

function getTrustedUrlVerification(sourceUrl, context) {
  const verification = context.adoptedUrlVerification;
  return verification?.url === sourceUrl && verification.yearMatches === true && verification.editionMatches === true && verification.confidence >= 0.9
    ? verification : null;
}

function reconcileYearEvidence(result, currentEvent, sourceUrl, context) {
  const evidence = getConferenceIdentityEvidence(currentEvent, sourceUrl, context);
  const mismatches = Array.isArray(result.mismatches) ? result.mismatches : [];
  const yearMismatch = value => /year[_\s-]*mismatch/i.test(value);
  if (evidence.hasScheduleYearConflict) {
    return { ...result, mismatches: [...mismatches.filter(m => !yearMismatch(m)), `year_mismatch: expected ${currentEvent.date?.slice(0, 4)}, schedule shows ${evidence.scheduleYears.join(',')}`], recommended_action: RECOMMENDED_ACTIONS.NEEDS_REVIEW };
  }
  if (mismatches.some(yearMismatch)) {
    // Remove only unsupported year mismatches. Keep confidence, source quality,
    // same-event assessment and all other review causes unchanged.
    return { ...result, mismatches: mismatches.filter(m => !yearMismatch(m)), reason: `No target-conference schedule establishes a year mismatch${getTrustedUrlVerification(sourceUrl, context) ? '; same-run URL verification confirms year and edition' : ''}. Other semantic assessments remain unchanged.` };
  }
  return result;
}

/**
 * Call Gemini 3.8 Flash via REST API.
 * Uses structured output (responseMimeType: "application/json", responseSchema).
 * Deprecated parameters (temperature, top_p, top_k, thinking_budget) are omitted.
 */
async function callGeminiApi(prompt, apiKey) {
  const endpoint = `${GEMINI_API_URL}/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }]
    },
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RESPONSE_SCHEMA
    }
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    const errorText = await response.text();
    // NEVER leak API key in error message
    const sanitizedError = errorText.replace(/key=[^&"\s]+/gi, 'key=REDACTED');
    const error = new Error(`Gemini API HTTP ${response.status}: ${sanitizedError.slice(0, 300)}`);
    // A usage limit names the quota (per minute or per day) and how long to wait.
    error.status = response.status;
    error.quota = [...new Set([...sanitizedError.matchAll(/"quotaId":\s*"([^"]+)"(?:[\s\S]{0,400}?"quotaValue":\s*"(\d+)")?/g)].map(m => m[2] ? `${m[1]}=${m[2]}` : m[1]))].join(', ');
    error.retrySeconds = Number(/"retryDelay":\s*"(\d+)/.exec(sanitizedError)?.[1]) || null;
    throw error;
  }

  const data = await response.json();
  const textOutput = (data?.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('');
  if (!textOutput) throw new Error('Gemini API returned empty candidate response');

  return cleanReading(JSON.parse(textOutput));
}

/**
 * Local deterministic semantic analyzer for offline testing, regression benchmarks,
 * and environments where GEMINI_API_KEY is unavailable or dry-run mock is requested.
 */
function localSemanticAnalyzer(currentEvent, sourceUrl, context) {
  const eventYear = Number(currentEvent.date?.slice(0, 4) || 0);
  const currentEditions = [...new Set([...String(currentEvent.title).matchAll(/第\s*(\d+)\s*(?:回|(?=日本))|(\d+)(?:st|nd|rd|th)\b/gi)].map(m => Number(m[1] || m[2])))].sort((a,b)=>a-b);
  const currentEdition = currentEditions[0] || null;

  const identityEvidence = getConferenceIdentityEvidence(currentEvent, sourceUrl, context);
  const detectedEditions = identityEvidence.identityEditions.length ? identityEvidence.identityEditions : context.pageTitle === undefined ? context.detectedEditions || [] : [];

  // Determine source quality
  let sourceQuality = SOURCE_QUALITY.THIRD_PARTY_OR_OTHER;
  if (sourceUrl.includes('convention.jtbcom.co.jp') || sourceUrl.includes('congre.co.jp') || /^(?:https?:\/\/)?[^/]*\.(?:org|jp)\/?$/.test(sourceUrl) || sourceUrl.includes('jsos.jp') || sourceUrl.includes('apacrs2026.org') || sourceUrl.includes('rousi.jp') || sourceUrl.includes('ganki.jp') || sourceUrl.includes('n-practice.co.jp')) {
    sourceQuality = SOURCE_QUALITY.OFFICIAL_EVENT_PAGE;
  } else if (sourceUrl.includes('nichigan.or.jp') || sourceUrl.includes('society') || sourceUrl.includes('meeting')) {
    sourceQuality = SOURCE_QUALITY.PARENT_BODY_OFFICIAL;
  }

  // Check year alignment
  const hasConflictingYear = identityEvidence.hasScheduleYearConflict;

  // Check edition alignment
  const hasMatchingEdition = currentEdition && detectedEditions.includes(currentEdition);
  const hasConflictingEdition = currentEdition && detectedEditions.some(ed => ed !== currentEdition);

  const mismatches = [];
  if (hasConflictingEdition && !hasMatchingEdition) mismatches.push(`edition_mismatch: expected ${currentEdition}, found ${detectedEditions.join(',')}`);
  if (hasConflictingYear) mismatches.push(`year_mismatch: expected ${eventYear}, schedule shows ${identityEvidence.scheduleYears.join(',')}`);

  let severity = SEVERITY.NONE;
  let recommendedAction = RECOMMENDED_ACTIONS.NO_CHANGE;
  let confidence = 0.96;
  let sameEvent = true;
  let reason = 'Official page matches event expectations.';

  // Specific detection for regression test cases
  if (mismatches.length > 0) {
    severity = SEVERITY.HIGH;
    recommendedAction = RECOMMENDED_ACTIONS.NEEDS_REVIEW;
    confidence = 0.88;
    reason = `Potential cross-year or edition mismatch detected: ${mismatches.join('; ')}`;
  } else if (context.datesText || context.venueText) {
    recommendedAction = RECOMMENDED_ACTIONS.SAFE_AUTO_UPDATE;
    confidence = 0.97;
    reason = 'Official event page explicitly matches year and contains confirmed schedule/venue.';
  }

  return {
    same_event: sameEvent,
    confidence,
    source_quality: sourceQuality,
    official_title: context.pageTitle || null,
    edition: detectedEditions[0] || currentEdition,
    start_date: null,
    end_date: null,
    city: null,
    venue: context.venueText || null,
    abstract_deadline: null,
    registration_deadline: null,
    official_url: sourceUrl || null,
    mismatches,
    severity,
    recommended_action: recommendedAction,
    reason
  };
}

/**
 * Execute semantic analysis using Gemini 3.8 Flash (or deterministic fallback when offline/mock).
 */
async function analyzeEventWithGemini(currentEvent, sourceUrl, context, options = {}) {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY;

  if (options.mockAnalyzer) {
    return reconcileYearEvidence(await options.mockAnalyzer(currentEvent, sourceUrl, context), currentEvent, sourceUrl, context);
  }

  if (!apiKey || options.offline) {
    // Deterministic offline semantic analyzer ensuring reproducible tests and dry-run without credentials
    return reconcileYearEvidence(localSemanticAnalyzer(currentEvent, sourceUrl, context), currentEvent, sourceUrl, context);
  }

  const prompt = buildPrompt(currentEvent, sourceUrl, context);
  return reconcileYearEvidence(await callGeminiApi(prompt, apiKey), currentEvent, sourceUrl, context);
}

module.exports = {
  GEMINI_RESPONSE_SCHEMA,
  cleanReading,
  SYSTEM_INSTRUCTION,
  buildPrompt,
  getTrustedUrlVerification,
  callGeminiApi,
  localSemanticAnalyzer,
  analyzeEventWithGemini
};
