import { getConfig } from './user.js'

const ALWAYS_ALLOWED = ['localhost', '127.0.0.1', '::1']

export function isUrlAllowed(url: string): boolean {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return false
  }

  if (ALWAYS_ALLOWED.includes(hostname)) {
    return true
  }

  let allowedDomains: string[] = []
  try {
    allowedDomains = getConfig().allowed_domains ?? []
  } catch {
    allowedDomains = []
  }

  return allowedDomains.some((domain) => {
    // exact match or subdomain match
    return hostname === domain || hostname.endsWith(`.${domain}`)
  })
}
