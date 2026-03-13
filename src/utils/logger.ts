import fs from 'node:fs'
import path from 'node:path'
import { AGENTCART_HOME } from '../config/user.js'

const LOGS_DIR = path.join(AGENTCART_HOME, 'logs')

// Cache the dir-creation Promise so we only call mkdir once
let dirReadyPromise: Promise<void> | null = null

function getLogFile(): string {
  const date = new Date().toISOString().slice(0, 10) // YYYY-MM-DD
  return path.join(LOGS_DIR, `${date}.log`)
}

function ensureDir(): Promise<void> {
  if (!dirReadyPromise) {
    dirReadyPromise = fs.promises.mkdir(LOGS_DIR, { recursive: true })
      .catch(err => { console.error('[logger] Failed to create log directory:', err) })
      .then(() => undefined)
  }
  return dirReadyPromise
}

export function logEvent(type: string, data: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), type, data }) + '\n'
  void ensureDir().then(() =>
    fs.promises.appendFile(getLogFile(), line).catch(err =>
      console.error('[logger] Failed to write log:', err)
    )
  )
}
