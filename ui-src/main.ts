import './style.css'

// ---- DOM refs ----
const messagesEl = document.getElementById('messages')!
const taskInput = document.getElementById('task-input') as HTMLInputElement
const sendBtn = document.getElementById('send-btn') as HTMLButtonElement
const newChatBtn = document.getElementById('new-chat-btn') as HTMLButtonElement
const settingsBtn = document.getElementById('settings-btn') as HTMLButtonElement
const wsStatusEl = document.getElementById('ws-status')!
const agentStatusEl = document.getElementById('agent-status')!
const cancelBtn = document.getElementById('cancel-btn') as HTMLButtonElement

const settingsCard = document.getElementById('settings-card')!
const settingsSaveBtn = document.getElementById('settings-save-btn') as HTMLButtonElement
const settingsCloseBtn = document.getElementById('settings-close-btn') as HTMLButtonElement
const settingsMsg = document.getElementById('settings-msg')!

// Payment fields
const cardNumber = document.getElementById('card-number') as HTMLInputElement
const cardExpiry = document.getElementById('card-expiry') as HTMLInputElement
const cardCvv = document.getElementById('card-cvv') as HTMLInputElement
const cardName = document.getElementById('card-name') as HTMLInputElement
const addrFirstName = document.getElementById('addr-first-name') as HTMLInputElement
const addrLastName = document.getElementById('addr-last-name') as HTMLInputElement
const addrStreet = document.getElementById('addr-street') as HTMLInputElement
const addrCity = document.getElementById('addr-city') as HTMLInputElement
const addrState = document.getElementById('addr-state') as HTMLInputElement
const addrZip = document.getElementById('addr-zip') as HTMLInputElement
const addrCountry = document.getElementById('addr-country') as HTMLInputElement
const addrPhone = document.getElementById('addr-phone') as HTMLInputElement

// Domains fields
const domainsInput = document.getElementById('domains-input') as HTMLTextAreaElement

// Email fields
const emailAddress = document.getElementById('email-address') as HTMLInputElement
const emailProvider = document.getElementById('email-provider') as HTMLSelectElement
const resendApiKey = document.getElementById('resend-api-key') as HTMLInputElement
const resendFields = document.getElementById('resend-fields')!
const smtpFields = document.getElementById('smtp-fields')!
const smtpHost = document.getElementById('smtp-host') as HTMLInputElement
const smtpPort = document.getElementById('smtp-port') as HTMLInputElement
const smtpSecure = document.getElementById('smtp-secure') as HTMLInputElement
const smtpUser = document.getElementById('smtp-user') as HTMLInputElement
const smtpPass = document.getElementById('smtp-pass') as HTMLInputElement

const otpCard = document.getElementById('otp-card')!
const otpInput = document.getElementById('otp-input') as HTMLInputElement
const otpOrderSummary = document.getElementById('otp-order-summary')!
const otpConfirmBtn = document.getElementById('otp-confirm-btn') as HTMLButtonElement
const otpCancelBtn = document.getElementById('otp-cancel-btn') as HTMLButtonElement
const otpError = document.getElementById('otp-error')!

// ---- State ----
let agentRunning = false
let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let activeTab: 'payment' | 'domains' | 'email' = 'payment'

// ---- Messages ----
function appendMsg(content: string, cls: string) {
  const div = document.createElement('div')
  div.className = cls
  div.textContent = content
  messagesEl.appendChild(div)
  messagesEl.scrollTop = messagesEl.scrollHeight
}

function appendSystem(msg: string) { appendMsg(msg, 'msg-system') }
function appendUser(msg: string) { appendMsg(msg, 'msg-user') }
function appendAssistant(msg: string) { appendMsg(msg, 'msg-assistant') }
function appendTool(msg: string) { appendMsg(msg, 'msg-tool') }
function appendError(msg: string) { appendMsg(msg, 'msg-error') }

