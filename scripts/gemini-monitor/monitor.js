const fs = require('node:fs');
const path = require('node:path');
const { loadEvents, readJson, writeJson } = require('../auto-updater/storage');
const { selectEventsForToday, calculateNextCheckDate, getEventMonitoringTier } = require('./scheduler');
const { fetchAndCheckHash } = require('./fetcher');
const { buildMonitoringContext } = require('./extractor');
const { analyzeEventWithGemini } = require('./gemini-analyzer');
const { classifyDecision, prioritizeAdminReviewItems } = require('./classifier');
const { loadRollbackHistory, saveRollbackHistory, recordSnapshot, executeRollback } = require('./rollback-manager');
const { sendDailyMonitorNotification } = require('./notifier');
const { getPendingActionsFromFirestore, saveRemoteState } = require('./firestore-client');
const { applyBatchUpdates, checkMassChangeSafeguard } = require('./applier');
const { isolateFailingUpdates } = require('./safety-gate');
const { splitUnresolved } = require('./change-filter');
const { planRechecks, mergeRechecks, isRecheckDue, settleRechecks } = require('./recheck');
const { RECOMMENDED_ACTIONS, THRESHOLDS, IDEMPOTENCY_STATUS, SEVERITY, SOURCE_QUALITY } = require('./constants');
const { discoverOfficialUrlWithGoogle, getDiscoveryWindowStatus } = require('./google-url-discoverer');

/**
 * Main Gemini Monitor execution pipeline.
 * By default runs in Staged / Simulation Mode (never modifies events.js unless apply=true is explicitly requested).
 *
 * @param {Object} options
 * @param {string} [options.root] - Repository root directory
 * @param {string} [options.today] - Override execution date YYYY-MM-DD
 * @param {boolean} [options.apply=false] - If true, applies high-confidence changes and acknowledged items to events.js
 * @param {boolean} [options.notify=false] - Only explicit true permits notification, independently of offline/apply
 * @param {boolean} [options.dryRun=true] - Defaults to true for staged simulation
 * @param {Function} [options.getPage] - Custom HTTP fetcher (for testing)
 * @param {Function} [options.mockAnalyzer] - Custom mock semantic analyzer (for testing)
 * @param {boolean} [options.forceAll=false] - Force check all events ignoring schedule
 * @param {string} [options.singleEventId] - Filter check to single event
 * @param {boolean|Function} [options.verifyUpdates=false] - In apply mode, run the regression suite on the result and
 *   restore only the events that break it. A function replaces the suite (for testing).
 */
