# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# 构建（tsc 编译后端 + vite 构建前端）
npm run build

# 开发运行（tsx 直接运行 TS，需先配置 ~/.agentcart/config.json）
npm run dev

# 前端热重载开发服务器（代理到 localhost:3000）
npm run dev:ui

# 验证构建产物
node dist/server/main.js
```

构建产物布局：
- `tsc` → `dist/server/`（后端，`tsconfig.json` 的 `outDir`）
- `vite build` → `dist/ui/`（前端，`vite.config.ts` 的 `build.outDir`）

## 架构概览

**单进程本地应用**，面向单用户本机运行，可 `npm install -g` 全局安装，bin 入口为 `dist/server/main.js`。

### 数据流

```
用户 → Chat UI (localhost:3000) → POST /chat
                                      ↓
                               agent/loop.ts (Claude Agent SDK query())
                                      ↓ MCP 工具调用
                               agent/tools.ts (browserMcpServer)
                                      ↓ Playwright CDP
                               browser/session.ts → Chrome (127.0.0.1:9222)
                                      ↓
                        支付确认时：payment/otp.ts + payment/mailer.ts
                        WS 推送事件 → Chat UI 实时更新
```

### 关键模块

| 路径 | 职责 |
|------|------|
| `src/main.ts` | 进程入口：加载配置 → ensureChrome → 启动 Fastify → 打开浏览器 |
| `src/agent/loop.ts` | 调用 `@anthropic-ai/claude-agent-sdk` 的 `query()` 驱动工具循环，将事件广播到 WebSocket |
| `src/agent/tools.ts` | 用 `createSdkMcpServer()` + `tool()` 注册 MCP 工具（navigate/click/type/snapshot/request_payment_confirmation） |
| `src/browser/chrome.ts` | 探测 9222 端口 → 已可达直接复用 → 否则查找本机 Chrome 路径并 spawn 启动 |
| `src/browser/session.ts` | Playwright CDP 连接缓存（3 次重试），`getPage()` 始终返回第一个 Page |
| `src/server/http.ts` | Fastify 实例：伺服 `dist/ui/`、路由 `/chat`、`/otp/confirm`、`/ws` |
| `src/server/ws.ts` | 单连接 WebSocket 管理（`activeSocket`），`broadcast(type, data)` 向前端推送事件 |
| `src/payment/otp.ts` | 内存 Map 存储 OTP（6 位、5 分钟 TTL、最多 3 次错误），`registerOtpWaiter` 挂起 Agent 等待确认 |
| `src/payment/mailer.ts` | 发送 OTP 邮件，支持 Resend 或 Nodemailer/SMTP |
| `src/config/user.ts` | 读写 `~/.agentcart/config.json`，`AGENTCART_HOME` 常量供全局引用 |
| `src/config/whitelist.ts` | `isUrlAllowed(url)`：从 config 动态读取 `allowed_domains`，内置允许 localhost/127.0.0.1 |
| `src/errors.ts` | 自定义错误类型：`ChromeNotFoundError`、`ApiKeyMissingError`、`EmailConfigMissingError` |

### Claude Agent SDK 用法

```typescript
// loop.ts 中的正确调用方式
for await (const event of query({
  prompt: task,
  options: {
    model: 'claude-opus-4-6',
    systemPrompt: SYSTEM_PROMPT,
    tools: [],                    // 禁用内置工具
    allowedTools: ['mcp__browser__navigate', ...],  // 允许 MCP 工具
    mcpServers: { browser: browserMcpServer },
    env: { ANTHROPIC_API_KEY: '...' },
    persistSession: false,
    maxTurns: 50,
  },
}))
```

- `query()` 接收 `{ prompt, options }` — **不是** `{ model, system, messages, tools }`
- 自定义工具通过 `createSdkMcpServer()` + `tool()` 注册为 MCP server
- `allowedTools` 格式：`mcp__serverName__toolName`

### WebSocket 事件协议

服务端 → 前端的 JSON 事件：

| `type` | 触发时机 |
|--------|---------|
| `connected` | WS 握手成功 |
| `agent_message` | Agent 文本输出 |
| `tool_use` | Agent 调用工具 |
| `agent_done` | Agent 循环结束 |
| `agent_error` | Agent 异常 |
| `payment_hold` | 触发 OTP 确认，附带 `order_summary` 和 `amount` |
| `payment_result` | OTP 验证结果，附带 `ok: boolean` |

### 配置文件（`~/.agentcart/config.json`）

```typescript
type AgentCartConfig = {
  anthropic_api_key: string
  email: string
  email_provider: 'resend' | 'smtp'
  resend_api_key?: string
  smtp?: { host, port, secure, user, pass }
  allowed_domains?: string[]   // Agent 可访问的域名白名单
  cdp_port?: number            // 默认 9222
  server_port?: number         // 默认 3000
}
```

### TypeScript 配置要点

- `"module": "NodeNext"` + `"moduleResolution": "NodeNext"`：导入时必须带 `.js` 扩展名（即使源文件是 `.ts`）
- `tsconfig.json` 的 `include` 只包含 `src/`，`ui-src/` 由 Vite 独立处理
- 前端开发时（`npm run dev:ui`）Vite 代理 `/chat`、`/otp`、`/ws` 到 `localhost:3000`

### WebSocket 类型注意

`@fastify/websocket` 路由处理函数接收 `SocketStream`（不是 `WebSocket`），实际 socket 通过 `connection.socket` 访问；广播等处使用 `import type WebSocket from 'ws'` 类型。
