export class ChromeNotFoundError extends Error {
  name = 'ChromeNotFoundError'
  constructor(message = 'Chrome not found. Please install Chrome or start it with --remote-debugging-port=9222') {
    super(message)
  }
}

export class ApiKeyMissingError extends Error {
  name = 'ApiKeyMissingError'
  constructor(message = 'Anthropic API key not configured. Run: agentcart setup') {
    super(message)
  }
}

export class EmailConfigMissingError extends Error {
  name = 'EmailConfigMissingError'
  constructor(message = 'Email not configured. Run: agentcart setup') {
    super(message)
  }
}