async function runGeminiMonitor(options = {}) {
  const root = options.root || path.resolve(__dirname, '../..');
  const now = new Date();
  const todayStr = options.today || new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);

  const isApplyMode = Boolean(options.apply || process.env.ENABLE_AUTO_APPLY === 'true');
  const executionMode = isApplyMode ? 'production_apply' : 'shadow_simulation';

  const reportsDir = path.join(root, 'reports');
  const monitorDir = path.join(reportsDir, 'gemini-monitor');
  fs.mkdirSync(monitorDir, { recursive: true });

  const stateFile = path.join(reportsDir, 'gemini-monitor-state.json');
  const state = readJson(stateFile, { version: 1, lastRun: null, sources: {} });

  const rollbackHistory = loadRollbackHistory(root);
  const dataset = loadEvents(root);
  const allEvents = dataset.events;

  // 1. Synchronize with Firestore (Requirements 11, 12, 13, 16)
  const firestoreSync = await getPendingActionsFromFirestore({ ...options, applyMode: isApplyMode });
  let processedRollbacksCount = 0;
  const acknowledgedToApply = firestoreSync.acknowledgedToApply || [];

  // Process any pending rollback requests from Firestore
  if (firestoreSync.rollbackRequests.length > 0) {
    for (const req of firestoreSync.rollbackRequests) {
      const rbResult = executeRollback(root, req.snapshotId || req.eventId, req.reason || 'Admin rollback request', {
        shadowMode: !isApplyMode,
        ...req.meta
      });
      if (rbResult.success) {
        processedRollbacksCount++;
        if (firestoreSync.remoteState?.items?.[req.key]) {
          firestoreSync.remoteState.items[req.key].status = IDEMPOTENCY_STATUS.ROLLED_BACK;
          firestoreSync.remoteState.items[req.key].rolledBackAt = now.toISOString();
        }
      }
    }
    if (firestoreSync.token && firestoreSync.remoteState) {
      await saveRemoteState(firestoreSync.token, firestoreSync.remoteState);
    }
  }

  // 2. Select today's due events (strictly ignoring ended events - Requirement 5 & 6)
  const { selected, skipped } = selectEventsForToday(allEvents, todayStr, state, {
    forceAll: options.forceAll,
    singleEventId: options.singleEventId
  });

  // Track metrics
  const metrics = {
    totalEvents: allEvents.length,
    monitoredToday: selected.length,
    skippedNotDue: skipped.filter(s => s.reason === 'not-due-yet').length,
    skippedEnded: skipped.filter(s => s.isEnded).length,
    urlDiscoveryChecks: 0,
    urlDiscovered: 0,
    httpFetched: 0,
    hashUnchangedSkipped: 0,
    geminiCalls: 0,
    noChange: 0,
    wouldAutoUpdate: 0,
    autoAppliedCount: 0,
    adminAppliedCount: 0,
    rollbackCount: processedRollbacksCount,
    needsReview: 0,
    insufficientEvidence: 0,
    adminVisibleCount: 0,
    massChangeSafeguardTriggered: false
  };

  const reviewPool = [];
  const autoApplyPool = [];
  const runSnapshots = [];
  const recheckItems = [];
  const aiReadings = [];

  // 3. Process each selected event
  for (const item of selected) {
    const event = item.event;
    let adoptedUrlVerification = null;
    const tier = getEventMonitoringTier(event, todayStr);
    const nextCheck = calculateNextCheckDate(tier, todayStr);

    // 3a. If eventOfficialUrl is not registered, execute Google discovery if within mandatory window
    if (!event.eventOfficialUrl) {
      const windowStatus = getDiscoveryWindowStatus(event, todayStr);
      const isTargeted = Boolean(options.singleEventId && event.id === options.singleEventId);
      if (windowStatus.inMandatoryWindow || isTargeted) {
        metrics.urlDiscoveryChecks = (metrics.urlDiscoveryChecks || 0) + 1;
        const discoveryResult = await discoverOfficialUrlWithGoogle(event, {
          apiKey: options.apiKey,
          googleApiKey: options.googleApiKey,
          googleCx: options.googleCx,
          getPage: options.getPage,
          offline: options.offline,
          searchProvider: options.searchProvider,
          now: todayStr,
          forceSearch: isTargeted,
          singleEventId: options.singleEventId,
          onRequest: entry => console.log(`[Google URL Discovery:${event.id}] ${JSON.stringify(entry)}`)
        });
        state.sources[event.id] = {
          ...state.sources[event.id],
          lastUrlDiscoveryDiagnostics: discoveryResult.searchDiagnostics || []
        };

        if (discoveryResult.status === 'adopted') {
          metrics.urlDiscovered = (metrics.urlDiscovered || 0) + 1;
          metrics.wouldAutoUpdate++;
          const adoptedItem = {
            // Discovery already combines the AI verdict with the page checks for name, year, edition and domain.
            verified: discoveryResult.confidence >= THRESHOLDS.MIN_CONFIDENCE_AUTO_UPDATE,
            eventId: event.id,
            eventName: event.title,
            action: RECOMMENDED_ACTIONS.SAFE_AUTO_UPDATE,
            severity: SEVERITY.LOW,
            confidence: discoveryResult.confidence,
            sourceQuality: SOURCE_QUALITY.OFFICIAL_EVENT_PAGE,
            sourceUrl: discoveryResult.adoptedUrl,
            reason: discoveryResult.reason,
            structuredReason: {
              type: 'official_url_discovery',
              rank: discoveryResult.rank,
              isBotProtected: discoveryResult.isBotProtected
            },
            fieldChanges: [{ field: 'eventOfficialUrl', before: '', after: discoveryResult.adoptedUrl }],
            priorityScore: 75,
            daysUntil: windowStatus.diffDays,
            timestamp: now.toISOString()
          };
          autoApplyPool.push(adoptedItem);

          runSnapshots.push(recordSnapshot(rollbackHistory, {
            eventId: event.id,
            eventName: event.title,
            beforeValues: { eventOfficialUrl: '' },
            afterValues: { eventOfficialUrl: discoveryResult.adoptedUrl },
            fieldChanges: adoptedItem.fieldChanges,
            evidence: {
              url: discoveryResult.adoptedUrl,
              sourceQuality: SOURCE_QUALITY.OFFICIAL_EVENT_PAGE,
              confidence: discoveryResult.confidence,
              reason: discoveryResult.reason
            },
            isShadow: !isApplyMode,
            status: isApplyMode ? IDEMPOTENCY_STATUS.APPLIED : IDEMPOTENCY_STATUS.DETECTED
          }));

          event.eventOfficialUrl = discoveryResult.adoptedUrl;
          adoptedUrlVerification = { url: discoveryResult.adoptedUrl, ...discoveryResult.verification };
        } else if (discoveryResult.status === 'not-found') {
          state.sources[event.id] = {
            ...state.sources[event.id],
            urlDiscoveryStatus: 'official_url_not_found',
            lastUrlDiscoveryDate: todayStr
          };
          if (windowStatus.isMajor && windowStatus.diffDays <= 180) {
            metrics.needsReview++;
            reviewPool.push({
              eventId: event.id,
              eventName: event.title,
              action: RECOMMENDED_ACTIONS.NEEDS_REVIEW,
              severity: SEVERITY.MEDIUM,
              confidence: 0.5,
              sourceQuality: SOURCE_QUALITY.THIRD_PARTY_OR_OTHER,
              sourceUrl: event.societyUrl || '',
              reason: `【要確認】主要学会（開催まで${windowStatus.diffDays}日）ですがGoogle検索上位3件で公式大会URLが未発見でした。`,
              fieldChanges: [],
              priorityScore: 80,
              daysUntil: windowStatus.diffDays,
              timestamp: now.toISOString()
            });
          }
        }
      }
    }

    const targetUrl = event.eventOfficialUrl || event.officialUrl || event.sourceUrl;

    // Ignore placeholder / dummy URLs
    if (!targetUrl || !targetUrl.startsWith('http') || targetUrl.includes('example.com') || targetUrl.includes('example.org')) {
      state.sources[event.id] = {
        ...state.sources[event.id],
        lastChecked: todayStr,
        nextCheckDate: nextCheck,
        hasOfficialUrl: Boolean(targetUrl && !targetUrl.includes('example.'))
      };
      metrics.insufficientEvidence++;
      continue;
    }

    // 4. Fetch and check normalized content hash (Requirement 9)
    metrics.httpFetched++;
    const fetchResult = await fetchAndCheckHash(targetUrl, item.lastHash, {
      event,
      getPage: options.getPage,
      source: { id: event.id, allowedHosts: [new URL(targetUrl).hostname] }
    });

    if (!fetchResult.success) {
      metrics.fetchErrors = (metrics.fetchErrors || 0) + 1;
      metrics.deadlineStatuses ||= {unavailable:0,unpublished:0,'link-not-found':0,'extraction-failed':0};
      metrics.deadlineStatuses.unavailable++;
      state.sources[event.id] = {
        ...state.sources[event.id],
        lastChecked: todayStr,
        lastHttpStatus: fetchResult.httpStatus,
        lastError: fetchResult.error,
        deadlineObservations:[{category:'unavailable',reason:fetchResult.error,url:targetUrl}],
        nextCheckDate: nextCheck
      };
      continue;
    }

    const registrationFollowup=fetchResult.importantFollowup||fetchResult.registrationFollowup;
    const deadlineObservations=require('../auto-updater/deadline-evidence').partitionIssues([
      ...(registrationFollowup?.registrationIssues||[]).map(i=>({...i,field:'registration'})),
      ...(registrationFollowup?.abstractIssues||[]).map(i=>({...i,field:'abstractSubmission'}))
    ]).observations;
    state.sources[event.id]={...state.sources[event.id],deadlineObservations};
    metrics.deadlineStatuses ||= {unavailable:0,unpublished:0,'link-not-found':0,'extraction-failed':0};
    for(const observation of deadlineObservations)metrics.deadlineStatuses[observation.category]=(metrics.deadlineStatuses[observation.category]||0)+1;

    // 5. Hash unchanged check -> skip Gemini! (Requirement 9)
    // A verified update that never reached events.js (halted batch, failed check) is evaluated again:
    // the unchanged page would otherwise hide it for good. Older state entries have no lastUpdateOutcome.
    const previous = state.sources[event.id];
    const updatePending = isApplyMode && previous.lastGeminiDecision === RECOMMENDED_ACTIONS.SAFE_AUTO_UPDATE &&
      previous.lastUpdateOutcome !== 'applied';
    // Automatically applied values are read again on fixed dates, also when the page did not change.
    const recheckDue = isApplyMode && isRecheckDue(previous.rechecks, todayStr);
    if (fetchResult.unchanged && item.lastHash && !updatePending && !recheckDue) {
      metrics.hashUnchangedSkipped++;
      if (!autoApplyPool.some(a => a.eventId === event.id)) {
        metrics.noChange++;
      }
      state.sources[event.id] = {
        ...state.sources[event.id],
        lastChecked: todayStr,
        normalizedHash: fetchResult.hash,
        nextCheckDate: nextCheck
      };
      continue;
    }

    // 6. Content changed -> extract compact structured facts (Requirement 8)
    const context = buildMonitoringContext(fetchResult.rawHtml, event, registrationFollowup?.pages);
    context.adoptedUrlVerification = adoptedUrlVerification;

    // 7. Call Gemini 3.8 Flash for semantic validation (Requirement 10)
    metrics.geminiCalls++;
    const geminiOutput = await analyzeEventWithGemini(event, targetUrl, context, {
      apiKey: options.apiKey,
      offline: options.offline,
      mockAnalyzer: options.mockAnalyzer
    });

    // Both readings are kept in the report: without them a held item cannot be explained afterwards.
    aiReadings.push({
      eventId: event.id,
      confidence: geminiOutput.confidence ?? null,
      ai: { abstractStart: geminiOutput.abstract_start_date || null, abstractDeadline: geminiOutput.abstract_deadline || null, registrationPeriods: geminiOutput.registration_periods || [] },
      program: { abstractStart: registrationFollowup?.abstractSubmission?.value?.startDate || null, abstractDeadline: registrationFollowup?.abstractSubmission?.value?.deadline || null,
        registrationPeriods: (registrationFollowup?.registration?.value?.periods || []).map(({ label, start, deadline }) => ({ label, start, deadline })) }
    });

    // 8. Classify decision into safe_auto_update vs needs_review (Requirements 1, 2, 3, 17)
    const classification = classifyDecision(event, geminiOutput, {
      suppressions: rollbackHistory.suppressions,
      sourceLearningMeta: rollbackHistory.sourceLearningMeta,
      todayStr,
      sourceUrl: targetUrl,
      recheck: recheckDue,
      officialRegistration:registrationFollowup?.registration?.value,
      registrationIssues:registrationFollowup?.registrationIssues||registrationFollowup?.issues,
      officialAbstract:registrationFollowup?.abstractSubmission?.value,
      abstractIssues:registrationFollowup?.abstractIssues,
      officialVenues: context.multipleVenueCandidates?.length === 1 ? context.multipleVenueCandidates[0] : null,
      venueCountUnconfirmed: context.venueCountUnconfirmed || context.multipleVenueCandidates?.length > 1
    });

    // Update state cache
    state.sources[event.id] = {
      ...state.sources[event.id],
      url: targetUrl,
      lastChecked: todayStr,
      lastHttpStatus: fetchResult.httpStatus,
      normalizedHash: fetchResult.hash,
      lastGeminiDecision: classification.action,
      lastGeminiConfidence: classification.confidence,
      nextCheckDate: nextCheck
    };

    if (recheckDue) {
      const readable = Boolean(geminiOutput.abstract_deadline || geminiOutput.registration_periods?.length ||
        registrationFollowup?.abstractSubmission || registrationFollowup?.registration);
      const different = classification.action !== RECOMMENDED_ACTIONS.NO_CHANGE;
      recheckItems.push({ eventId: event.id, eventName: event.title, result: different ? 'different' : readable ? 'same' : 'unreadable' });
      state.sources[event.id].rechecks = settleRechecks(previous.rechecks, todayStr, readable || different);
    }

    const evaluatedItem = {
      verified: classification.isAutoApplicable,
      eventId: event.id,
      eventName: event.title,
      action: classification.action,
      severity: classification.severity,
      confidence: classification.confidence,
      sourceQuality: classification.sourceQuality,
      sourceUrl: targetUrl,
      reason: classification.reason,
      structuredReason: classification.structuredReason,
      fieldChanges: classification.fieldChanges,
      priorityScore: classification.priorityScore,
      daysUntil: classification.daysUntil,
      timestamp: now.toISOString()
    };

    const supplementalReview=[...(classification.registrationReviewChanges||[]),...(classification.abstractReviewChanges||[]),...(classification.guardedReviewChanges||[])];
    if (supplementalReview.length && !classification.fieldChanges.some(change=>change.validationReason)) {
      metrics.needsReview++;
      reviewPool.push({...evaluatedItem,action:RECOMMENDED_ACTIONS.NEEDS_REVIEW,
        fieldChanges:supplementalReview,
        reason:[...new Set(supplementalReview.map(change=>change.validationReason))].join('; '),
        structuredReason:{code:classification.abstractReviewChanges?.length?'unconfirmed_abstract_change':classification.registrationReviewChanges?.length?'invalid_registration_change':'guarded_change',detail:'Unconfirmed field withheld; other safe fields may continue.'}});
    }

    if (classification.action === RECOMMENDED_ACTIONS.NO_CHANGE) {
      metrics.noChange++;
    } else if (classification.action === RECOMMENDED_ACTIONS.SAFE_AUTO_UPDATE) {
      metrics.wouldAutoUpdate++;
      autoApplyPool.push(evaluatedItem);

      // Record snapshot in history
      runSnapshots.push(recordSnapshot(rollbackHistory, {
        eventId: event.id,
        eventName: event.title,
        beforeValues: classification.fieldChanges.reduce((acc, c) => ({ ...acc, [c.field]: c.before }), {}),
        afterValues: classification.fieldChanges.reduce((acc, c) => ({ ...acc, [c.field]: c.after }), {}),
        fieldChanges: classification.fieldChanges,
        evidence: {
          url: targetUrl,
          sourceQuality: classification.sourceQuality,
          confidence: classification.confidence,
          reason: classification.reason
        },
        isShadow: !isApplyMode,
        status: isApplyMode ? IDEMPOTENCY_STATUS.APPLIED : IDEMPOTENCY_STATUS.DETECTED
      }));
    } else if (classification.action === RECOMMENDED_ACTIONS.NEEDS_REVIEW) {
      metrics.needsReview++;
      reviewPool.push(evaluatedItem);
    } else {
      metrics.insufficientEvidence++;
    }
  }

  // 10. Combine updates for batch application:
  // - High-confidence automated updates
  // - Admin acknowledged updates from Firestore
  const candidateBatchUpdates = [
    ...autoApplyPool.map(item => ({
      eventId: item.eventId,
      fieldChanges: item.fieldChanges,
      reason: item.reason,
      source: 'gemini_high_confidence',
      sourceUrl: item.sourceUrl,
      verified: item.verified
    })),
    ...acknowledgedToApply.map(item => ({
      eventId: item.eventId,
      fieldChanges: Array.isArray(item.fieldChanges) ? item.fieldChanges : [{
        field: item.field,
        before: item.beforeValue,
        after: item.afterValue
      }],
      reason: `Admin acknowledged by ${item.acknowledgedBy || 'uchidats@gmail.com'}`,
      source: 'admin_acknowledged',
      sourceUrl: item.sourceUrl,
      key: item.key
    }))
  ];

  // Mass change safeguard check (Requirement 19)
  const safeguard = checkMassChangeSafeguard(candidateBatchUpdates, THRESHOLDS.MAX_AUTO_APPLY_BATCH);
  // Verified blanks go on; only the updates the limit is meant for are stopped.
  const updatesToApply = safeguard.allowed ? candidateBatchUpdates : candidateBatchUpdates.filter(item => item.verified);
  const stoppedByLimit = safeguard.allowed ? [] : autoApplyPool.filter(item => !item.verified);

  if (!safeguard.allowed) {
    metrics.massChangeSafeguardTriggered = true;
    console.warn(`[MassChangeSafeguard] ${safeguard.reason}. Escalating the counted updates to human review.`);
    for (const item of stoppedByLimit) {
      reviewPool.push({
        ...item,
        reason: `[Mass Change Escalated] ${item.reason}`
      });
    }
  }

  // Execute batch apply (dryRun simulation or production apply - Requirements 14, 18, 25)
  const batchApplyResult = applyBatchUpdates(root, updatesToApply, {
    dryRun: !isApplyMode
  });
  if (!safeguard.allowed) Object.assign(batchApplyResult, { haltedBySafeguard: true, reason: safeguard.reason });

  // Run the regression suite here, before counts, Firestore status and history are derived from the result.
  if (isApplyMode && options.verifyUpdates && batchApplyResult.appliedEvents.length) {
    const { held } = isolateFailingUpdates(root, dataset.original,
      typeof options.verifyUpdates === 'function' ? { check: options.verifyUpdates } : {});
    const failedChecks = new Map(held.map(h => [h.eventId, h.failedCheck]));
    batchApplyResult.heldEvents = batchApplyResult.appliedEvents.filter(item => failedChecks.has(item.eventId))
      .map(item => ({ ...item, failedCheck: failedChecks.get(item.eventId) }));
    batchApplyResult.appliedEvents = batchApplyResult.appliedEvents.filter(item => !failedChecks.has(item.eventId));
    batchApplyResult.appliedCount = batchApplyResult.appliedEvents.length;
    for (const item of batchApplyResult.heldEvents) {
      console.warn(`[SafetyGate] ${item.eventId} was not applied: ${item.failedCheck}`);
      const origin = autoApplyPool.find(a => a.eventId === item.eventId);
      reviewPool.push({ eventId: item.eventId, eventName: origin?.eventName || item.eventName, action: RECOMMENDED_ACTIONS.NEEDS_REVIEW,
        severity: SEVERITY.MEDIUM, confidence: origin?.confidence ?? 1, sourceUrl: origin?.sourceUrl || '', fieldChanges: item.fieldChanges,
        priorityScore: 350, reason: `回帰テストに合格しないため反映を保留しました（${item.failedCheck}）`,
        structuredReason: { code: 'safety_check_failed', detail: item.failedCheck }, timestamp: now.toISOString() });
      metrics.needsReview++;
    }
  }

  for (const item of batchApplyResult.reviewItems || []) { reviewPool.push(item);metrics.needsReview++; }

  if (batchApplyResult.success) {
    if (isApplyMode) {
      metrics.autoAppliedCount = batchApplyResult.appliedEvents.filter(item=>item.source==='gemini_high_confidence').length;
      metrics.adminAppliedCount = batchApplyResult.appliedEvents.filter(item=>item.source==='admin_acknowledged').length;

      // Transition acknowledged items in Firestore to applied
      if (firestoreSync.remoteState && firestoreSync.token) {
        for (const ack of acknowledgedToApply) {
          const fields=ack.fieldChanges || [{field:ack.field,after:ack.afterValue}];
          const applied=batchApplyResult.appliedEvents.find(item=>item.eventId===ack.eventId&&item.source==='admin_acknowledged');
          const fullyApplied=applied&&fields.every(change=>applied.fieldChanges.some(c=>c.field===change.field&&JSON.stringify(c.after)===JSON.stringify(change.after)));
          if (fullyApplied&&firestoreSync.remoteState.items[ack.key]) {
            firestoreSync.remoteState.items[ack.key].status = IDEMPOTENCY_STATUS.APPLIED;
            firestoreSync.remoteState.items[ack.key].appliedAt = now.toISOString();
          }
        }
        await saveRemoteState(firestoreSync.token, firestoreSync.remoteState);
      }
    } else {
      metrics.autoAppliedCount = 0; // Shadow simulation
    }
  }

  // Record what really happened to each verified update, for the next run and for the rollback history.
  if (isApplyMode) {
    const applied = new Set(batchApplyResult.appliedEvents.map(item => item.eventId));
    const stopped = new Set([...(batchApplyResult.heldEvents || []), ...stoppedByLimit].map(item => item.eventId));
    for (const { eventId } of autoApplyPool) if (state.sources[eventId]) state.sources[eventId].lastUpdateOutcome = stopped.has(eventId) ? 'held' : 'applied';
    for (const snapshot of runSnapshots) if (!applied.has(snapshot.eventId)) snapshot.status = IDEMPOTENCY_STATUS.DETECTED;
    for (const item of batchApplyResult.appliedEvents) {
      const source = state.sources[item.eventId];
      if (source && item.source === 'gemini_high_confidence') source.rechecks = mergeRechecks(source.rechecks, planRechecks(item.fieldChanges, todayStr));
    }
  }

  // 11. Format daily report
  // Findings without a proposed value stay in the report but are not presented as a decision to make.
  const { actionable, unresolved: unresolvedItems } = splitUnresolved(reviewPool);
  metrics.unresolvedCount = unresolvedItems.length;
  metrics.recheckedCount = recheckItems.length;
  const {visible:adminVisibleItems,deferred:deferredReviewItems}=prioritizeAdminReviewItems(actionable,THRESHOLDS.MAX_ADMIN_REVIEW_ITEMS);
  metrics.adminVisibleCount=adminVisibleItems.length;
  const dailyReport = {
    date: todayStr,
    generatedAt: now.toISOString(),
    mode: executionMode,
    isApplyMode,
    description: isApplyMode
      ? 'Gemini 3.8 Flash Daily Conference Monitor Report (Production Auto-Apply Enabled)'
      : 'Gemini 3.8 Flash Daily Conference Monitor Report (Shadow / Simulation Mode)',
    metrics,
    adminVisibleItems: adminVisibleItems.map(item => ({
      ...item,
      rollbackKey: `rb-${item.eventId}`
    })),
    deferredReviewCount: deferredReviewItems.length,
    deferredReviewItems,
    unresolvedItems,
    recheckItems,
    aiReadings,
    wouldAutoUpdateCount: autoApplyPool.length,
    wouldAutoUpdateSummary: autoApplyPool.map(item => ({
      eventId: item.eventId,
      eventName: item.eventName,
      changes: item.fieldChanges.map(c => `${c.field}: ${c.before} -> ${c.after}`),
      confidence: item.confidence
    })),
    batchApplyResult
  };

  // 12. Persist report and state files
  const reportFilePath = path.join(monitorDir, `${todayStr}.json`);
  writeJson(reportFilePath, dailyReport);

  state.lastRun = now.toISOString();
  writeJson(stateFile, state);
  saveRollbackHistory(root, rollbackHistory);

  // 13. Send daily morning email notification (Requirement 21)
  let notification = null;
  if (options.notify === true && !options.skipEmail) {
    notification = await sendDailyMonitorNotification(dailyReport, {
      notify: true,
      sendEmail: options.sendEmail,
      smtpUser: options.smtpUser,
      smtpPass: options.smtpPass,
      to: options.notificationEmail
    });
  }

  return {
    reportFilePath,
    report: dailyReport,
    metrics,
    batchApplyResult,
    notification
  };
}

module.exports = {
  runGeminiMonitor
};
