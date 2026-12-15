# Nexus Proxy Server

CORS proxy for Nexus Avatar AI providers (OpenAI, Claude, Watsonx).

## Quick Start

```bash
cd nexus-proxy
npm install
npm start
```

Server runs on http://localhost:3001

## Environment Variables

- `PORT=3001` - Server port (default: 3001, avoids conflict with frontend)
- `HOST=127.0.0.1` - Bind address (loopback only by default; do not expose
  publicly without separate access controls)
- `NEXUS_ALLOWED_ORIGINS=https://yourdomain.com` - Optional comma-separated list
  of exact allowed browser origins. If unset, browser CORS requests are denied;
  same-origin browser requests need no CORS, and requests without an Origin
  header (native clients) are allowed.

## Supported Providers

- ✅ OpenAI (api.openai.com)
- ✅ Anthropic Claude (api.anthropic.com)
- ✅ IBM Watsonx (iam.cloud.ibm.com, \*.ml.cloud.ibm.com)

## API

### Health Check

```
GET /health
```

### Proxy Request

```
POST /proxy
Content-Type: application/json

{
  "url": "https://api.openai.com/v1/chat/completions",
  "method": "POST",
  "headers": {
    "Authorization": "Bearer sk-...",
    "Content-Type": "application/json"
  },
  "body": { "model": "gpt-4", "messages": [...] }
}
```

## Security

- Allowlist-based: Only configured AI provider URLs are proxied
- CORS protection: Frontend origins can be restricted via env
- No open relay: Blocks arbitrary URL proxying
- Local-network targets: Only valid private/loopback IPv4 literals are accepted;
  lookalike DNS hostnames are rejected
- Network exposure: Binds to 127.0.0.1 by default. Setting HOST to a LAN/public
  interface is an explicit operator risk and requires firewall/authentication
  controls

## Production Deployment

For production, set specific allowed origins:

```bash
NEXUS_ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com npm start
```
