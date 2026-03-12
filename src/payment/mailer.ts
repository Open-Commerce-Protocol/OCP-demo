import { getConfig } from '../config/user.js'
import { EmailConfigMissingError } from '../errors.js'

function buildEmailHtml(otp: string, orderSummary: string, amount: string): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: monospace; background: #111; color: #eee; padding: 32px;">
  <h2 style="color: #4ade80;">AgentCart 支付确认</h2>
  <p>您的 Agent 正在代您完成以下订单，请确认后输入验证码授权支付：</p>
  <div style="background: #1f2937; border: 1px solid #374151; border-radius: 8px; padding: 16px; margin: 16px 0;">
    <p><strong>订单内容：</strong>${orderSummary}</p>
    <p><strong>金额：</strong><span style="color: #facc15; font-size: 1.2em;">${amount}</span></p>
  </div>
  <div style="text-align: center; margin: 24px 0;">
    <p style="color: #9ca3af; font-size: 0.9em;">您的验证码（5分钟内有效）：</p>
    <div style="font-size: 3em; letter-spacing: 0.5em; color: #4ade80; font-weight: bold;">${otp}</div>
  </div>
  <p style="color: #6b7280; font-size: 0.8em;">如非本人操作，请忽略此邮件，支付将自动取消。</p>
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

  const subject = `AgentCart 支付验证码: ${otp}`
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
  const subject = 'AgentCart 邮件配置测试'
  const html = `
    <h2>AgentCart 邮件配置成功 ✓</h2>
    <p>您的邮件配置已验证，AgentCart 将在需要支付确认时发送验证码到此邮箱。</p>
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
  // 动态 import Resend，避免在没有配置时加载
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
  // 动态 import nodemailer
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