function appendScreenshot(dataUrl: string) {
  const wrapper = document.createElement('div')
  wrapper.className = 'msg-tool'
  const img = document.createElement('img')
  img.src = dataUrl
  img.alt = 'Screenshot'
  img.className = 'max-w-full rounded mt-1 border border-gray-700'
  img.style.maxHeight = '400px'
  wrapper.appendChild(img)
  messagesEl.appendChild(wrapper)
  messagesEl.scrollTop = messagesEl.scrollHeight
}

// ---- Agent status ----
function setAgentRunning(running: boolean) {
  agentRunning = running
  agentStatusEl.classList.toggle('hidden', !running)
  sendBtn.disabled = running
  taskInput.disabled = running
  newChatBtn.disabled = running
}

// ---- WS status ----
function setWsStatus(connected: boolean) {
  wsStatusEl.textContent = connected ? '● Connected' : '● Disconnected'
  wsStatusEl.className = `text-xs px-2 py-1 rounded ${connected ? 'bg-green-900 text-green-400' : 'bg-gray-800 text-gray-500'}`
}

// ---- WebSocket ----
function connectWs() {
  if (ws && ws.readyState === WebSocket.OPEN) return

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  ws = new WebSocket(`${protocol}//${location.host}/ws`)

  ws.onopen = () => {
    setWsStatus(true)
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  }

  ws.onclose = () => {
    setWsStatus(false)
    ws = null
    reconnectTimer = setTimeout(connectWs, 3000)
  }

  ws.onerror = () => {
    ws?.close()
  }

  ws.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data as string) as Record<string, unknown>
      handleServerMessage(msg)
    } catch {
      console.warn('Failed to parse WS message', evt.data)
    }
  }
}

// ---- Handle server events ----
function handleServerMessage(msg: Record<string, unknown>) {
  const type = msg.type as string

  if (type === 'connected') {
    appendSystem('WebSocket connected')
    return
  }

  if (type === 'agent_message') {
    const content = msg.content as string
    if (content) appendAssistant(content)
    return
  }

  if (type === 'tool_use') {
    const name = msg.name as string
    const input = msg.input as Record<string, unknown>
    const inputStr = Object.entries(input ?? {})
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(', ')
    appendTool(`⚙ ${name}(${inputStr})`)
    return
  }

  if (type === 'screenshot') {
    const dataUrl = msg.dataUrl as string
    if (dataUrl) appendScreenshot(dataUrl)
    return
  }

  if (type === 'agent_done') {
    setAgentRunning(false)
    appendSystem('Agent finished')
    return
  }

  if (type === 'agent_error') {
    setAgentRunning(false)
    appendError(`Agent error: ${msg.message ?? 'Unknown error'}`)
    return
  }

  if (type === 'payment_hold') {
    showOtpCard(
      msg.order_summary as string,
      msg.amount as string
    )
    return
  }

  if (type === 'payment_result') {
    hideOtpCard()
    const ok = msg.ok as boolean
    appendSystem(ok ? '✓ Payment confirmed' : '✗ Payment cancelled')
    return
  }
}

// ---- OTP card ----
function showOtpCard(orderSummary: string, amount: string) {
  otpOrderSummary.innerHTML = `
    <div><span class="text-gray-500">Order: </span>${escapeHtml(orderSummary)}</div>
    <div><span class="text-gray-500">Amount: </span><span class="text-yellow-400 font-bold">${escapeHtml(amount)}</span></div>
  `
  otpInput.value = ''
  otpError.classList.add('hidden')
  otpCard.classList.remove('hidden')
  otpInput.focus()
}

