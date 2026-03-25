type OtpEntry = {
  code: string
  expiresAt: number
  attempts: number
  resolve: (result: string) => void
  reject: (err: Error) => void
}

const pending = new Map<'current', OtpEntry>()

export function generateOtp(): string {
  // Clear any existing OTP first
  const old = pending.get('current')
  if (old) {
    old.reject(new Error('OTP replaced by new request'))
    pending.delete('current')
  }

  const code = String(Math.floor(100000 + Math.random() * 900000))
  // Placeholder entry; resolve/reject will be set by registerOtpWaiter
  pending.set('current', {
    code,
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
    resolve: () => {},
    reject: () => {},
  })
  return code
}

export function registerOtpWaiter(
  resolve: (result: string) => void,
  reject: (err: Error) => void,
): void {
  const entry = pending.get('current')
  if (!entry) {
    reject(new Error('No OTP pending'))
    return
  }
  entry.resolve = resolve
  entry.reject = reject
}

export function verifyOtp(code: string): boolean {
  if (code === 'cancel') {
    cancelOtp()
    return false
  }

  const entry = pending.get('current')
  if (!entry) return false

  if (Date.now() > entry.expiresAt) {
    entry.reject(new Error('OTP expired'))
    pending.delete('current')
    return false
  }

  if (entry.code === code) {
    pending.delete('current')
    entry.resolve(code)
    return true
  }

  entry.attempts++
  if (entry.attempts >= 3) {
    pending.delete('current')
    entry.reject(new Error('Too many incorrect OTP attempts'))
  }
  return false
}

export function cancelOtp(): void {
  const entry = pending.get('current')
  if (entry) {
    pending.delete('current')
    entry.reject(new Error('Payment cancelled by user'))
  }
}

export function isOtpPending(): boolean {
  const entry = pending.get('current')
  if (!entry) return false
  if (Date.now() > entry.expiresAt) {
    pending.delete('current')
    return false
  }
  return true
}
