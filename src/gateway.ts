/**
 * Gateway: HTTP MCP endpoint + API-key auth + monthly quota.
 *
 * Why it exists: the MCP body must not hardcode quotas. The stdio build stays
 * free for developers (word of mouth), while this HTTP layer meters calls per
 * key so the paid tiers are enforceable without forking the rule engine.
 *
 * Routes:
 *   POST /mcp    MCP Streamable HTTP (requires Authorization: Bearer <key>)
 *   GET  /usage  quota snapshot for the presented key
 *   GET  /health unauthenticated liveness + rule pack version
 *
 * Data files (never committed, see .gitignore):
 *   gateway-data/keys.json   [{ id, name, plan, monthly_quota, hash, ... }]
 *   gateway-data/usage.json  { "<keyId>": { "<YYYY-MM>": used } }
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";
import { allPacks, evaluateRule, loadPack, SUPPORTED_PLATFORMS } from "./rules.js";
import type { Action, Finding, Severity } from "./rules.js";

const PORT = Number(process.env.GATEWAY_PORT ?? 8787);
const HOST = process.env.GATEWAY_HOST ?? "127.0.0.1";
const DATA_DIR = process.env.GATEWAY_DATA_DIR ?? join(process.cwd(), "gateway-data");

const PLAN_QUOTA: Record<string, number> = {
  free: Number(process.env.GATEWAY_FREE_QUOTA ?? 50),
  pro: Number(process.env.GATEWAY_PRO_QUOTA ?? 3000),
  audit: Number(process.env.GATEWAY_AUDIT_QUOTA ?? 1000),
  enterprise: Number(process.env.GATEWAY_ENTERPRISE_QUOTA ?? 50000),
};

/**
 * Plans that are paid once and never refill: the quota is a one-off allowance
 * counted against a single "lifetime" bucket instead of the current month.
 * The one-time $299 audit belongs here — it must not reset every month, or a
 * one-time price would undercut the monthly subscription.
 */