function hideOtpCard() {
  otpCard.classList.add('hidden')
  otpInput.value = ''
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

otpConfirmBtn.addEventListener('click', async () => {
  const code = otpInput.value.trim()
  if (!/^\d{6}$/.test(code)) {
    otpError.textContent = 'Please enter a 6-digit verification code'
    otpError.classList.remove('hidden')
    return
  }
  otpError.classList.add('hidden')
  otpConfirmBtn.disabled = true
  otpConfirmBtn.textContent = 'Confirming...'

  try {
    const res = await fetch('/otp/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const data = await res.json() as { ok: boolean; error?: string }
    if (data.ok) {
      hideOtpCard()
    } else {
      otpError.textContent = data.error ?? 'Invalid verification code'
      otpError.classList.remove('hidden')
    }
  } catch {
    otpError.textContent = 'Network error, please try again'
    otpError.classList.remove('hidden')
  } finally {
    otpConfirmBtn.disabled = false
    otpConfirmBtn.textContent = 'Confirm Payment'
  }
})

otpCancelBtn.addEventListener('click', async () => {
  hideOtpCard()
  await fetch('/otp/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'cancel' }),
  }).catch(() => {})
})

// ---- Cancel agent ----
cancelBtn.addEventListener('click', async () => {
  try {
    await fetch('/chat/reset', { method: 'POST' })
  } catch {
    // ignore
  }
  setAgentRunning(false)
  appendSystem('Agent cancelled')
})

// ---- Send task ----
async function sendTask() {
  const task = taskInput.value.trim()
  if (!task || agentRunning) return

  appendUser(task)
  taskInput.value = ''
  setAgentRunning(true)

  try {
    const res = await fetch('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task }),
    })
    if (!res.ok) {
      const data = await res.json() as { error?: string }
      appendError(`Send failed: ${data.error ?? res.statusText}`)
      setAgentRunning(false)
    }
  } catch (err) {
    appendError(`Network error: ${String(err)}`)
    setAgentRunning(false)
  }
}

sendBtn.addEventListener('click', sendTask)
taskInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    sendTask()
  }
})

newChatBtn.addEventListener('click', async () => {
  try {
    await fetch('/chat/reset', { method: 'POST' })
  } catch {
    // ignore network errors
  }
  messagesEl.innerHTML = ''
  appendSystem('New conversation started')
})

// ---- Settings tabs ----
function switchTab(tab: 'payment' | 'domains' | 'email') {
  activeTab = tab
  for (const t of ['payment', 'domains', 'email'] as const) {
    const btn = document.getElementById(`tab-${t}`)!
    const panel = document.getElementById(`tab-panel-${t}`)!
    if (t === tab) {
      btn.classList.add('border-green-500', 'text-green-400')
      btn.classList.remove('border-transparent', 'text-gray-500')
      panel.classList.remove('hidden')
    } else {
      btn.classList.remove('border-green-500', 'text-green-400')
      btn.classList.add('border-transparent', 'text-gray-500')
      panel.classList.add('hidden')
    }
  }
}

document.getElementById('tab-payment')!.addEventListener('click', () => switchTab('payment'))
document.getElementById('tab-domains')!.addEventListener('click', () => switchTab('domains'))
document.getElementById('tab-email')!.addEventListener('click', () => switchTab('email'))

// Email provider toggle
emailProvider.addEventListener('change', () => {
  if (emailProvider.value === 'smtp') {
    resendFields.classList.add('hidden')
    smtpFields.classList.remove('hidden')
  } else {
    resendFields.classList.remove('hidden')
    smtpFields.classList.add('hidden')
  }
})

// ---- Settings modal ----
type PaymentData = {
  card?: { number?: string; expiry?: string; cvv?: string; name?: string }
  address?: { first_name?: string; last_name?: string; street?: string; city?: string; state?: string; zip?: string; country?: string; phone?: string }
}

