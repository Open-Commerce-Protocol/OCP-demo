#!/usr/bin/env node
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { saveConfig } from './config/user.js'
import { sendTestEmail } from './payment/mailer.js'

const green = (s: string) => `\x1b[32m${s}\x1b[0m`
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`
const red = (s: string) => `\x1b[31m${s}\x1b[0m`
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`

async function readSecret(rl: readline.Interface, prompt: string): Promise<string> {
  // Node's readline doesn't support masked input natively; just prompt normally
  return (await rl.question(prompt)).trim()
}

export async function main() {
  console.log(bold('\n▶ AgentCart Setup\n'))
  console.log(dim('This wizard will guide you through the initial configuration.\n'))

  const rl = readline.createInterface({ input, output })

  try {
    // 1. Anthropic API Key
    console.log(bold('1. Anthropic API Key'))
    console.log(dim('  Get yours at https://console.anthropic.com/\n'))
    const apiKey = await readSecret(rl, '  ANTHROPIC_API_KEY: ')
    if (!apiKey.startsWith('sk-')) {
      console.warn(yellow('  ⚠ Key does not start with "sk-", proceeding anyway.'))
    }

    // 2. Email
    console.log(bold('\n2. Notification Email'))
    console.log(dim('  OTP codes for payment confirmation will be sent here.\n'))
    const email = (await rl.question('  Your email address: ')).trim()
    if (!email.includes('@')) {
      throw new Error('Invalid email address')
    }

    // 3. Email provider
    console.log(bold('\n3. Email Provider'))
    console.log('  [1] Resend  ' + dim('(recommended, free tier available)'))
    console.log('  [2] SMTP    ' + dim('(any SMTP server)'))
    const providerChoice = (await rl.question('  Choose [1/2]: ')).trim()
    const emailProvider = providerChoice === '2' ? 'smtp' : 'resend'

    let resendApiKey: string | undefined
    let smtp: { host: string; port: number; secure: boolean; user: string; pass: string } | undefined

    if (emailProvider === 'resend') {
      console.log(bold('\n4. Resend API Key'))
      console.log(dim('  Get yours at https://resend.com/\n'))
      resendApiKey = await readSecret(rl, '  Resend API Key (re_...): ')
    } else {
      console.log(bold('\n4. SMTP Configuration'))
      const smtpHost = (await rl.question('  SMTP Host: ')).trim()
      const smtpPortStr = (await rl.question('  SMTP Port [587]: ')).trim()
      const smtpPort = parseInt(smtpPortStr, 10) || 587
      const smtpSecureStr = (await rl.question('  Use TLS/SSL? [y/N]: ')).trim().toLowerCase()
      const smtpSecure = smtpSecureStr === 'y' || smtpSecureStr === 'yes'
      const smtpUser = (await rl.question('  SMTP Username: ')).trim()
      const smtpPass = await readSecret(rl, '  SMTP Password: ')
      smtp = { host: smtpHost, port: smtpPort, secure: smtpSecure, user: smtpUser, pass: smtpPass }
    }

    // 5. Allowed domains (optional)
    console.log(bold('\n5. Allowed Domains ' + dim('(optional)')))
    console.log(dim('  Comma-separated list of domains the Agent is allowed to visit.'))
    console.log(dim('  localhost/127.0.0.1 are always allowed. Leave blank to allow none.\n'))
    const domainsStr = (await rl.question('  Domains (e.g. jd.com,taobao.com): ')).trim()
    const allowedDomains = domainsStr ? domainsStr.split(',').map(s => s.trim()).filter(Boolean) : []

    // Save config
    saveConfig({
      env: { ANTHROPIC_API_KEY: apiKey },
      email,
      email_provider: emailProvider,
      resend_api_key: resendApiKey,
      smtp,
      allowed_domains: allowedDomains,
    })

    console.log(green('\n✓ Configuration saved'))

    // 6. Send test email
    const testStr = (await rl.question('\nSend a test email to verify configuration? [Y/n]: ')).trim().toLowerCase()
    if (testStr !== 'n' && testStr !== 'no') {
      process.stdout.write('  Sending test email...')
      try {
        await sendTestEmail(email)
        console.log(green(' ✓'))
      } catch (err) {
        console.log(red(' ✗'))
        console.error(red(`  Error: ${String(err)}`))
        console.error(yellow('  Please check your email configuration and try again.'))
      }
    }

    console.log(bold(green('\n✓ Setup complete!')))
    console.log(`  Run ${green('agentcart')} to start.\n`)
  } finally {
    rl.close()
  }
}

// Self-execute when called directly (via agentcart-setup bin)
const argv1 = process.argv[1] ?? ''
if (argv1.endsWith('setup.js') || argv1.endsWith('setup.ts')) {
  main().catch((err) => {
    console.error(red(`\n✗ Setup failed: ${String(err)}\n`))
    process.exit(1)
  })
}
