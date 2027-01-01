# asia-content-compliance-mcp

[![CI](https://github.com/brantfei008-ctrl/asia-content-compliance-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/brantfei008-ctrl/asia-content-compliance-mcp/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/asia-content-compliance-mcp)](https://www.npmjs.com/package/asia-content-compliance-mcp)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

MCP server that checks content against Chinese social-platform rules — 小红书 / 抖音 / B站 — and returns the cited clause for every hit, so a finding can be defended instead of guessed. Distributed as **China Platform Compliance**.

**Product site:** https://brantfei008-ctrl.github.io/asia-content-compliance-mcp/ · **Install:** `npm i asia-content-compliance-mcp` · **Contact:** 744682157@qq.com

**This repo is the showcase.** 9 of 35 rules are open (3 per platform). The full pack — 35 rules, every one verified against primary sources on 2026-12-28 — ships through the metered gateway. See [`docs/public-pack.md`](docs/public-pack.md) for the open rules and the list of locked ids.

## Glama listing

[![asia-content-compliance-mcp MCP server](https://glama.ai/mcp/servers/brantfei008-ctrl/asia-content-compliance-mcp/badges/score.svg)](https://glama.ai/mcp/servers/brantfei008-ctrl/asia-content-compliance-mcp)

Listed in the [Glama MCP directory](https://glama.ai/mcp/servers/brantfei008-ctrl/asia-content-compliance-mcp). That page shows this server's tools and its quality score, and you can test it online with [MCP Inspector](https://glama.ai/mcp/inspector) before installing anything.

## M8ven Trust Index

[![M8ven Score](https://m8ven.ai/badge/mcp/brantfei008-ctrl/asia-content-compliance-mcp)](https://m8ven.ai/mcp/brantfei008-ctrl/asia-content-compliance-mcp?s=readme)

Independently inspected by the [M8ven Trust Index](https://m8ven.ai/mcp/brantfei008-ctrl/asia-content-compliance-mcp): code, supply-chain and trust signals are checked and the badge updates as the verification improves.

## Tools

| Tool | Purpose |
|---|---|
| `check_platform_content` | Rule hits + evidence spans + cited clause + suggested rewrite. `block` means do-not-publish, `review` needs a human. |
| `list_platform_rules` | What this pack covers, filterable by category/severity. |
| `get_rule_detail` | One rule's full definition, citation, official entry point and verification date. |
| `diff_rule_pack_since` | Rules we changed since a date. This is our review pipeline, **not** a platform announcement feed. |

## Why only 9 rules

Chinese platforms publish most rule changes inside in-app announcements — no stable public feed to diff. Verifying a clause means opening the primary source, matching it to a behavior, and recording the date. That work is what the paid pack sells; the 9 here are enough to judge quality.

## Honest limits

- Static keyword/regex match, **not** a guarantee of platform approval.
- `block` judgments are only issued where the cited clause is a prohibition; qualification thresholds (for example "medical accounts need credentials") come back as `review`.
- Do not present this as legal advice.

## Run

```bash
npm install && npm run build
node dist/index.js        # stdio MCP server
npm test                  # 16 assertions on the public pack
```

## Use it remotely (no install, Pro licence)

```json
{
  "mcpServers": {
    "china-platform-compliance": {
      "type": "streamable-http",
      "url": "https://hgmcp-gateway.fly.dev/mcp",
      "headers": { "Authorization": "Bearer PRO-XXXXX-XXXXX-XXXXX-XXXXX" }
    }
  }
}
```

The remote endpoint runs the full 35-rule pack behind the metered gateway: a licence key from the product site is required, and every call is counted against the plan quota. Without a valid licence the endpoint answers `401` — it is not an open proxy.

## Paid licence verification (optional, off by default)

The stdio server needs no licence. If you run the metered gateway (`node dist/gateway.js`) and sell keys through a merchant-of-record, it can verify a paid key against the provider instead of a local key file. With no `CREEM_API_KEY` set, the gateway never contacts anything and only accepts keys from `gateway-data/keys.json`.

```bash
CREEM_API_KEY=...                        # enables verification
CREEM_PRODUCTS=prod_a:pro,prod_b:audit   # accepted products and the plan each grants
CREEM_PRODUCT_ID=prod_...                # single-product shorthand
CREEM_PLAN=pro                           # plan for the shorthand, default pro
GATEWAY_AUDIT_QUOTA=1000                 # one-time plan allowance, counted lifetime
CREEM_CACHE_SECONDS=600                  # validation cache
```

Verified keys are metered per key and are never written back to `keys.json`. Products whose plan is
listed in `GATEWAY_LIFETIME_PLANS` (default `audit`) get one non-refilling allowance instead of a
monthly quota, so a one-time purchase cannot undercut the subscription.

## License

Code MIT (`LICENSE`, unmodified MIT text so GitHub labels this repo **MIT license**). Rule pack and citations under `RULES-LICENSE.md` — evaluation and non-commercial use only; charging for checks, embedding in a paid product, or republishing the pack needs a commercial license. The split is explained in `NOTICE.md`.
