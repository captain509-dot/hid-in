// Out-of-band password reset & moderation alert dispatcher (R2-16, R2-18)
// Uses 8-second AbortSignal timeouts and never throws upstream provider failures to clients.

const IS_PROD = process.env.NODE_ENV === 'production';

async function sendResendEmail({ to, subject, text }) {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const mailFrom = (process.env.MAIL_FROM || 'Hid In <noreply@hidin.app>').trim();
  if (!resendApiKey || !to) return false;
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: mailFrom, to: [to], subject, text })
    });
    if (!resp.ok) {
      console.error('[MAILER] Resend failed:', resp.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[MAILER] Resend timeout/network error:', err.message);
    return false;
  }
}

export async function dispatchPasswordResetCode({ contact, resetCode }) {
  const trimmed = String(contact || '').trim();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

  if (isEmail) {
    const ok = await sendResendEmail({
      to: trimmed,
      subject: 'Hid In — Your Password Reset Code',
      text: `Your Hid In password reset code is: ${resetCode}\n\nThis code expires in 15 minutes. If you did not request a password reset, you can safely ignore this message.`
    });
    if (ok) return { delivered: true, channel: 'email' };
  }

  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = (process.env.TWILIO_FROM_NUMBER || '').trim();
  if (!isEmail && twilioSid && twilioToken && twilioFrom) {
    try {
      const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const body = new URLSearchParams({
        From: twilioFrom,
        To: trimmed,
        Body: `Hid In password reset code: ${resetCode} (expires in 15 min).`
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body
        }
      );
      if (resp.ok) return { delivered: true, channel: 'sms' };
      console.error('[MAILER] Twilio SMS failed:', resp.status);
    } catch (err) {
      console.error('[MAILER] Twilio timeout/network error:', err.message);
    }
  }

  if (!IS_PROD) {
    console.log(`[DEV-ONLY MAILER] Password reset code generated for ${trimmed}.`);
  }
  return { delivered: false, channel: isEmail ? 'email' : 'sms' };
}

// R2-16: 24-hour Apple Guideline 1.2 moderation alert email
export async function dispatchModerationAlert({ targetType, targetId, reason, details, reporterUsername }) {
  const adminEmail = (process.env.ADMIN_MODERATION_EMAIL || 'support@hidin.app').trim();
  const ok = await sendResendEmail({
    to: adminEmail,
    subject: `[Hid In Moderation Alert] ${targetType} #${targetId} reported`,
    text: `New UGC / user report received:\n\nTarget Type: ${targetType}\nTarget ID: ${targetId}\nReporter: ${reporterUsername}\nReason: ${reason}\nDetails: ${details || '(none)'}\n\nPlease review within 24 hours via /api/admin/moderation/queue.`
  });
  if (!ok && !IS_PROD) {
    console.log(`[DEV-ONLY MODERATION] Alert queued for ${targetType}:${targetId} (${reason})`);
  }
  return ok;
}
