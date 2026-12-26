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
  the same reading, an English title, city or venue replacing a Japanese one, and everything in the next section that is not verified.
- Kept in the report as `unresolvedItems` only: findings without a proposed value.

## What is applied without a human

The confidence score is the AI's judgement of the page as a whole. The dates come from a rule-based reader
(`scripts/auto-updater/deadline-evidence.js`), so a score of 98% says nothing about a single date. On 2026-12-25 two of the
proposed deadlines at 98% were wrong: a start date, and a period that belonged to other societies on the same page.
`scripts/gemini-monitor/auto-apply-policy.js` therefore requires all of the following:

1. confidence of 95% or more on an official page of the same edition;
2. the change fills a blank (a status that follows from registered dates also counts);
3. the AI's own reading (`abstract_deadline`, `abstract_start_date`, `registration_periods`) and the rule-based reading agree.
   Days must match; times must match when both state one.

Everything else is announced with the reason (`確認が必要な理由`): rewriting a registered date, deadline, venue, title, city or URL,
two different readings, or a value that only one reader found.

## Deadline extensions

A deadline later than the stored one is always a review item, never applied. The rule-based reader understands
「…まで延長しました」, "Extended to …" and struck-through dates. When only the AI reads a later deadline that can still be met,
the item says 「締切延長の可能性」. A page is read again only when its text changed or it is due, so an extension announced for
a few days can still be missed.

## What the AI is given

`buildMonitoringContext` in `scripts/gemini-monitor/extractor.js` passes the lines with dates and their neighbours, with the
spaces of English text, and leaves out one-hop pages titled for another year. The stored abstract deadline is not shown to the AI:
its reading has to be independent, otherwise "both readers agree" means nothing.

The report keeps both readings of every analysed page in `aiReadings`. Look there first when a correct value was held for review.

## Measuring the AI

`scripts/evaluate-monitor-reading.js` lets the AI read 18 saved official pages (`scratch/fixtures/monitor-reading`, December 2026)
and compares the result with the known dates. The workflow "Monitor reading evaluation" runs it on pull requests that change the
reader and can be started by hand. It makes one AI call per page (the quota is shared with the daily monitor), changes nothing and
sends no email. `--code <checkout>` measures another version. The regression suite covers the same pages without calling the AI.

On 2026-12-26 the version until then read 12 and 14 of 58 items correctly in two runs. The date fields of the answer were optional,
so the AI left them out although the dates were in the text. They are required now, and `date_quotes` makes the AI copy the lines
with dates before it answers.

Updates that meet these conditions do not count towards `MAX_AUTO_APPLY_BATCH`. Discovered official URLs are exempt at 95% or more.

## Re-checks

An applied value is read again 30 days later and 14 days before each of its deadlines, even if the page did not change
(`rechecks` in the state file, `scripts/gemini-monitor/recheck.js`). The same result is silent and listed as `recheckItems` in the
report; a different one becomes a review item. An unreadable page stays due for 7 days. Values registered by hand have no re-check.

## Applying updates

In apply mode the monitor runs the regression suite on the updated `events.js`. When it fails, each changed event is checked
separately; events that break the suite are restored and become a review item (`safety_check_failed`), the others are kept.
A verified update that was not applied (failed check, or a batch above `MAX_AUTO_APPLY_BATCH`) is evaluated again on the next due
date even if the page did not change (`lastUpdateOutcome: "held"` in the state file).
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
