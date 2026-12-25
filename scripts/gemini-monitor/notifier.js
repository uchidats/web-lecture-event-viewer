const tls = require('node:tls');
const path = require('node:path');
const fs = require('node:fs');

/**
 * Format Japanese date string e.g. "2026年10月10日"
 */
function formatJapaneseDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length === 3) {
    return `${Number(parts[0])}年${Number(parts[1])}月${Number(parts[2])}日`;
  }
  return dateStr;
}

/** Readable value for the email; a registration object is shown as its periods. */
function formatValue(value) {
  if (value == null || value === '') return '未定';
  if (Array.isArray(value.periods)) {
    return value.periods.map(p => `${p.label} ${p.start || ''}～${p.deadline || ''}`.replaceAll('T', ' ')).join('／');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * Build subject line and text body from daily report (Requirement 21).
 * Strictly avoids leaking API keys, internal logs, or secrets.
 *
 * @param {Object} report - Daily report object
 */
function composeEmail(report) {
  const dateStr = report.date || new Date().toISOString().slice(0, 10);
  const formattedDate = formatJapaneseDate(dateStr);

  const metrics = report.metrics || {};
  // Count only updates that were really saved: proposals of a halted batch or of a failed run are reported separately.
  const saved = !report.workflowStatus || report.workflowStatus === 'success' || report.commitOutcome === 'success';
  const autoAppliedCount = saved ? Number(report.autoAppliedCount || metrics.autoAppliedCount || 0) : 0;
  const adminAppliedCount = saved ? Number(report.adminAppliedCount || metrics.adminAppliedCount || 0) : 0;
  const notAppliedCount = Math.max(0, Number(report.wouldAutoUpdateCount || 0) - autoAppliedCount);
  const rollbackCount = Number(report.rollbackCount || metrics.rollbackCount || 0);

  // Scheduled runs pass a plan and list only items that were never announced; other callers list everything.
  const plan = report.notification || null;
  const visibleItems = plan ? plan.newItems : Array.isArray(report.adminVisibleItems) ? report.adminVisibleItems : [];
  const needsReviewCount = visibleItems.length;
  const reviewLabel = plan ? '新しい要確認' : '要確認';

  const totalUpdates = autoAppliedCount + adminAppliedCount;

  // 1. Subject line (Requirement 21)
  let subject = '';
  if (totalUpdates === 0 && rollbackCount === 0 && needsReviewCount === 0) {
    subject = '【OphthalConf】本日の更新はありません';
  } else {
    const parts = [];
    if (totalUpdates > 0) parts.push(`自動更新${totalUpdates}件`);
    if (rollbackCount > 0) parts.push(`ロールバック${rollbackCount}件`);
    if (!plan || needsReviewCount > 0) parts.push(`${reviewLabel}${needsReviewCount}件`);
    subject = `【OphthalConf】${parts.join('／')}`;
  }
  if (report.monitorIncomplete) subject = '【OphthalConf】監視処理が完了していません';
  else if (plan?.failureStarted) subject = `【OphthalConf】監視の実行に失敗しました${needsReviewCount > 0 ? `／${reviewLabel}${needsReviewCount}件` : ''}`;
  else if (report.workflowStatus && report.workflowStatus !== 'success') subject = `【OphthalConf】実行結果 ${report.workflowStatus}／${subject.replace('【OphthalConf】', '')}`;

  // 2. Email Body (Requirement 21)
  const lines = [];
  lines.push('OphthalConf 学会情報監視');
  lines.push(formattedDate);
  if (report.workflowStatus) lines.push(`実行結果：${report.workflowStatus}`);
  if (report.monitorIncomplete) lines.push('監視処理が完了していません。更新結果は未集計です。');
  if (plan?.failureStarted) lines.push('失敗が続いている間、この監視からの失敗のお知らせは再送しません。');
  if (report.runUrl) lines.push(`実行記録：${report.runUrl}`);
  lines.push('');
  lines.push(`高信頼自動更新：${autoAppliedCount}件`);
  lines.push(`管理者確認済み反映：${adminAppliedCount}件`);
  lines.push(`ロールバック：${rollbackCount}件`);
  if (notAppliedCount > 0) lines.push(`未反映の自動更新候補：${notAppliedCount}件`);
  lines.push(`${reviewLabel}：${needsReviewCount}件`);
  if (plan?.remainingNew > 0) lines.push(`次回以降にお知らせする要確認：${plan.remainingNew}件`);
  if (plan?.knownCount > 0) lines.push(`お知らせ済みで未対応の要確認：${plan.knownCount}件`);
  lines.push('');

  if (needsReviewCount > 0) {
    lines.push(`■ ${reviewLabel}`);
    // Display up to 5 items max (Requirement 4, 21)
    for (const item of visibleItems.slice(0, 5)) {
      lines.push(item.eventName || item.eventId || '学会名未設定');
      if (Array.isArray(item.fieldChanges) && item.fieldChanges.length > 0) {
        for (const change of item.fieldChanges) {
          lines.push(`  ${change.field}：${formatValue(change.before)} → ${formatValue(change.after)}`);
        }
        for (const why of new Set(item.fieldChanges.map(change => change.validationReason).filter(Boolean))) lines.push(`  確認が必要な理由：${why}`);
      } else if (item.reason) {
        lines.push(`  ${item.reason}`);
      }
      lines.push(`  信頼度：${Math.round((item.confidence || 0) * 100)}%`);
      lines.push('');
    }
  }

  lines.push('更新確認：');
  lines.push('https://medconf.jp/ophthalconf/');

  return {
    subject,
    body: lines.join('\n')
  };
}

/**
 * Send email via Gmail SMTPS (port 465, direct TLS).
 * Pure Node.js zero-dependency implementation.
 */
function sendSmtpEmail({ host = 'smtp.gmail.com', port = 465, user, pass, to, subject, body }) {
  return new Promise((resolve, reject) => {
    if (!user || !pass) {
      return reject(new Error('SMTP user or password not provided'));
    }

    const socket = tls.connect(port, host, { rejectUnauthorized: true }, () => {
      // Connected via TLS direct
    });

    socket.setEncoding('utf8');
    socket.setTimeout(20000); // 20s timeout

    let step = 0;
    let buffer = '';

    const sendLine = (line) => {
      socket.write(line + '\r\n');
    };

    socket.on('data', (data) => {
      buffer += data;
      const lines = buffer.split('\r\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line) continue;
        const code = Number(line.slice(0, 3));
        const isLastReplyLine = line.charAt(3) !== '-';

        if (!isLastReplyLine) continue;

        if (code >= 400) {
          socket.destroy();
          return reject(new Error(`SMTP error ${code}: ${line.slice(4)}`));
        }

        switch (step) {
          case 0: // Banner received
            step = 1;
            sendLine('EHLO localhost');
            break;
          case 1: // EHLO response
            step = 2;
            sendLine('AUTH LOGIN');
            break;
          case 2: // AUTH LOGIN response -> send username
            step = 3;
            sendLine(Buffer.from(user).toString('base64'));
            break;
          case 3: // Username accepted -> send password
            step = 4;
            sendLine(Buffer.from(pass).toString('base64'));
            break;
          case 4: // Auth success
            step = 5;
            sendLine(`MAIL FROM:<${user}>`);
            break;
          case 5: // MAIL FROM ok
            step = 6;
            sendLine(`RCPT TO:<${to}>`);
            break;
          case 6: // RCPT TO ok
            step = 7;
            sendLine('DATA');
            break;
          case 7: // Ready for DATA
            step = 8;
            const message = [
              `From: "OphthalConf Monitor" <${user}>`,
              `To: <${to}>`,
              `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
              'MIME-Version: 1.0',
              'Content-Type: text/plain; charset=UTF-8',
              'Content-Transfer-Encoding: 8bit',
              '',
              body.replace(/\r?\n/g, '\r\n'),
              '.'
            ].join('\r\n');
            socket.write(message + '\r\n');
            break;
          case 8: // Data accepted
            step = 9;
            sendLine('QUIT');
            break;
          case 9: // QUIT accepted
            socket.end();
            return resolve({ success: true, to, subject });
        }
      }
    });

    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('SMTP connection timed out'));
    });

    socket.on('error', (err) => {
      reject(err);
    });

    socket.on('end', () => {
      if (step >= 8) resolve({ success: true, to, subject });
    });
  });
}

/**
 * Main notification dispatcher for Gemini monitor run.
 * Safe fallback to dry-run when credentials missing.
 */
async function sendDailyMonitorNotification(report, options = {}) {
  if (options.notify !== true) return { sent: false, reason: 'notification_disabled' };
  const { subject, body } = composeEmail(report);

  const smtpUser = options.smtpUser || process.env.SMTP_USER;
  const smtpPass = options.smtpPass || process.env.SMTP_PASS;
  const targetEmail = options.to || process.env.NOTIFICATION_EMAIL || 'uchidats@gmail.com';

  if (!smtpUser || !smtpPass) {
    console.log('\n--- Daily Email Notification (Dry-Run: SMTP Secrets not configured) ---');
    console.log(`To: ${targetEmail}`);
    console.log(`Subject: ${subject}`);
    console.log('Body:');
    console.log(body);
    console.log('----------------------------------------------------------------------\n');
    return {
      sent: false,
      reason: 'smtp_credentials_missing_dry_run',
      subject,
      body,
      to: targetEmail
    };
  }

  try {
    const result = await (options.sendEmail || sendSmtpEmail)({
      user: smtpUser,
      pass: smtpPass,
      to: targetEmail,
      subject,
      body
    });
    console.log(`Daily summary email successfully sent to ${targetEmail}: "${subject}"`);
    return {
      sent: true,
      subject,
      to: targetEmail,
      ...result
    };
  } catch (error) {
    const safeError = error.message.replace(/([a-zA-Z0-9_\-\.]{4,})@/g, '***@');
    console.error(`Failed to send daily summary email: ${safeError}`);
    return {
      sent: false,
      error: safeError,
      subject,
      to: targetEmail
    };
  }
}

module.exports = {
  formatJapaneseDate,
  composeEmail,
  sendSmtpEmail,
  sendDailyMonitorNotification
};
