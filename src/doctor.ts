#!/usr/bin/env node
import { isChromeReachable, findChromeExecutable, getCdpBaseUrl } from './browser/chrome.js'
import { loadConfig } from './config/user.js'
import { sendTestEmail } from './payment/mailer.js'

const green = (s: string) => `\x1b[32m${s}\x1b[0m`
const red = (s: string) => `\x1b[31m${s}\x1b[0m`
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`

const ok = (msg: string) => `  ${green('✓')} ${msg}`
const fail = (msg: string) => `  ${red('✗')} ${msg}`
const warn = (msg: string) => `  ${yellow('⚠')} ${msg}`

export async function main() {
  console.log(bold('\n▶ AgentCart Doctor\n'))

  let allOk = true

  // 1. Config file
  console.log(bold('1. Configuration'))
  let config
  try {
    config = loadConfig()
    console.log(ok('Config file loaded'))
    if (config.email) {
      console.log(ok(`Email: ${config.email}`))
    } else {
      console.log(fail('Email not configured'))
      allOk = false
    }
    if (config.email_provider) {
      console.log(ok(`Email provider: ${config.email_provider}`))
    } else {
      console.log(fail('Email provider not configured'))
      allOk = false
    }
    if (config.allowed_domains && config.allowed_domains.length > 0) {
      console.log(ok(`Allowed domains: ${config.allowed_domains.join(', ')}`))
    } else {
      console.log(warn('No allowed domains configured (only localhost is accessible)'))
    }
  } catch (err) {
    console.log(fail(`Config error: ${String(err)}`))
    console.log(dim('    Run: agentcart setup'))
    allOk = false
  }

  // 2. API Key
  console.log(bold('\n2. Anthropic API Key'))
  const apiKey = process.env.ANTHROPIC_API_KEY ?? config?.env?.ANTHROPIC_API_KEY
  if (apiKey) {
    console.log(ok(`ANTHROPIC_API_KEY set (${apiKey.slice(0, 8)}...)`))
    // Lightweight probe
    try {
      const resp = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      })
      if (resp.ok || resp.status === 200) {
        console.log(ok('API key is valid'))
      } else if (resp.status === 401) {
        console.log(fail('API key is invalid (401 Unauthorized)'))
        allOk = false
      } else {
        console.log(warn(`API probe returned HTTP ${resp.status}`))
      }
    } catch (err) {
      console.log(warn(`API probe failed (network?): ${String(err)}`))
    }
  } else {
    console.log(fail('ANTHROPIC_API_KEY not set'))
    console.log(dim('    Run: agentcart setup'))
    allOk = false
  }

  // 3. Chrome
  console.log(bold('\n3. Chrome / CDP'))
  const cdpPort = config?.cdp_port ?? 9222
  const cdpUrl = getCdpBaseUrl(cdpPort)
  const reachable = await isChromeReachable(cdpUrl, 2000)
  if (reachable) {
    console.log(ok(`Chrome reachable at ${cdpUrl}`))
  } else {
    const exe = findChromeExecutable()
    if (exe) {
      console.log(warn(`Chrome not reachable at ${cdpUrl} but executable found at:`))
      console.log(dim(`    ${exe}`))
      console.log(dim(`    Start with: --remote-debugging-port=${cdpPort}`))
    } else {
      console.log(fail('Chrome not found and not reachable'))
      console.log(dim('    Install Google Chrome and start it with --remote-debugging-port=9222'))
      allOk = false
    }
  }

  // 4. Email
  console.log(bold('\n4. Email'))
  if (config) {
    try {
      process.stdout.write('  Sending test email...')
      await sendTestEmail(config.email)
      console.log(green(' ✓'))
      console.log(ok(`Test email sent to ${config.email}`))
    } catch (err) {
      console.log(red(' ✗'))
      console.log(fail(`Email test failed: ${String(err)}`))
      allOk = false
    }
  } else {
    console.log(warn('Skipped (config not loaded)'))
  }

  // Summary
  console.log()
  if (allOk) {
    console.log(bold(green('✓ All checks passed. AgentCart is ready!')))
  } else {
    console.log(bold(red('✗ Some checks failed. Run: agentcart setup')))
  }
  console.log()

  process.exit(allOk ? 0 : 1)
}

// Self-execute when called directly (via agentcart-doctor bin)
const argv1 = process.argv[1] ?? ''
if (argv1.endsWith('doctor.js') || argv1.endsWith('doctor.ts')) {
  main().catch((err) => {
    console.error(red(`\n✗ Doctor failed: ${String(err)}\n`))
    process.exit(1)
  })
}
