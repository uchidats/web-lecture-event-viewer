const path = require('node:path');
const { normalizeConferenceTitle, isFormatOnlyTitleChange } = require('../auto-updater/titles');
const { loadEvents, atomicWrite, validateEvents } = require('../auto-updater/storage');
const {checkRegistrationChange}=require('./registration-changes');
const { THRESHOLDS } = require('./constants');
const {validVenues}=require('../auto-updater/venues');

/**
 * Apply field changes to a single event object.
 */
function applyFieldChangesToEvent(event, fieldChanges, rejectedChanges = []) {
  const appliedFields = [];
  const projectedAbstract={...event.abstractSubmission};
  for(const c of fieldChanges)if(c.field.startsWith('abstractSubmission.'))projectedAbstract[c.field.split('.')[1]]=c.after;
  const abstractValid=!fieldChanges.some(c=>c.field.startsWith('abstractSubmission.'))||require('../auto-updater/deadline-evidence').validAbstract(projectedAbstract,event);

  for (const change of fieldChanges) {
    const { field } = change;
    if(field.startsWith('abstractSubmission.')&&!abstractValid){rejectedChanges.push({...change,validationReason:'Invalid abstract evidence at save boundary'});continue;}
    const after = field === 'title' ? normalizeConferenceTitle(change.after) : field.startsWith('abstractSubmission.') ? require('../auto-updater/deadline-evidence').preserveDatePrecision(event.abstractSubmission?.[field.split('.')[1]],change.after) : change.after;
    if(field.startsWith('abstractSubmission.')&&after==null&&event.abstractSubmission?.[field.split('.')[1]]!=null){rejectedChanges.push({...change,validationReason:'Missing evidence must not erase an accepted abstract value'});continue;}
    const registration=checkRegistrationChange(event,change);
    if (registration?.reason) { rejectedChanges.push({...change,validationReason:registration.reason});continue; }
    if (registration) { event.registration=registration.value;appliedFields.push(field);continue; }
    // Missing evidence is a review marker, never an instruction to erase the stored abstract.
    if(field==='abstractSubmission'&&(!after||typeof after!=='object')) {
      rejectedChanges.push({...change,validationReason:'Unconfirmed abstract cannot replace stored information'});continue;
    }
    // Also guard cached/previously classified batches at the write boundary.
    if (field === 'title' && isFormatOnlyTitleChange(event.title, after)) continue;
    if(field==='venues'&&!validVenues(after))throw new Error('Invalid venues');
    if(field==='venue'&&(event.venues?.length||fieldChanges.some(c=>c.field==='venues')))continue; // Preserve the legacy value when adding structured venues.
    if (field.includes('.')) {
      const parts = field.split('.');
      let current = event;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!current[parts[i]]) current[parts[i]] = {};
        current = current[parts[i]];
      }
      current[parts[parts.length - 1]] = after;
      appliedFields.push(field);
    } else {
      event[field] = after;
      appliedFields.push(field);
    }
  }

  return appliedFields;
}

/**
 * Verify dataset integrity after update:
 * - Event count unchanged
 * - Event IDs and order unchanged
 * - Only specified event IDs were touched
 */
function verifyDatasetIntegrity(originalEvents, modifiedEvents, targetEventIds) {
  if (originalEvents.length !== modifiedEvents.length) {
    throw new Error(`Integrity error: event count changed from ${originalEvents.length} to ${modifiedEvents.length}`);
  }

  const targetSet = new Set(targetEventIds);

  for (let i = 0; i < originalEvents.length; i++) {
    const orig = originalEvents[i];
    const mod = modifiedEvents[i];

    if (orig.id !== mod.id) {
      throw new Error(`Integrity error: event order mismatch at index ${i} (${orig.id} vs ${mod.id})`);
    }

    if (!targetSet.has(orig.id)) {
      // Ensure untargeted event was NOT modified
      if (JSON.stringify(orig) !== JSON.stringify(mod)) {
        throw new Error(`Integrity error: untargeted event ${orig.id} was unexpectedly modified`);
      }
    }
  }

  return true;
}

