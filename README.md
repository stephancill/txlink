txlink is a tiny page and API for sharing wallet requests with users.

It supports two first-class flows:

- Direct links with `method`, `chainId`, and URL-encoded `params`.
- Stored requests created through the API, with a status URL agents can poll for the result.

## Deployed

- `https://txlink.stupidtech.net`

## Direct Links

Direct links are the simplest way to ask a user to approve a wallet action. The page shows a copyable result after execution.

Base URL:

```text
https://txlink.stupidtech.net/
```

Required query params:

- `method`: JSON-RPC method (e.g. `eth_sendTransaction`, `personal_sign`, `eth_signTypedData_v4`, `wallet_sign`, `wallet_sendCalls`)
- `chainId`: integer chain id (the app will attempt to switch chains before executing)
- `params`: URL-encoded JSON (either an object or an array)

### personal_sign

```text
https://txlink.stupidtech.net/?method=personal_sign&chainId=1&params=%7B%22message%22%3A%22hello%22%7D
```

Expected result: signature string.

### eth_sendTransaction

```text
https://txlink.stupidtech.net/?method=eth_sendTransaction&chainId=8453&params=%7B%22to%22%3A%220x8d25687829D6b85d9e0020B8c89e3Ca24dE20a89%22%2C%22value%22%3A%220x0%22%7D
```

Expected result: tx hash.

## Stored Request API

Use the stored request API when an agent needs to retrieve the result automatically by polling.

### Create a request

```http
POST https://txlink.stupidtech.net/api/requests
content-type: application/json
```

```json
{
  "address": "0x0000000000000000000000000000000000000000",
  "method": "eth_sendTransaction",
  "chainId": 1,
  "params": {
    "to": "0x4c5Ce72478D6Ce160cb31Dd25fe6a15DC269592D",
    "data": "0xd09de08a"
  }
}
```

Response:

```json
{
  "id": "tx_...",
  "url": "https://txlink.stupidtech.net/?id=tx_...&token=...",
  "statusUrl": "https://txlink.stupidtech.net/api/requests/tx_...",
  "expiresAt": "..."
}
```

Send `url` to the user. The `token` in that URL is private and lets the frontend write the wallet result back to the stored request.

#### QR code of the approval link

Pass `?qr=true` (or `?qr=svg`) to also return a `qr` SVG data URI encoding the approval `url`, so it can be rendered as a QR code:

```http
POST https://txlink.stupidtech.net/api/requests?qr=true
```

```json
{
  "id": "tx_...",
  "url": "https://txlink.stupidtech.net/?id=tx_...&token=...",
  "statusUrl": "https://txlink.stupidtech.net/api/requests/tx_...",
  "expiresAt": "...",
  "qr": "data:image/svg+xml;base64,...",
  "qrFormat": "svg"
}
```

- `qr=true` or `qr=svg` (or any invalid value) → `qr` is an SVG data URI (`qrFormat: "svg"`).
- `qr=unicode` → `qr` is a terminal-scannable half-block string (`qrFormat: "unicode"`):

### Poll for the result

```http
GET https://txlink.stupidtech.net/api/requests/tx_...
```

Pending response:

```json
{
  "id": "tx_...",
  "address": "0x...",
  "method": "eth_sendTransaction",
  "chainId": 1,
  "params": {},
  "status": "pending",
  "createdAt": "...",
  "updatedAt": "...",
  "completedAt": null,
  "expiresAt": "..."
}
```

Completed response:

```json
{
  "id": "tx_...",
  "status": "completed",
  "completedBy": "0x...",
  "resultType": "string",
  "result": "0x..."
}
```

`completedBy` is the connected wallet account that executed the request (present on completed and failed responses).

Failed response:

```json
{
  "id": "tx_...",
  "status": "failed",
  "error": "User rejected the request."
}
```

Records expire after 7 days.

## Params Format

- If `params` is a JSON array, it is treated as the exact JSON-RPC `params` array. The one exception: for `eth_sendTransaction` the app fills a missing `from` in the first element from the connected wallet.
- If `params` is a JSON object, the app maps common method shapes and fills `from` from the connected wallet when possible.
- For `eth_sendTransaction`, use `{ to, data?, value? }`; `from` may be omitted.
- `eth_sendTransaction` and `wallet_sendCalls` requests are simulated with `eth_simulateV1` once the sender is known (from `params` or the connected wallet). The page shows each call's status, gas used, revert reason, and the sender's ETH and token balance changes before the user opens the request.
- For `personal_sign`, use `{ message }` or `{ data }`; `address` may be omitted.
- For `eth_signTypedData_v4`, use `{ typedData }` or `{ data }`; `address` may be omitted.
- For `wallet_sendCalls`, use `{ calls: [{ to, data, value? }, ...] }`; `from` may be omitted. For account substitution, put `0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (all `a`'s) wherever the connected account's address belongs — the top-level `from`, a call `to`, or an ABI-encoded address inside call `data` — and the app replaces every occurrence with the connected account's address. This lets an agent prepare contract calls before the user's address is known.
- For `wallet_sign`, use `{ version: "1.0", request: { type, data } }` (e.g. `type: "0x45"` for personal-sign messages, `type: "0x01"` for typed data); `address` and `capabilities` may be omitted. For account substitution, set any address field to `0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (all `a`'s) and the app replaces the occurrence with the connected account's address. If the wallet doesn't implement `wallet_sign` (ERC-7871), the app falls back to the equivalent classic method signed by the connected account: `personal_sign` for `0x45` or `eth_signTypedData_v4` for `0x01`, and wraps the returned signature plus the signed message as `{ signature, message, account }`.

## Local Dev

```bash
bun install
bun run dev
```

## Build

```bash
bunx oxfmt --write "src/App.tsx" "src/wagmi.ts" "src/worker.ts" "vite.config.ts"
bun run build
```

## D1 Setup

Create the production database, set `database_id` in `wrangler.jsonc`, then apply migrations:

```bash
wrangler d1 create txlink
wrangler d1 migrations apply txlink --remote
```

## Deploy

Deployment uses Cloudflare Workers Static Assets via `wrangler.jsonc`.

```bash
source "$HOME/.nvm/nvm.sh" && nvm use 22
bun run deploy
```

Expected custom domain route:

```text
txlink.stupidtech.net (custom domain)
```

## Agent Skill

See `skills/txlink/SKILL.md` for the source agent-facing usage guide.

The same file is hosted at:

```text
https://txlink.stupidtech.net/SKILL.md
```

`public/SKILL.md` is a symlink to `skills/txlink/SKILL.md` so the hosted copy stays in sync.