async function loadSettingsData() {
  // Load payment
  try {
    const res = await fetch('/config/payment')
    const data = await res.json() as { payment: PaymentData }
    const { card, address } = data.payment ?? {}
    cardNumber.value = card?.number ?? ''
    cardExpiry.value = card?.expiry ?? ''
    cardCvv.value = card?.cvv ?? ''
    cardName.value = card?.name ?? ''
    addrFirstName.value = address?.first_name ?? ''
    addrLastName.value = address?.last_name ?? ''
    addrStreet.value = address?.street ?? ''
    addrCity.value = address?.city ?? ''
    addrState.value = address?.state ?? ''
    addrZip.value = address?.zip ?? ''
    addrCountry.value = address?.country ?? ''
    addrPhone.value = address?.phone ?? ''
  } catch { /* ignore */ }

  // Load domains
  try {
    const res = await fetch('/config/domains')
    const data = await res.json() as { allowed_domains: string[] }
    domainsInput.value = (data.allowed_domains ?? []).join('\n')
  } catch { /* ignore */ }

  // Load email
  try {
    const res = await fetch('/config/email')
    const data = await res.json() as { email: string; email_provider: string; resend_api_key?: string; smtp?: Record<string, unknown> }
    emailAddress.value = data.email ?? ''
    emailProvider.value = data.email_provider ?? 'resend'
    resendApiKey.value = data.resend_api_key ?? ''
    const smtp = data.smtp as { host?: string; port?: number; secure?: boolean; user?: string; pass?: string } | undefined
    smtpHost.value = smtp?.host ?? ''
    smtpPort.value = smtp?.port !== undefined ? String(smtp.port) : ''
    smtpSecure.checked = smtp?.secure ?? false
    smtpUser.value = smtp?.user ?? ''
    smtpPass.value = smtp?.pass ?? ''
    // Toggle SMTP/Resend visibility
    if (data.email_provider === 'smtp') {
      resendFields.classList.add('hidden')
      smtpFields.classList.remove('hidden')
    } else {
      resendFields.classList.remove('hidden')
      smtpFields.classList.add('hidden')
    }
  } catch { /* ignore */ }
}

settingsBtn.addEventListener('click', async () => {
  settingsMsg.classList.add('hidden')
  switchTab('payment')
  await loadSettingsData()
  settingsCard.classList.remove('hidden')
})

settingsSaveBtn.addEventListener('click', async () => {
  settingsSaveBtn.disabled = true
  settingsSaveBtn.textContent = 'Saving...'
  settingsMsg.classList.add('hidden')

  try {
    if (activeTab === 'payment') {
      await fetch('/config/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payment: {
            card: {
              number: cardNumber.value.trim(),
              expiry: cardExpiry.value.trim(),
              cvv: cardCvv.value.trim(),
              name: cardName.value.trim(),
            },
            address: {
              first_name: addrFirstName.value.trim(),
              last_name: addrLastName.value.trim(),
              street: addrStreet.value.trim(),
              city: addrCity.value.trim(),
              state: addrState.value.trim(),
              zip: addrZip.value.trim(),
              country: addrCountry.value.trim(),
              phone: addrPhone.value.trim(),
            },
          },
        }),
      })
    } else if (activeTab === 'domains') {
      const domains = domainsInput.value.split('\n').map(s => s.trim()).filter(Boolean)
      await fetch('/config/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowed_domains: domains }),
      })
    } else if (activeTab === 'email') {
      const body: Record<string, unknown> = {
        email: emailAddress.value.trim(),
        email_provider: emailProvider.value,
      }
      if (emailProvider.value === 'resend') {
        body.resend_api_key = resendApiKey.value.trim()
      } else {
        body.smtp = {
          host: smtpHost.value.trim(),
          port: parseInt(smtpPort.value, 10) || 587,
          secure: smtpSecure.checked,
          user: smtpUser.value.trim(),
          pass: smtpPass.value.trim(),
        }
      }
      await fetch('/config/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    }
    settingsMsg.textContent = 'Saved'
    settingsMsg.className = 'text-green-400 text-xs'
    settingsMsg.classList.remove('hidden')
  } catch {
    settingsMsg.textContent = 'Save failed, please try again'
    settingsMsg.className = 'text-red-400 text-xs'
    settingsMsg.classList.remove('hidden')
  } finally {
    settingsSaveBtn.disabled = false
    settingsSaveBtn.textContent = 'Save'
  }
})

settingsCloseBtn.addEventListener('click', () => settingsCard.classList.add('hidden'))

// ---- Init ----
connectWs()
taskInput.focus()
