import { spawn, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { AGENTCART_HOME, getConfig } from '../config/user.js'
import { ChromeNotFoundError } from '../errors.js'

const POLL_MS = 200
const READY_TIMEOUT_MS = 15_000

// Detect if running inside WSL2
export function isWsl(): boolean {
  try {
    return process.platform === 'linux' &&
      fs.readFileSync('/proc/version', 'utf8').toLowerCase().includes('microsoft')
  } catch { return false }
}

// Get Windows host IP from /etc/resolv.conf
export function getWindowsHostIp(): string | null {
  try {
    const resolv = fs.readFileSync('/etc/resolv.conf', 'utf8')
    return resolv.match(/nameserver\s+(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? null
  } catch { return null }
}

// Convert Linux path to Windows path (only works under WSL)
function toWinPath(linuxPath: string): string {
  try {
    return execSync(`wslpath -w "${linuxPath}"`).toString().trim()
  } catch {
    return linuxPath
  }
}

// Get the correct CDP base URL (use host IP under WSL, otherwise 127.0.0.1)
export function getCdpBaseUrl(port = 9222): string {
  if (isWsl()) {
    const ip = getWindowsHostIp()
    if (ip) return `http://${ip}:${port}`
  }
  return `http://127.0.0.1:${port}`
}

export async function isChromeReachable(url = getCdpBaseUrl(), timeoutMs = 1000): Promise<boolean> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${url}/json/version`, { signal: ctrl.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export function findChromeExecutable(): string | null {
  const platform = process.platform

  const candidates: string[] = []

  if (platform === 'linux') {
    candidates.push(
      // WSL — Windows Chrome
      '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
      '/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      '/mnt/c/Users/' + (process.env.USERNAME ?? 'User') + '/AppData/Local/Google/Chrome/Application/chrome.exe',
      // Native Linux
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
    )
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    )
  } else if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? ''
    const programFiles = process.env.PROGRAMFILES ?? 'C:\\Program Files'
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)'
    candidates.push(
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    )
  }

  return candidates.find((p) => {
    try { return fs.existsSync(p) } catch { return false }
  }) ?? null
}

export async function ensureChrome(): Promise<void> {
  // Already reachable → return directly
  const config0 = (() => { try { return getConfig() } catch { return null } })()
  const cdpPort0 = config0?.cdp_port ?? 9222
  const cdpUrl0 = getCdpBaseUrl(cdpPort0)
  if (await isChromeReachable(cdpUrl0)) {
    console.log(`\x1b[32m✓\x1b[0m Chrome already reachable on ${cdpUrl0.replace('http://', '')}`)
    return
  }

  const exe = findChromeExecutable()
  if (!exe) {
    throw new ChromeNotFoundError(
      'Chrome not found. Please start Chrome with --remote-debugging-port=9222',
    )
  }

  const config = getConfig()
  const cdpPort = config.cdp_port ?? 9222
  const userDataDirLinux = path.join(AGENTCART_HOME, 'chrome-profile')
  fs.mkdirSync(userDataDirLinux, { recursive: true })
  // Under WSL, chrome.exe is a Windows process and requires Windows paths
  const userDataDir = isWsl() ? toWinPath(userDataDirLinux) : userDataDirLinux

  const args = [
    `--remote-debugging-port=${cdpPort}`,
    '--remote-debugging-address=0.0.0.0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-features=Translate,MediaRouter',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    '--password-store=basic',
    'about:blank',
  ]

  console.log('\x1b[33m→\x1b[0m Launching Chrome...')
  spawn(exe, args, { stdio: 'ignore', detached: true }).unref()

  // Poll until CDP is ready
  const cdpUrl = getCdpBaseUrl(cdpPort)
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS))
    if (await isChromeReachable(cdpUrl)) {
      console.log('\x1b[32m✓\x1b[0m Chrome launched and ready')
      return
    }
  }

  throw new ChromeNotFoundError(
    `Chrome launched but CDP not reachable after ${READY_TIMEOUT_MS}ms`,
  )
}
