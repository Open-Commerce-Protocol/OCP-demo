import { chromium, type Browser, type Page } from 'playwright-core'
import { getConfig } from '../config/user.js'
import { getCdpBaseUrl } from './chrome.js'

let cachedBrowser: Browser | null = null

function getCdpUrl(): string {
  let port = 9222
  try {
    port = getConfig().cdp_port ?? 9222
  } catch {
    // config not loaded yet, use default
  }
  return getCdpBaseUrl(port)
}

export async function connectBrowser(): Promise<Browser> {
  if (cachedBrowser?.isConnected()) {
    return cachedBrowser
  }

  const cdpUrl = getCdpUrl()
  let lastErr: unknown

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const timeout = 5000 + attempt * 2000
      const browser = await chromium.connectOverCDP(cdpUrl, { timeout })
      cachedBrowser = browser
      browser.on('disconnected', () => {
        if (cachedBrowser === browser) {
          cachedBrowser = null
        }
      })
      return browser
    } catch (err) {
      lastErr = err
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250 + attempt * 250))
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(`CDP connect failed: ${String(lastErr)}`)
}

export async function getPage(): Promise<Page> {
  const browser = await connectBrowser()
  const pages = browser.contexts().flatMap((ctx) => ctx.pages())

  if (pages.length > 0) {
    return pages[0]!
  }

  // No open pages → create a new page
  const context = browser.contexts()[0] ?? await browser.newContext()
  const page = await context.newPage()
  return page
}

export async function disconnectAll(): Promise<void> {
  if (cachedBrowser) {
    try {
      await cachedBrowser.close()
    } catch {
      // ignore
    }
    cachedBrowser = null
  }
}
