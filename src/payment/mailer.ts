import { getConfig } from '../config/user.js'
import { EmailConfigMissingError } from '../errors.js'

function buildEmailHtml(otp: string, orderSummary: string, amount: string): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: monospace; background: #111; color: #eee; padding: 32px;">
  <h2 style="color: #4ade80;">AgentCart Payment Confirmation</h2>
  <p>Your Agent is completing the following order on your behalf. Please enter the verification code to authorize payment:</p>
  <div style="background: #1f2937; border: 1px solid #374151; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <p><strong>Order: </strong>${orderSummary}</p>
    <p><strong>Amount: </strong><span style="color: #facc15; font-size: 1.2em;">${amount}</span></p>
  </div>
  <div style="text-align: center; margin: 24px 0;">
    <p style="color: #9ca3af; font-size: 0.9em;">Your verification code (valid for 5 minutes):</p>
    <div style="font-size: 3em; letter-spacing: 0.5em; color: #4ade80; font-weight: bold;">${otp}</div>
  </div>
  <p style="color: #6b7280; font-size: 0.8em;">If you did not initiate this, please ignore this email. The payment will be automatically cancelled.</p>
</body>
</html>
  `.trim()
}

export async function sendOtpEmail(
  otp: string,
  email: string,
  orderSummary: string,
  amount: string,
): Promise<void> {
  const config = getConfig()

  if (!config.email) {
    throw new EmailConfigMissingError()
  }

  const subject = `AgentCart Payment Code: ${otp}`
  const html = buildEmailHtml(otp, orderSummary, amount)

  if (config.email_provider === 'resend' && config.resend_api_key) {
    await sendViaResend(config.resend_api_key, email, subject, html)
  } else if (config.smtp) {
    await sendViaSmtp(config.smtp, email, subject, html)
  } else {
    throw new EmailConfigMissingError(
      'No email provider configured. Run: agentcart setup',
    )
  }
}

export async function sendTestEmail(email: string): Promise<void> {
  const config = getConfig()
  const subject = 'AgentCart Email Configuration Test'
  const html = `
    <h2>AgentCart Email Configuration Successful ✓</h2>
    <p>Your email configuration has been verified. AgentCart will send verification codes to this address when payment confirmation is needed.</p>
  `
  if (config.email_provider === 'resend' && config.resend_api_key) {
    await sendViaResend(config.resend_api_key, email, subject, html)
  } else if (config.smtp) {
    await sendViaSmtp(config.smtp, email, subject, html)
  } else {
    throw new EmailConfigMissingError()
  }
}

async function sendViaResend(
  apiKey: string,
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  // Dynamically import Resend to avoid loading when not configured
  const { Resend } = await import('resend')
  const resend = new Resend(apiKey)
  const result = await resend.emails.send({
    from: 'AgentCart <noreply@agentcart.deeplumen.com>',
    to,
    subject,
    html,
  })
  if (result.error) {
    throw new Error(`Resend error: ${result.error.message}`)
  }
}

type SmtpConfig = {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
}

async function sendViaSmtp(
  smtp: SmtpConfig,
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  // Dynamically import nodemailer
  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.default.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
  })
  await transporter.sendMail({
    from: `AgentCart <${smtp.user}>`,
    to,
    subject,
    html,
  })
}
