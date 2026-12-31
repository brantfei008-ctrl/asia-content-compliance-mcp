# NOTICE — dual licensing

This repository ships two different things under two different licenses. Read
this before you copy anything.

| What | Where | License |
|---|---|---|
| Source code, scripts, tests, build config | `src/`, `scripts/`, `tests/`, `tsconfig.json`, `package.json` | **MIT** — see [`LICENSE`](LICENSE) |
| Rule packs and their verified citations | `rules/*.json`, `docs/policy-verification.*`, `docs/sources.md`, `docs/prefill-*.md`, `docs/public-pack.md` | **Commercial** — see [`RULES-LICENSE.md`](RULES-LICENSE.md) |

## Why

The code is ordinary engineering: a keyword/regex engine behind an MCP server.
Nothing in it is worth restricting, so it is MIT.

The rule packs are different. Every rule was located in a primary source,
matched to a behavior, and stamped with the date it was verified. That
verification is the product — the `policy_ref` and `policy_verified_at` fields
are what let a finding be defended. MIT would let anyone republish the pack as
their own compliance library, which is precisely the thing we sell.

## What the rule license allows and forbids

Allowed without asking:

- Run the server locally, including in your own agent/tooling
- Evaluate the pack before buying
- Teach with it
- Use it inside the free monthly quota

Requires a commercial license:

- Charging for checks, or running them as a service for clients
- Embedding the pack in a paid product
- Bulk screening on behalf of clients
- Republishing the pack as another compliance library
- Training commercial models on it
- Removing or altering `policy_ref` / `policy_verified_at`

## GitHub's license label

GitHub reads `LICENSE` to label the repository. That file is pure, unmodified
MIT text so the sidebar shows **MIT license**. Do not add the dual-licensing
explanation back into `LICENSE` — a non-standard paragraph there is exactly what
makes GitHub fall back to "Other / NOASSERTION". The explanation belongs here.

## Questions

Commercial licensing: support@yipuai.work
