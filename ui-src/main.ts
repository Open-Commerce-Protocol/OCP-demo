import './style.css'

// ---- DOM refs ----
const messagesEl = document.getElementById('messages')!
const taskInput = document.getElementById('task-input') as HTMLInputElement
const sendBtn = document.getElementById('send-btn') as HTMLButtonElement
const newChatBtn = document.getElementById('new-chat-btn') as HTMLButtonElement
const wsStatusEl = document.getElementById('ws-status')!
const agentStatusEl = document.getElementById('agent-status')!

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
  wsStatusEl.textContent = connected ? '● 已连接' : '● 未连接'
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
    appendSystem('WebSocket 已连接')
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

  if (type === 'agent_done') {
    setAgentRunning(false)
    appendSystem('Agent 完成')
    return
  }

  if (type === 'agent_error') {
    setAgentRunning(false)
    appendError(`Agent 错误: ${msg.message ?? '未知错误'}`)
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
    appendSystem(ok ? '✓ 支付已确认' : '✗ 支付已取消')
    return
  }
}

// ---- OTP card ----
function showOtpCard(orderSummary: string, amount: string) {
  otpOrderSummary.innerHTML = `
    <div><span class="text-gray-500">订单：</span>${escapeHtml(orderSummary)}</div>
    <div><span class="text-gray-500">金额：</span><span class="text-yellow-400 font-bold">${escapeHtml(amount)}</span></div>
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
    otpError.textContent = '请输入 6 位数字验证码'
    otpError.classList.remove('hidden')
    return
  }
  otpError.classList.add('hidden')
  otpConfirmBtn.disabled = true
  otpConfirmBtn.textContent = '确认中...'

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
      otpError.textContent = data.error ?? '验证码错误'
      otpError.classList.remove('hidden')
    }
  } catch {
    otpError.textContent = '网络错误，请重试'
    otpError.classList.remove('hidden')
  } finally {
    otpConfirmBtn.disabled = false
    otpConfirmBtn.textContent = '确认支付'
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
      appendError(`发送失败: ${data.error ?? res.statusText}`)
      setAgentRunning(false)
    }
  } catch (err) {
    appendError(`网络错误: ${String(err)}`)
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
  appendSystem('已开始新对话')
})

// ---- Init ----
connectWs()
taskInput.focus()
