# AgentCart

AI Shopping Assistant — complete online shopping workflows through natural language conversation.

AgentCart is a locally-run single-process application powered by the [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk). It drives an AI Agent that controls Chrome via Playwright CDP to perform product search, ordering, payment, and more. It also supports native OCP (Open Commerce Protocol) transport.

## Features

- **Natural Language Shopping**: Describe what you want to buy, and the Agent automatically searches, selects, and places orders
- **OCP Protocol Support**: Automatically detects whether a merchant supports the OCP native protocol, preferring structured API transactions
- **Browser Automation**: For merchants without OCP support, uses Playwright to control Chrome for the full shopping flow
- **Secure Payment Confirmation**: OTP email verification before every payment, ensuring explicit user authorization
- **Real-time Status Updates**: WebSocket live display of Agent progress, screenshots, and tool invocations
- **Domain Whitelist**: Only allows access to user-configured domains, preventing unauthorized Agent navigation
- **Web Settings Panel**: Manage payment info, domain whitelist, and email configuration directly from the chat interface

## Quick Start

### Prerequisites

- Node.js >= 18
- Google Chrome browser
- [Anthropic API Key](https://console.anthropic.com/)

### Installation

```bash
npm install -g @deeplumen/agentcart
```

### Configuration

Run the interactive setup wizard:

```bash
agentcart-setup
```

The wizard will guide you through configuring:
- Anthropic API Key
- Email address and sending method (Resend or SMTP)
- Payment card and address information
- Allowed domains

Configuration is saved to `~/.agentcart/config.json`.

### Running

```bash
agentcart
```

After launch, a browser automatically opens to `http://localhost:3000`, where you can start shopping via conversation.

### Diagnostics

If you encounter issues, run the diagnostic tool to check your environment:

```bash
agentcart-doctor
```

## Development

```bash
# Clone the repository
git clone https://github.com/hwy-deeplumen/agentcart-ai-assistant.git
cd agentcart-ai-assistant
npm install

# Development run (requires agentcart-setup configuration first)
npm run dev

# Frontend hot reload (proxies API to localhost:3000)
npm run dev:ui

# Build
npm run build
```

### Build Output

- `tsc` → `dist/server/` (backend)
- `vite build` → `dist/ui/` (frontend)

## Architecture

```
User → Chat UI (localhost:3000) → POST /chat
                                      ↓
                               agent/loop.ts (Claude Agent SDK)
                                      ↓
                    ┌─────────────────┼─────────────────┐
                    ↓                                   ↓
             OCP Native Transport                Browser Transport
          (ocp-tools.ts)                      (tools.ts → Playwright CDP)
                    ↓                                   ↓
             Merchant OCP API                Chrome (127.0.0.1:9222)
                    ↓                                   ↓
                    └─────────────────┬─────────────────┘
                                      ↓
                        Payment Confirmation: payment/otp.ts + mailer.ts
                        WebSocket Push → Chat UI Real-time Updates
```

### Core Modules

| Module | Responsibility |
|--------|---------------|
| `src/main.ts` | Entry point: load config → launch Chrome → start Fastify → open browser |
| `src/agent/loop.ts` | Claude Agent SDK `query()` drives the tool loop, broadcasting events to WebSocket |
| `src/agent/tools.ts` | Browser MCP tools: navigate, click, type, snapshot, scroll, etc. |
| `src/agent/ocp-tools.ts` | OCP native tools: discover, query_products, create_checkout, etc. |
| `src/browser/chrome.ts` | Detect/launch Chrome (CDP port 9222) |
| `src/browser/session.ts` | Playwright CDP connection management |
| `src/server/http.ts` | Fastify routes: `/chat`, `/otp/confirm`, `/ws`, `/config/*` |
| `src/server/ws.ts` | WebSocket management and event broadcasting |
| `src/payment/otp.ts` | OTP generation and verification (6-digit, 5-minute TTL) |
| `src/payment/mailer.ts` | OTP email delivery (Resend / SMTP) |
| `src/config/user.ts` | User configuration read/write (`~/.agentcart/config.json`) |
| `src/config/whitelist.ts` | Domain whitelist validation |

### OCP Three-Phase Flow

AgentCart follows the OCP (Open Commerce Protocol) framework for each shopping task:

1. **Discovery**: Calls `ocp_discover` to detect whether a merchant supports the OCP native protocol
2. **Intention**: Searches for products, displays results, and confirms user selection
3. **Deal**: Fills in address and payment information, completes the order after user confirmation

## Configuration

`~/.agentcart/config.json` structure:

```jsonc
{
  "env": { "ANTHROPIC_API_KEY": "sk-ant-..." },
  "email": "you@example.com",
  "email_provider": "resend",       // "resend" or "smtp"
  "resend_api_key": "re_...",       // When using Resend
  "smtp": {                          // When using SMTP
    "host": "smtp.example.com",
    "port": 587,
    "secure": false,
    "user": "...",
    "pass": "..."
  },
  "allowed_domains": ["amazon.com", "shopify.com"],
  "payment": {
    "card": { /* Card information */ },
    "address": { /* Address information */ }
  },
  "cdp_port": 9222,                 // Chrome CDP port, default 9222
  "server_port": 3000               // Server port, default 3000
}
```

## Tech Stack

- **AI Agent**: [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk) + Claude Opus 4.6
- **Backend**: [Fastify](https://fastify.dev/) + TypeScript
- **Frontend**: Vanilla TS + [Tailwind CSS](https://tailwindcss.com/) + [Vite](https://vite.dev/)
- **Browser Automation**: [Playwright](https://playwright.dev/) (CDP mode)
- **Email**: [Resend](https://resend.com/) / [Nodemailer](https://nodemailer.com/)
