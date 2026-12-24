const fs = require('node:fs');
const { sendDailyMonitorNotification } = require('./gemini-monitor/notifier');
const { planNotification, emptyMemory } = require('./gemini-monitor/notification-policy');

function shouldNotify({ eventName, sendNotification, singleEventId } = {}) {
  if (singleEventId) return false;
  return eventName === 'schedule' ||
    (eventName === 'workflow_dispatch' && (sendNotification === true || sendNotification === 'true'));
}

function readMemory(file) {
  if (!file || !fs.existsSync(file)) return emptyMemory();
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch {
    // Losing the memory only repeats an announcement; it must never silence one.
    console.warn('Notification memory is unreadable; treating every review item as new.');
    return emptyMemory();
  }
}

async function notifyWorkflowRun(options = {}) {
  if (!shouldNotify(options)) return { sent: false, reason: 'notification_disabled' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  // Only read the current run's private snapshot, never a checked-in daily/test report.
  const report = { ...(options.report || (options.reportPath && fs.existsSync(options.reportPath)
    ? JSON.parse(fs.readFileSync(options.reportPath, 'utf8'))
    : { date: today, metrics: {}, adminVisibleItems: [], monitorIncomplete: true })),
    workflowStatus: options.workflowStatus, commitOutcome: options.commitOutcome, runUrl: options.runUrl };
  const delivery = { notify: true, sendEmail: options.sendEmail,
    smtpUser: options.smtpUser, smtpPass: options.smtpPass, to: options.to };
  // A manual run with the checkbox ticked is an explicit request for the full summary.
  if (options.eventName !== 'schedule') return sendDailyMonitorNotification(report, delivery);

  const previous = readMemory(options.memoryPath);
  const plan = planNotification(report, previous, report.date || today);
  const result = plan.send
    ? await sendDailyMonitorNotification({ ...report, notification: plan }, delivery)
    : { sent: false, reason: 'nothing_new' };
  if (!plan.send) console.log(`No email: no new review item (${plan.knownCount} already announced) and no new failure.`);
  // An undelivered email leaves the memory untouched, so the next run announces the same items again.
  if ((result.sent || !plan.send) && options.memoryPath && JSON.stringify(plan.memory) !== JSON.stringify(previous)) {
    fs.writeFileSync(options.memoryPath, JSON.stringify(plan.memory, null, 2) + '\n');
  }
  return result;
}

async function main() {
  const result = await notifyWorkflowRun({
    eventName: process.env.GITHUB_EVENT_NAME,
    sendNotification: process.env.SEND_NOTIFICATION,
    singleEventId: process.env.SINGLE_EVENT_ID,
    reportPath: process.env.MONITOR_REPORT_PATH,
    memoryPath: process.env.NOTIFICATION_MEMORY_PATH,
    workflowStatus: process.env.WORKFLOW_STATUS,
    commitOutcome: process.env.COMMIT_OUTCOME,
    runUrl: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  });
  if (!result.sent && !['notification_disabled', 'nothing_new'].includes(result.reason)) {
    throw new Error('Daily notification was not delivered; see notification step output');
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { shouldNotify, notifyWorkflowRun };
