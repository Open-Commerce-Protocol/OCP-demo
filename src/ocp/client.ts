import type {
  OcpProfile,
  OcpPurchaseIntent,
  OcpCheckoutSession,
  OcpSessionUpdate,
  OcpDelegatedPaymentCredential,
  OcpProductListResponse,
} from './types.js'

const DISCOVER_TIMEOUT = 5_000
const REQUEST_TIMEOUT = 15_000

/**
 * Discover OCP support for a domain.
 * Returns the OcpProfile if the merchant supports OCP, or null otherwise.
 */
export async function discoverOcp(domain: string): Promise<OcpProfile | null> {
  const url = `https://${domain}/.well-known/ocp`
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(DISCOVER_TIMEOUT),
    })
    if (!res.ok) return null
    const profile = (await res.json()) as OcpProfile
    if (!profile.ocp_version || !profile.services) return null
    return profile
  } catch {
    // Also try http for localhost / dev
    if (domain.startsWith('localhost') || domain.startsWith('127.0.0.1')) {
      try {
        const httpUrl = `http://${domain}/.well-known/ocp`
        const res = await fetch(httpUrl, {
          signal: AbortSignal.timeout(DISCOVER_TIMEOUT),
        })
        if (!res.ok) return null
        const profile = (await res.json()) as OcpProfile
        if (!profile.ocp_version || !profile.services) return null
        return profile
      } catch {
        return null
      }
    }
    return null
  }
}

/**
 * Query products from an OCP merchant's inventory.
 */
export async function queryProducts(
  baseUrl: string,
  params?: { keyword?: string; category?: string; max_price?: number },
): Promise<OcpProductListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  if (params?.category) searchParams.set('category', params.category)
  if (params?.max_price !== undefined) searchParams.set('max_price', String(params.max_price))

  const qs = searchParams.toString()
  const url = `${baseUrl}/products${qs ? `?${qs}` : ''}`
  const res = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`OCP queryProducts failed (${res.status}): ${text}`)
  }
  return (await res.json()) as OcpProductListResponse
}

/**
 * Create a new OCP checkout session.
 */
export async function createCheckoutSession(
  baseUrl: string,
  intent: OcpPurchaseIntent,
): Promise<OcpCheckoutSession> {
  const res = await fetch(`${baseUrl}/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(intent),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`OCP createCheckoutSession failed (${res.status}): ${text}`)
  }
  return (await res.json()) as OcpCheckoutSession
}

/**
 * Update an existing checkout session (e.g. add shipping address).
 */
export async function updateCheckoutSession(
  sessionUrl: string,
  update: OcpSessionUpdate,
): Promise<OcpCheckoutSession> {
  const res = await fetch(sessionUrl, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`OCP updateCheckoutSession failed (${res.status}): ${text}`)
  }
  return (await res.json()) as OcpCheckoutSession
}

/**
 * Complete checkout by submitting payment credentials.
 */
export async function completeCheckout(
  sessionUrl: string,
  credential: OcpDelegatedPaymentCredential,
): Promise<OcpCheckoutSession> {
  const res = await fetch(`${sessionUrl}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credential),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`OCP completeCheckout failed (${res.status}): ${text}`)
  }
  return (await res.json()) as OcpCheckoutSession
}

/**
 * Get the current status of a checkout session.
 */
export async function getCheckoutStatus(
  sessionUrl: string,
): Promise<OcpCheckoutSession> {
  const res = await fetch(sessionUrl, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`OCP getCheckoutStatus failed (${res.status}): ${text}`)
  }
  return (await res.json()) as OcpCheckoutSession
}
