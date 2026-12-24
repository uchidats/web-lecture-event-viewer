# Gemini monitor notifications

A scheduled run sends an email only when there is something new to tell:

| Situation (schedule) | Email |
| --- | --- |
| A review item that was never announced, or one with a new proposed value | One email listing up to 5 new items |
| Same items as before, zero updates, or automatic updates only | None |
| First failed run after a successful one | One failure notice |
| Following failed runs | None from this monitor |
| An announced item is still open after 120 days | Announced once more |

| Other execution | Email |
| --- | --- |
| workflow_dispatch default | None |
| workflow_dispatch with send_notification checked | Always one full summary |
| single_event_id supplied | None, even with checkbox checked |
| regression tests | None; notification tests use a mock transport |

GitHub sends its own "Run failed" email for every failed run. That is a GitHub account setting and is not controlled here.

## What is remembered

`reports/gemini-monitor-notified.json` stores `eventId|field|proposed value` with the date of the announcement, and whether the
last run failed. It is written after the email was delivered and committed by the step "Remember announced items".
An undelivered email leaves it unchanged, so the next run announces the same items. Losing the file only repeats one email.
Decisions made in the admin screen are not read yet.

## What is not presented as a review item

`scripts/gemini-monitor/change-filter.js` decides this before classification.

- Dropped as notation only: title reordering or shortening with the same edition and year, a city that is the same place in
  English (`scripts/shadow-review/places.js`), venue spacing, and `abstractSubmission.status = closed` when the stored deadline
  has already passed (the site derives it).
- Sent to review instead of being applied: an abstract deadline earlier than the stored one, together with the fields derived from
  the same reading, and an English title, city or venue replacing a Japanese one.
- Kept in the report as `unresolvedItems` only: findings without a proposed value.

## Applying updates

In apply mode the monitor runs the regression suite on the updated `events.js`. When it fails, each changed event is checked
separately; events that break the suite are restored and become a review item (`safety_check_failed`), the others are kept.
A verified update that was not applied (failed check, or a batch above `MAX_AUTO_APPLY_BATCH`) is evaluated again on the next due
date even if the page did not change (`lastUpdateOutcome: "held"` in the state file). The batch limit itself is unchanged.
The subject counts only updates that were saved; the rest is shown as 未反映の自動更新候補.

Commits pushed by the workflow do not trigger the push event, so `deploy-pages.yml` also runs after this monitor succeeds.

## Delivery

`runGeminiMonitor()` and `sendDailyMonitorNotification()` default to notifications disabled.
Only the boolean `notify: true` enables delivery. SMTP credentials alone do not authorize
delivery. `offline` and `apply` control analysis and data updates independently of email.
The monitor CLI defaults off; `--notify` explicitly opts in for direct use.

GitHub Actions runs the monitor without notification, saving a private snapshot with
`--report-output` in `runner.temp`, keyed by run ID and attempt. After validation,
commit handling and artifact upload, one final notification step uses this snapshot.
Only that step receives SMTP secrets. It never reads committed daily reports, which
can contain test dates. If the run fails before generating its snapshot, the final
step reports an incomplete run instead of reusing an old report.

Notification failure makes the final step fail; it does not silently succeed or retry
delivery. This prevents duplicate send attempts within one normal execution. SMTP
delivery itself depends on the provider and valid secrets.

Run `node scratch/verify_gemini_notification_regressions.js` for full regressions,
the isolated legacy updater integration, dual-site validation and build. It supplies
fake SMTP secrets and blocks/records TLS connection attempts in child processes;
notification tests inject mock transports. Existing report edits are restored after
verification. The legacy integration copy includes `firestore.rules`.