/**
 * Mass change safeguard check (Requirement 19):
 * If more than MAX_AUTO_APPLY_BATCH (5) events are scheduled to update at once,
 * halt automated apply and escalate to needs_review.
 * Batches marked `verified` (blanks that two readers filled alike) do not count.
 */
function checkMassChangeSafeguard(updateBatches, limit = THRESHOLDS.MAX_AUTO_APPLY_BATCH) {
  const count = updateBatches.filter(batch => !batch.verified).length;
  if (count > limit) {
    return {
      allowed: false,
      reason: `Batch contains ${count} events, which exceeds safe limit of ${limit}`,
      count,
      limit
    };
  }
  return { allowed: true, count, limit };
}

/**
 * Execute automated update batch against events.js.
 * Supports simulation/dry-run mode (Requirement 25) and real apply mode.
 *
 * @param {string} root - Repository root path
 * @param {Array} updateBatches - [{ eventId, fieldChanges, reason, source }]
 * @param {Object} options - { dryRun, massChangeLimit }
 */
function applyBatchUpdates(root, updateBatches = [], options = {}) {
  if (updateBatches.length === 0) {
    return {
      success: true,
      appliedCount: 0,
      appliedEvents: [],
      mode: options.dryRun !== false ? 'simulation' : 'production'
    };
  }

  // 1. Mass change safeguard
  const limit = options.massChangeLimit || THRESHOLDS.MAX_AUTO_APPLY_BATCH;
  const safeguard = checkMassChangeSafeguard(updateBatches, limit);
  if (!safeguard.allowed) {
    return {
      success: false,
      haltedBySafeguard: true,
      reason: safeguard.reason,
      appliedCount: 0,
      appliedEvents: [],
      mode: options.dryRun !== false ? 'simulation' : 'production'
    };
  }

  // 2. Load dataset
  const dataset = loadEvents(root);
  const originalEventsClone = structuredClone(dataset.events);
  const targetIds = updateBatches.map(b => b.eventId);

  const appliedSummary = [];
  const reviewItems = [];

  for (const batch of updateBatches) {
    const event = dataset.events.find(e => e.id === batch.eventId);
    if (!event) {
      throw new Error(`Target event ID not found in dataset: ${batch.eventId}`);
    }

    const rejectedChanges=[];
    const appliedFields = applyFieldChangesToEvent(event, batch.fieldChanges, rejectedChanges);
    if (rejectedChanges.length) reviewItems.push({eventId:event.id,eventName:event.title,fieldChanges:rejectedChanges,source:batch.source,
      sourceUrl:batch.sourceUrl||event.eventOfficialUrl,action:'needs_review',severity:'medium',priorityScore:300,
      structuredReason:{code:'invalid_registration_change',detail:rejectedChanges.map(c=>c.validationReason).join('; ')},
      reason:rejectedChanges.map(c=>c.validationReason).join('; ')});
    if (!appliedFields.length) continue;
    appliedSummary.push({
      eventId: batch.eventId,
      eventName: event.title,
      appliedFields,
      fieldChanges: batch.fieldChanges.filter(change=>appliedFields.includes(change.field)),
      source: batch.source || 'auto_update'
    });
  }

  // 3. Verify integrity
  verifyDatasetIntegrity(originalEventsClone, dataset.events, targetIds);
  validateEvents(dataset.events, originalEventsClone);

  const isDryRun = options.dryRun !== false;

  // 4. Atomic write if real apply mode
  if (!isDryRun && appliedSummary.length) {
    const serialized = dataset.serialize(dataset.events);
    atomicWrite(dataset.file, serialized);
  }

  return {
    success: true,
    appliedCount: appliedSummary.length,
    appliedEvents: appliedSummary,
    reviewItems,
    mode: isDryRun ? 'simulation' : 'production'
  };
}

module.exports = {
  applyFieldChangesToEvent,
  verifyDatasetIntegrity,
  checkMassChangeSafeguard,
  applyBatchUpdates
};
