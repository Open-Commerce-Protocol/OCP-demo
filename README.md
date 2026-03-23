# AgentCart

AI 购物助手 —— 通过自然语言对话，自动完成网上购物全流程。

AgentCart 是一个本地运行的单进程应用，基于 [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk) 驱动 AI Agent，通过 Playwright CDP 控制 Chrome 浏览器完成商品搜索、下单、支付等操作，并支持 OCP（开放商业协议）原生传输。

## 功能特性

- **自然语言购物**：用中文描述你想买什么，Agent 自动完成搜索、选品、下单
- **OCP 协议支持**：自动探测商家是否支持 OCP 原生协议，优先使用结构化 API 交易
- **浏览器自动化**：对不支持 OCP 的商家，通过 Playwright 操控 Chrome 完成全流程
- **支付安全确认**：每次支付前通过 OTP 邮件验证，确保用户明确授权
- **实时状态推送**：WebSocket 实时展示 Agent 操作进度、截图和工具调用
- **域名白名单**：仅允许访问用户配置的域名，防止 Agent 越权
- **Web 设置面板**：在聊天界面直接管理支付信息、域名白名单和邮件配置

## 快速开始

### 前置条件

- Node.js >= 18
- Google Chrome 浏览器
- [Anthropic API Key](https://console.anthropic.com/)

### 安装

```bash
npm install -g @deeplumen/agentcart
```

### 配置

运行交互式配置向导：

```bash
agentcart-setup
```

向导会引导你配置：
- Anthropic API Key
- 邮箱及邮件发送方式（Resend 或 SMTP）
- 支付卡片和地址信息
- 允许访问的域名

配置文件保存在 `~/.agentcart/config.json`。

### 运行

```bash
agentcart
```

启动后自动打开浏览器访问 `http://localhost:3000`，即可开始对话购物。

### 诊断

如果遇到问题，运行诊断工具检查环境：

```bash
agentcart-doctor
```

## 开发

```bash
# 克隆仓库
git clone https://github.com/hwy-deeplumen/agentcart-ai-assistant.git
cd agentcart-ai-assistant
npm install

# 开发运行（需先完成 agentcart-setup 配置）
npm run dev

# 前端热重载（代理 API 到 localhost:3000）
npm run dev:ui

# 构建
npm run build
```

### 构建产物

- `tsc` → `dist/server/`（后端）
- `vite build` → `dist/ui/`（前端）

## 架构

```
用户 → Chat UI (localhost:3000) → POST /chat
                                      ↓
                               agent/loop.ts (Claude Agent SDK)
                                      ↓
                    ┌─────────────────┼─────────────────┐
                    ↓                                   ↓
             OCP 原生传输                          浏览器传输
          (ocp-tools.ts)                      (tools.ts → Playwright CDP)
                    ↓                                   ↓
             商家 OCP API                    Chrome (127.0.0.1:9222)
                    ↓                                   ↓
                    └─────────────────┬─────────────────┘
                                      ↓
                        支付确认：payment/otp.ts + mailer.ts
                        WebSocket 推送 → Chat UI 实时更新
```

### 核心模块

| 模块 | 职责 |
|------|------|
| `src/main.ts` | 进程入口：加载配置 → 启动 Chrome → 启动 Fastify → 打开浏览器 |
| `src/agent/loop.ts` | Claude Agent SDK `query()` 驱动工具循环，事件广播到 WebSocket |
| `src/agent/tools.ts` | 浏览器 MCP 工具：navigate、click、type、snapshot、scroll 等 |
| `src/agent/ocp-tools.ts` | OCP 原生工具：discover、query_products、create_checkout 等 |
| `src/browser/chrome.ts` | 探测/启动 Chrome（CDP 端口 9222） |
| `src/browser/session.ts` | Playwright CDP 连接管理 |
| `src/server/http.ts` | Fastify 路由：`/chat`、`/otp/confirm`、`/ws`、`/config/*` |
| `src/server/ws.ts` | WebSocket 管理与事件广播 |
| `src/payment/otp.ts` | OTP 生成与验证（6 位、5 分钟 TTL） |
| `src/payment/mailer.ts` | OTP 邮件发送（Resend / SMTP） |
| `src/config/user.ts` | 用户配置读写（`~/.agentcart/config.json`） |
| `src/config/whitelist.ts` | 域名白名单校验 |

### OCP 三阶段流程

AgentCart 遵循 OCP（开放商业协议）框架处理每次购物任务：

1. **发现（Discovery）**：调用 `ocp_discover` 探测商家是否支持 OCP 原生协议
2. **意向（Intention）**：搜索商品、展示结果、确认用户选择
3. **成交（Deal）**：填写地址和支付信息、用户确认后完成订单

## 配置说明

`~/.agentcart/config.json` 结构：

```jsonc
{
  "env": { "ANTHROPIC_API_KEY": "sk-ant-..." },
  "email": "you@example.com",
  "email_provider": "resend",       // "resend" 或 "smtp"
  "resend_api_key": "re_...",       // 使用 Resend 时
  "smtp": {                          // 使用 SMTP 时
    "host": "smtp.example.com",
    "port": 587,
    "secure": false,
    "user": "...",
    "pass": "..."
  },
  "allowed_domains": ["amazon.com", "shopify.com"],
  "payment": {
    "card": { /* 卡片信息 */ },
    "address": { /* 地址信息 */ }
  },
  "cdp_port": 9222,                 // Chrome CDP 端口，默认 9222
  "server_port": 3000               // 服务端口，默认 3000
}
```

## 技术栈

- **AI Agent**：[Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk) + Claude Opus 4.6
- **后端**：[Fastify](https://fastify.dev/) + TypeScript
- **前端**：Vanilla TS + [Tailwind CSS](https://tailwindcss.com/) + [Vite](https://vite.dev/)
- **浏览器自动化**：[Playwright](https://playwright.dev/)（CDP 模式）
- **邮件**：[Resend](https://resend.com/) / [Nodemailer](https://nodemailer.com/)