const LIFETIME_PLANS = new Set(
  (process.env.GATEWAY_LIFETIME_PLANS ?? "audit")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

/** The 9 rules that are open source. Keep in sync with scripts/open-rules.mjs. */
const OPEN_RULES: Record<string, string[]> = {
  xiaohongshu: ["xhs.claim.absolute", "xhs.contraband.trade", "xhs.privacy.leak"],
  douyin: ["dy.finance.guarantee", "dy.ad.undisclosed", "dy.ai.labeling"],
  bilibili: ["bili.contraband.crack", "bili.privacy.leak", "bili.ad.undisclosed"],
};

/**
 * Website funnel: a free metered key anyone can claim without a card, and an
 * anonymous checker that runs only the open rules. Both exist so a marketer who
 * will never run `npm install` still has a way in.
 */
const WEB = {
  freeQuota: Number(process.env.GATEWAY_WEB_FREE_QUOTA ?? 50),
  maxTextChars: Number(process.env.GATEWAY_CHECK_MAX_CHARS ?? 8000),
  anonPerDay: Number(process.env.GATEWAY_ANON_DAILY ?? 3),
  signupPerDay: Number(process.env.GATEWAY_SIGNUP_DAILY ?? 1),
  recoverPerDay: Number(process.env.GATEWAY_RECOVER_DAILY ?? 2),
  recoverIpPerDay: Number(process.env.GATEWAY_RECOVER_IP_DAILY ?? 5),
  origins: new Set(
    (process.env.GATEWAY_ALLOWED_ORIGINS ??
      "https://yipuai.work,https://www.yipuai.work,https://brantfei008-ctrl.github.io")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  ),
};

/**
 * Key delivery by mail. Off unless RESEND_API_KEY is set, so a gateway with no
 * mail provider keeps handing keys back inline instead of losing the visitor.
 * GATEWAY_MAIL_ENDPOINT exists so tests can point it at a local stub.
 */
const MAIL = {
  apiKey: process.env.RESEND_API_KEY ?? "",
  endpoint: process.env.GATEWAY_MAIL_ENDPOINT ?? "https://api.resend.com/emails",
  from: process.env.MAIL_FROM ?? "China Platform Compliance <noreply@yipuai.work>",
  replyTo: process.env.MAIL_REPLY_TO ?? "support@yipuai.work",
  site: (process.env.GATEWAY_SITE_URL ?? "https://yipuai.work").replace(/\/+$/, ""),
};

const mailEnabled = () => MAIL.apiKey.length > 0;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function keyEmail(raw: string, kind: "new" | "recover") {
  const cfg = `{
  "mcpServers": {
    "china-platform-compliance": {
      "type": "streamable-http",
      "url": "https://hgmcp-gateway.fly.dev/mcp",
      "headers": { "Authorization": "Bearer ${raw}" }
    }
  }
}`;
  const lead =
    kind === "new"
      ? "Here is your free China Platform Compliance key."
      : "Here is a replacement key. The previous one has been revoked.";
  const text = [
    lead,
    "",
    raw,
    "",
    `Free plan: ${WEB.freeQuota} checks per month, refilled on the 1st.`,
    "Endpoint: https://hgmcp-gateway.fly.dev/mcp",
    "",
    "MCP client config:",
    cfg,
    "",
    `Lost it again? Ask for a replacement with this same email: ${MAIL.site}/free-key.html`,
    `The 9 open rules are documented here: ${MAIL.site}/rules/`,
    "",
    "Every call is counted against the plan; this endpoint is not an open proxy. Reply to this mail for support.",
  ].join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<div style="font:15px/1.55 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">
<p>${lead}</p>
<p style="font:600 16px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:#f4f5f7;padding:14px 16px;border-radius:8px;word-break:break-all">${esc(raw)}</p>
<p>Free plan: <strong>${WEB.freeQuota} checks per month</strong>, refilled on the 1st. Endpoint <code>https://hgmcp-gateway.fly.dev/mcp</code>.</p>
<p style="margin:18px 0 6px"><strong>MCP client config</strong></p>
<pre style="background:#f4f5f7;padding:14px 16px;border-radius:8px;overflow:auto;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace">${esc(cfg)}</pre>
<p>Lost it again? Ask for a replacement with the same email at <a href="${MAIL.site}/free-key.html">${MAIL.site}/free-key.html</a>.</p>
<p style="color:#555">Open rules: <a href="${MAIL.site}/rules/">${MAIL.site}/rules/</a>. Every call is metered; reply to this mail for support.</p>
</div>`;
  return { text, html };
}

async function sendKeyEmail(to: string, raw: string, kind: "new" | "recover"): Promise<boolean> {
  if (!mailEnabled()) return false;
  const { text, html } = keyEmail(raw, kind);
  try {
    const res = await fetch(MAIL.endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${MAIL.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: MAIL.from,
        to: [to],
        reply_to: MAIL.replyTo,
        subject: kind === "new" ? "Your free China Platform Compliance key" : "Your replacement China Platform Compliance key",
        text,
        html,
      }),
    });
    if (!res.ok) {
      console.error(`[gateway] mail rejected status=${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[gateway] mail failed ${String(err)}`);
    return false;
  }
}

/** Per-IP daily counters. In-memory on purpose: the machine has one instance. */
const dailyHits = new Map<string, { day: string; count: number }>();

function clientIp(req: IncomingMessage): string {
  const fly = req.headers["fly-client-ip"];
  if (typeof fly === "string" && fly) return fly;
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff) return xff.split(",")[0]!.trim();
  return req.socket.remoteAddress ?? "unknown";
}

/** Count one request for this IP/scope; returns false when the daily cap is spent. */
function underDailyCap(ip: string, scope: string, cap: number): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const id = `${scope}:${ip}`;
  const hit = dailyHits.get(id);
  if (!hit || hit.day !== day) {
    dailyHits.set(id, { day, count: 1 });
    return true;
  }
  if (hit.count >= cap) return false;
  hit.count += 1;
  return true;
}

function corsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  const allow = typeof origin === "string" && WEB.origins.has(origin) ? origin : "https://yipuai.work";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    Vary: "Origin",
  };
}

/** Random plaintext key, shown once; only its sha256 is stored. */
function mintKey(): string {
  return `sk-${randomBytes(18).toString("hex")}`;
}

type OpenFinding = {
  rule_id: string;
  label: string;
  severity: Severity;
  action: Action;
  evidence: { text: string; start: number; end: number }[];
  policy_ref: string;
  policy_source_hint: string;
  suggestion: string;
};

/** Anonymous check: open rules only, English output, no metering beyond the IP cap. */
function checkOpenRules(platform: string, text: string) {
  const pack = loadPack(platform);
  if (!pack) {
    return { error: "unsupported_platform", supported: [...SUPPORTED_PLATFORMS] } as const;
  }
  const openIds = new Set(OPEN_RULES[platform] ?? []);
  const rules = pack.rules.filter((r) => openIds.has(r.id));
  const findings: OpenFinding[] = [];
  for (const rule of rules) {
    const evidence = evaluateRule(text, rule);
    if (!evidence.length) continue;
    findings.push({
      rule_id: rule.id,
      label: rule.label_en ?? rule.label,
      severity: rule.severity,
      action: rule.action,
      evidence: evidence.map((e) => ({ text: e.text, start: e.start, end: e.end })),
      policy_ref: rule.policy_ref,
      policy_source_hint: rule.policy_source_hint,
      suggestion: rule.suggestion,
    });
  }
  const rank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  findings.sort((a, b) => (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0));
  const verdict = findings.some((f) => f.action === "block" || f.severity === "critical")
    ? "block"
    : findings.some((f) => f.action === "review" || f.severity === "high")
      ? "review"
      : findings.length
        ? "warn"
        : "pass";
  return {
    verdict,
    findings,
    rules_checked: rules.length,
    total_rules: pack.rules.length,
    rule_pack: pack.rule_pack,
    lock_note:
      rules.length < pack.rules.length
        ? `${pack.rules.length - rules.length} further rules are metered. Claim a free key for the full pack.`
        : undefined,
  };
}

/**
 * Paid licence verification (Creem). This is the only part of the gateway that
 * talks to a payment provider:
 *   - local keys.json keeps working for hand-issued keys (demo/enterprise)
 *   - a key that is not in keys.json is verified against Creem, then cached
 * Disabled unless CREEM_API_KEY is set, so the open-source build never phones home.
 *
 * Env:
 *   CREEM_API_KEY            required to enable; server-side API key (never ship to clients)
 *   CREEM_API_URL            default https://api.creem.io/v1/licenses/validate
 *   CREEM_PRODUCTS           "prod_a:pro,prod_b:audit" — accepted products and the plan each grants
 *   CREEM_PRODUCT_ID         single-product shorthand for CREEM_PRODUCTS
 *   CREEM_PLAN               plan for the single-product shorthand, default "pro"
 *   CREEM_CACHE_SECONDS      validation cache TTL, default 600
 */
const CREEM = {
  apiKey: process.env.CREEM_API_KEY ?? "",
  apiUrl: process.env.CREEM_API_URL ?? "https://api.creem.io/v1/licenses/validate",
  productId: process.env.CREEM_PRODUCT_ID ?? "",
  plan: process.env.CREEM_PLAN ?? "pro",
  cacheMs: Number(process.env.CREEM_CACHE_SECONDS ?? 600) * 1000,
  products: parseProducts(
    process.env.CREEM_PRODUCTS ?? "",
    process.env.CREEM_PRODUCT_ID ?? "",
    process.env.CREEM_PLAN ?? "pro",
  ),
};

/** "prod_a:pro,prod_b:audit" → product id → plan. Empty means "accept any product". */
function parseProducts(raw: string, singleId: string, singlePlan: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const [id, plan] = part.split(":").map((s) => s.trim());
    if (id) map.set(id, plan || singlePlan);
  }
  if (singleId && !map.has(singleId)) map.set(singleId, singlePlan);
  return map;
}

type LicenseAnswer = { ok: boolean; reason?: string; plan?: string };

const licenseCache = new Map<string, { answer: LicenseAnswer; expiresAt: number }>();

/** Creem keys are 5 groups of 5 uppercase chars; anything else is a local key. */
function looksLikeLicenseKey(raw: string): boolean {
  return /^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$/.test(raw.trim().toUpperCase());
}

async function verifyLicense(raw: string): Promise<LicenseAnswer> {
  if (!CREEM.apiKey) return { ok: false, reason: "license_verification_not_configured" };

  const cacheKey = hashKey(raw);
  const hit = licenseCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.answer;

  try {
    const res = await fetch(CREEM.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": CREEM.apiKey },
      body: JSON.stringify({ key: raw.trim().toUpperCase() }),
      signal: AbortSignal.timeout(8000),
    });

    // 429 / 5xx say nothing about the licence: keep the last answer, allow the call.
    if (res.status === 429 || res.status >= 500) {
      return hit ? hit.answer : { ok: true, reason: "provider_unavailable_allow", plan: CREEM.plan };
    }
    if (res.status === 404) {
      const answer = { ok: false, reason: "license_not_found" };
      licenseCache.set(cacheKey, { answer, expiresAt: Date.now() + CREEM.cacheMs });
      return answer;
    }
    if (!res.ok) return { ok: false, reason: `license_check_failed_${res.status}` };

    const body = (await res.json()) as {
      status?: string;
      product_id?: string;
      productId?: string;
    };
    const productId = body.product_id ?? body.productId ?? "";
    // "inactive" means the key is legit but no device has activated it yet — a fresh
    // purchase looks exactly like this, so only expired/disabled keys are refused.
    const usable = body.status === "active" || body.status === "inactive";
    if (!usable) return { ok: false, reason: `license_${body.status ?? "unknown"}` };
    if (CREEM.products.size > 0 && productId && !CREEM.products.has(productId)) {
      const answer = { ok: false, reason: "license_for_other_product" };
      licenseCache.set(cacheKey, { answer, expiresAt: Date.now() + CREEM.cacheMs });
      return answer;
    }

    // Each accepted product grants its own plan, so a $299 audit key gets the
    // audit allowance instead of the $49/month subscription quota.
    const plan = (productId && CREEM.products.get(productId)) || CREEM.plan;
    const answer = { ok: true, reason: "license_active", plan };
    licenseCache.set(cacheKey, { answer, expiresAt: Date.now() + CREEM.cacheMs });
    return answer;
  } catch {
    // Network failure: do not lock a paying customer out, keep the last answer.
    return hit ? hit.answer : { ok: true, reason: "provider_unreachable_allow", plan: CREEM.plan };
  }
}

type KeyRecord = {
  id: string;
  name: string;
  plan: string;
  monthly_quota: number;
  hash: string;
  created_at: string;
  revoked_at?: string;
  email?: string;
  source?: string;
};

const KEYS_PATH = join(DATA_DIR, "keys.json");
const USAGE_PATH = join(DATA_DIR, "usage.json");

function ensureDataDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

function loadKeys(): KeyRecord[] {
  ensureDataDir();
  if (!existsSync(KEYS_PATH)) return [];
  try {
    const parsed = JSON.parse(readFileSync(KEYS_PATH, "utf8")) as { keys?: KeyRecord[] };
    return parsed.keys ?? [];
  } catch {
    return [];
  }
}

type UsageStore = Record<string, Record<string, number>>;

function loadUsage(): UsageStore {
  ensureDataDir();
  if (!existsSync(USAGE_PATH)) return {};
  try {
    return JSON.parse(readFileSync(USAGE_PATH, "utf8")) as UsageStore;
  } catch {
    return {};
  }
}

function saveUsage(usage: UsageStore) {
  ensureDataDir();
  writeFileSync(USAGE_PATH, JSON.stringify(usage, null, 2) + "\n", "utf8");
}

/** Append a key to keys.json. Only the hash is persisted. */
function appendKey(record: KeyRecord) {
  ensureDataDir();
  const all = loadKeys();
  all.push(record);
  writeFileSync(KEYS_PATH, JSON.stringify({ keys: all }, null, 2) + "\n", "utf8");
}

const monthKey = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** Rewrite the whole key file. Used when keys are revoked, not appended. */
function saveKeys(all: KeyRecord[]) {
  ensureDataDir();
  writeFileSync(KEYS_PATH, JSON.stringify({ keys: all }, null, 2) + "\n", "utf8");
}

function hashKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function authKey(req: IncomingMessage): KeyRecord | null {
  const header = req.headers.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const raw = match[1].trim();
  const digest = hashKey(raw);
  const key = loadKeys().find((k) => k.hash === digest && !k.revoked_at);
  return key ?? null;
}

/**
 * Resolve a bearer token to a key record: local keys first, then a paid licence
 * verified against the payment provider. Async because verification is.
 */
async function resolveKey(raw: string): Promise<KeyRecord | null> {
  const digest = hashKey(raw);
  const local = loadKeys().find((k) => k.hash === digest && !k.revoked_at);
  if (local) return local;

  if (!looksLikeLicenseKey(raw)) return null;
  const answer = await verifyLicense(raw);
  if (!answer.ok) {
    console.error(`[gateway] licence rejected reason=${answer.reason}`);
    return null;
  }

  // Synthesised record: not persisted to keys.json, identified by the key digest
  // so usage counters stay per-licence. Quota comes from the plan.
  const plan = answer.plan ?? CREEM.plan;
  return {
    id: `lic-${digest.slice(0, 16)}`,
    name: `creem:${plan}`,
    plan,
    monthly_quota: PLAN_QUOTA[plan] ?? PLAN_QUOTA.pro,
    hash: digest,
    created_at: new Date().toISOString(),
  };
}

function authHeader(req: IncomingMessage): string | null {
  const header = req.headers.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function quotaState(key: KeyRecord) {
  const usage = loadUsage();
  // One-time plans count against a single bucket; subscriptions refill monthly.
  const period = LIFETIME_PLANS.has(key.plan) ? "lifetime" : monthKey();
  const used = usage[key.id]?.[period] ?? 0;
  const limit = key.monthly_quota > 0 ? key.monthly_quota : PLAN_QUOTA[key.plan] ?? PLAN_QUOTA.free;
  return { usage, period, used, limit, remaining: Math.max(0, limit - used) };
}

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

/** JSON-RPC error shaped response for quota violations, so clients surface a real message. */
function quotaErrorBody(id: unknown, state: { plan?: string; limit: number; used: number; period: string }) {
  const window = state.period === "lifetime" ? "on this licence" : `for ${state.period}`;
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: {
      code: -32000,
      message: `quota exceeded (${state.used}/${state.limit} ${window}). Upgrade the plan or contact support.`,
      data: { reason: "quota_exceeded", limit: state.limit, used: state.used, period: state.period },
    },
  };
}

function parseRpc(body: string): { method?: string; id?: unknown } {
  try {
    const parsed = JSON.parse(body) as { method?: string; id?: unknown } | Array<{ method?: string; id?: unknown }>;
    if (Array.isArray(parsed)) {
      const call = parsed.find((m) => m?.method === "tools/call");
      return { method: call ? "tools/call" : parsed[0]?.method, id: call?.id ?? parsed[0]?.id };
    }
    return { method: parsed?.method, id: parsed?.id };
  } catch {
    return {};
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** POST /free-key — claim a metered free key without a card. One per IP per day. */
async function handleFreeKey(req: IncomingMessage, res: ServerResponse) {
  const cors = corsHeaders(req);
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed", hint: "POST { email? }" }, cors);
    return;
  }

  let email = "";
  try {
    const body = JSON.parse((await readBody(req)) || "{}") as { email?: unknown };
    if (typeof body.email === "string") email = body.email.trim().slice(0, 200);
  } catch {
    // an empty or malformed body still earns a key when mail is not configured
  }
  const emailOk = EMAIL_RE.test(email);

  // With mail on, the key is only ever handed over by mail, so the address is
  // required — and a typo must not burn the day's allowance for this IP.
  if (mailEnabled() && !emailOk) {
    sendJson(
      res,
      400,
      { error: "email_required", hint: "Enter the email address that should receive the key. One key per address per day." },
      cors,
    );
    return;
  }

  const ip = clientIp(req);
  if (!underDailyCap(ip, "signup", WEB.signupPerDay)) {
    sendJson(
      res,
      429,
      {
        error: "rate_limited",
        hint: emailOk
          ? "One claim per day from this network. Ask for a replacement with your email if you lost the key."
          : "You already claimed a key today. Email support@yipuai.work if you lost it.",
        recover: emailOk ? "https://yipuai.work/free-key.html" : undefined,
      },
      cors,
    );
    return;
  }

  const raw = mintKey();
  const record: KeyRecord = {
    id: `free-${hashKey(raw).slice(0, 16)}`,
    name: emailOk ? `web:${email}` : `web:${ip}`,
    plan: "free",
    monthly_quota: WEB.freeQuota,
    hash: hashKey(raw),
    created_at: new Date().toISOString(),
    source: "web-signup",
    ...(emailOk ? { email } : {}),
  };
  appendKey(record);

  const mailed = emailOk ? await sendKeyEmail(email, raw, "new") : false;
  console.error(
    `[gateway] free key issued plan=free quota=${WEB.freeQuota} delivery=${mailed ? "email" : "inline"} email=${emailOk ? "yes" : "no"}`,
  );

  if (mailed) {
    sendJson(
      res,
      200,
      {
        delivery: "email",
        email,
        plan: "free",
        limit: WEB.freeQuota,
        period: monthKey(),
        endpoint: "https://hgmcp-gateway.fly.dev/mcp",
        note: "Check your inbox — the key is in the mail. Keep that address: it is how you get a replacement.",
      },
      cors,
    );
    return;
  }

  // Mail off, or the provider refused. Never lose the visitor: hand the key over inline.
  sendJson(
    res,
    200,
    {
      delivery: "inline",
      key: raw,
      plan: "free",
      limit: WEB.freeQuota,
      period: monthKey(),
      endpoint: "https://hgmcp-gateway.fly.dev/mcp",
      note: emailOk
        ? "Mail delivery failed, so the key is shown here. Reopen this page with the same email to get a replacement."
        : "The key is shown once. It refills to the full allowance on the 1st of each month.",
    },
    cors,
  );
}

/**
 * POST /free-key/recover — replacement key for an address that already has one.
 * The old key is revoked only after the mail is accepted, so a mail outage can
 * never leave a visitor without a working key.
 */
async function handleFreeKeyRecover(req: IncomingMessage, res: ServerResponse) {
  const cors = corsHeaders(req);
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed", hint: "POST { email }" }, cors);
    return;
  }
  if (!mailEnabled()) {
    sendJson(
      res,
      503,
      { error: "mail_not_configured", hint: "Mail delivery is not enabled on this gateway. Email support@yipuai.work and we will reissue the key." },
      cors,
    );
    return;
  }

  let email = "";
  try {
    const body = JSON.parse((await readBody(req)) || "{}") as { email?: unknown };
    if (typeof body.email === "string") email = body.email.trim().slice(0, 200);
  } catch {
    /* handled by the validation below */
  }
  if (!EMAIL_RE.test(email)) {
    sendJson(res, 400, { error: "invalid_email", hint: "POST { \"email\": \"you@company.com\" }" }, cors);
    return;
  }

  const ip = clientIp(req);
  if (!underDailyCap(email.toLowerCase(), "recover", WEB.recoverPerDay)) {
    sendJson(
      res,
      429,
      { error: "rate_limited", hint: `Two replacements per address per day. Try tomorrow, or email ${MAIL.replyTo}.` },
      cors,
    );
    return;
  }
  if (!underDailyCap(ip, "recover-ip", WEB.recoverIpPerDay)) {
    sendJson(res, 429, { error: "rate_limited", hint: "Too many replacement requests from this network today." }, cors);
    return;
  }

  const all = loadKeys();
  const mine = all.filter((k) => k.email && k.email.toLowerCase() === email.toLowerCase() && !k.revoked_at);
  if (mine.length === 0) {
    sendJson(
      res,
      404,
      { error: "not_found", hint: "No free key on file for that address. Claim one at https://yipuai.work/free-key.html" },
      cors,
    );
    return;
  }

  const raw = mintKey();
  if (!(await sendKeyEmail(email, raw, "recover"))) {
    sendJson(
      res,
      502,
      { error: "mail_failed", hint: `The mail could not be sent, so your old key is still active. Email ${MAIL.replyTo} and we will reissue.` },
      cors,
    );
    return;
  }

  const now = new Date().toISOString();
  for (const k of mine) k.revoked_at = now;
  all.push({
    id: `free-${hashKey(raw).slice(0, 16)}`,
    name: `web:${email}`,
    plan: "free",
    monthly_quota: WEB.freeQuota,
    hash: hashKey(raw),
    created_at: now,
    source: "web-recover",
    email,
  });
  saveKeys(all);
  console.error(`[gateway] free key recovered rotated=${mine.length} plan=free`);

  sendJson(
    res,
    200,
    {
      delivery: "email",
      email,
      rotated: mine.length,
      plan: "free",
      limit: WEB.freeQuota,
      endpoint: "https://hgmcp-gateway.fly.dev/mcp",
      note: "A replacement key is on its way. The previous key no longer works.",
    },
    cors,
  );
}

/** POST /check — anonymous, open-rule-only copy check for the website. */
async function handleAnonCheck(req: IncomingMessage, res: ServerResponse) {
  const cors = corsHeaders(req);
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed", hint: "POST { platform, text }" }, cors);
    return;
  }
  const ip = clientIp(req);
  if (!underDailyCap(ip, "check", WEB.anonPerDay)) {
    sendJson(
      res,
      429,
      { error: "rate_limited", hint: "Free checks used up for today. Claim a free key for 50 metered checks a month.", claim: "https://yipuai.work/free-key.html" },
      cors,
    );
    return;
  }

  let payload: { platform?: unknown; text?: unknown };
  try {
    payload = JSON.parse((await readBody(req)) || "{}") as typeof payload;
  } catch {
    sendJson(res, 400, { error: "invalid_json" }, cors);
    return;
  }

  const platform = String(payload.platform ?? "xiaohongshu").toLowerCase();
  const text = String(payload.text ?? "").slice(0, WEB.maxTextChars);
  if (!text.trim()) {
    sendJson(res, 400, { error: "empty_text" }, cors);
    return;
  }

  const result = checkOpenRules(platform, text);
  if ("error" in result) {
    sendJson(res, 400, result, cors);
    return;
  }
  sendJson(res, 200, result, cors);
}

async function handleMcp(req: IncomingMessage, res: ServerResponse) {
  const token = authHeader(req);
  const key = token ? await resolveKey(token) : null;
  if (!key) {
    sendJson(res, 401, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: "missing or invalid API key (Authorization: Bearer <key>)" },
    }, { "WWW-Authenticate": 'Bearer realm="asia-content-compliance"' });
    return;
  }

  const raw = await readBody(req);
  const rpc = parseRpc(raw);

  // Meter only real tool executions; initialize/tools-list stay free so clients
  // can handshake and inspect coverage before spending quota.
  if (rpc.method === "tools/call") {
    const state = quotaState(key);
    if (state.used >= state.limit) {
      console.error(`[gateway] quota exceeded key=${key.name} ${state.used}/${state.limit} ${state.period}`);
      sendJson(res, 429, quotaErrorBody(rpc.id, { ...state, plan: key.plan }), {
        "Retry-After": "3600",
      });
      return;
    }
    state.usage[key.id] = state.usage[key.id] ?? {};
    state.usage[key.id][state.period] = state.used + 1;
    saveUsage(state.usage);
  }

  // Stateless mode: a fresh server+transport per request, no session to leak.
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
  } catch (err) {
    console.error("[gateway] transport error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, {
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        error: { code: -32603, message: "internal_error" },
      });
    }
  }
}

async function handleUsage(req: IncomingMessage, res: ServerResponse) {
  const token = authHeader(req);
  const key = token ? await resolveKey(token) : null;
  if (!key) {
    sendJson(res, 401, { error: "missing or invalid API key" });
    return;
  }
  const state = quotaState(key);
  sendJson(res, 200, {
    key: key.name,
    plan: key.plan,
    period: state.period,
    limit: state.limit,
    used: state.used,
    remaining: state.remaining,
    rule_pack: allPacks()[0]?.rule_pack ?? null,
  });
}

/** SEP-2127 Server Card: what a client reads before it connects. Served at /mcp/server-card. */
const PKG_VERSION = (() => {
  try {
    return (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

const SERVER_CARD = {
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "io.github.brantfei008-ctrl/asia-content-compliance-mcp",
  title: "China Platform Compliance",
  description: "Checks Xiaohongshu, Douyin and Bilibili posts against cited rules and returns the clause.",
  version: PKG_VERSION,
  websiteUrl: "https://yipuai.work/",
  repository: { url: "https://github.com/brantfei008-ctrl/asia-content-compliance-mcp", source: "github" },
  remotes: [
    {
      type: "streamable-http",
      url: "https://hgmcp-gateway.fly.dev/mcp",
      supportedProtocolVersions: ["2025-06-18"],
      headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
    },
  ],
};

export function startGateway() {
  const http = createHttpServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname === "/server-card" || url.pathname === "/mcp/server-card") {
      res.writeHead(200, {
        "Content-Type": "application/mcp-server-card+json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=3600",
      });
      res.end(JSON.stringify(SERVER_CARD, null, 2));
      return;
    }
    if (url.pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        rule_pack: allPacks()[0]?.rule_pack ?? null,
        keys: loadKeys().length,
        license_verification: CREEM.apiKey ? "creem" : "off",
        license_products: CREEM.products.size,
      });
      return;
    }
    if (url.pathname === "/usage") {
      void handleUsage(req, res);
      return;
    }
    if (url.pathname === "/free-key") {
      if (req.method === "OPTIONS") {
        sendJson(res, 204, {}, corsHeaders(req));
        return;
      }
      void handleFreeKey(req, res);
      return;
    }
    if (url.pathname === "/free-key/recover") {
      if (req.method === "OPTIONS") {
        sendJson(res, 204, {}, corsHeaders(req));
        return;
      }
      void handleFreeKeyRecover(req, res);
      return;
    }
    if (url.pathname === "/check") {
      if (req.method === "OPTIONS") {
        sendJson(res, 204, {}, corsHeaders(req));
        return;
      }
      void handleAnonCheck(req, res);
      return;
    }
    if (url.pathname === "/mcp") {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "method_not_allowed", hint: "POST JSON-RPC to /mcp" });
        return;
      }
      void handleMcp(req, res);
      return;
    }
    sendJson(res, 404, { error: "not_found", hint: "GET /health, GET /usage, POST /mcp" });
  });

  http.listen(PORT, HOST, () => {
    console.error(`[gateway] listening on http://${HOST}:${PORT}  data=${DATA_DIR}`);
    if (loadKeys().length === 0) {
      console.error("[gateway] no keys found — run: npm run key:new -- --plan free --name demo");
    }
  });
  return http;
}

/** Only auto-start when executed directly (tests import nothing from here). */
if (process.argv[1] && /gateway\.(js|ts)$/.test(process.argv[1])) {
  startGateway();
}

export { PLAN_QUOTA, monthKey, hashKey, randomUUID };
