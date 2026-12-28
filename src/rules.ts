import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Severity = "critical" | "high" | "medium" | "low";
export type Action = "block" | "review" | "warn" | "allow";
/**
 * platform_rule = 平台公约/细则（平台自己判）
 * law           = 法律法规（市场监管等有权机关判，平台只是执行一段）
 * industry_rule = 行业规范/资质要求（如医疗广告审查办法）
 */
export type BasisType = "platform_rule" | "law" | "industry_rule";

export interface Detect {
  keywords?: string[];
  regex?: string[];
  context_gate?: string[];
  exclude_regex?: string[];
  case_sensitive?: boolean;
}

export interface Rule {
  id: string;
  category: string;
  severity: Severity;
  action: Action;
  label: string;
  label_en?: string;
  rationale: string;
  detect: Detect;
  suggestion: string;
  policy_ref: string;
  policy_source_hint: string;
  policy_verified_at: string | null;
  basis_type?: BasisType;
  requires_human?: boolean;
  updated_at: string;
}

export interface RulePack {
  platform: string;
  display_name: string;
  rule_pack: string;
  policy_sources: { doc: string; title: string; source_hint: string; verified_at: string | null }[];
  rules: Rule[];
}

export interface Evidence {
  start: number;
  end: number;
  text: string;
}

export interface Finding {
  rule_id: string;
  category: string;
  severity: Severity;
  action: Action;
  label: string;
  evidence: Evidence[];
  policy_ref: string;
  policy_source_hint: string;
  policy_verified_at: string | null;
  basis_type: BasisType;
  suggestion: string;
}

export const SUPPORTED_PLATFORMS = ["xiaohongshu", "douyin", "bilibili"] as const;
export const SCHEDULED_PLATFORMS = ["wechat", "weibo", "kuaishou"] as const;

const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 40,
  high: 25,
  medium: 12,
  low: 5,
};

const CONTENT_TYPES = ["note_text", "comment", "bio", "video_script", "ad_copy"] as const;

const DISCLAIMER_ZH =
  "本结果基于规则库的静态关键词/正则匹配，不构成平台官方判定或法律意见。policy_verified_at 为 null 表示该条政策出处尚未人工核对。";
const DISCLAIMER_EN =
  "This result is a static keyword/regex match against our rule pack. It is not a platform decision and not legal advice. A null policy_verified_at means the cited policy clause has not been human-verified yet.";

function rulesDir(): string {
  if (process.env.RULES_DIR) return process.env.RULES_DIR;
  return fileURLToPath(new URL("../rules", import.meta.url));
}

const cache = new Map<string, RulePack>();

export function loadPack(platform: string): RulePack | null {
  const key = platform.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;
  const file = path.join(rulesDir(), `${key}.json`);
  if (!fs.existsSync(file)) return null;
  const pack = JSON.parse(fs.readFileSync(file, "utf8")) as RulePack;
  // 缺省即平台规则；显式写 law 的才按法律位阶展示，避免调用方把法条当平台判断
  pack.rules = pack.rules.map((r) => ({ ...r, basis_type: r.basis_type ?? "platform_rule" }));
  cache.set(key, pack);
  return pack;
}

export function allPacks(): RulePack[] {
  return SUPPORTED_PLATFORMS.map((p) => loadPack(p)).filter((p): p is RulePack => p !== null);
}

function norm(s: string, caseSensitive?: boolean): string {
  return caseSensitive ? s : s.toLowerCase();
}

function findKeyword(hay: string, needle: string, caseSensitive?: boolean): number[] {
  const h = norm(hay, caseSensitive);
  const n = norm(needle, caseSensitive);
  if (!n) return [];
  const hits: number[] = [];
  let i = h.indexOf(n);
  while (i !== -1) {
    hits.push(i);
    i = h.indexOf(n, i + n.length);
  }
  return hits;
}

function findRegex(hay: string, source: string, caseSensitive?: boolean): Evidence[] {
  let re: RegExp;
  try {
    re = new RegExp(source, caseSensitive ? "g" : "gi");
  } catch {
    return [];
  }
  const out: Evidence[] = [];
  for (const m of hay.matchAll(re)) {
    if (!m[0] || m.index === undefined) continue;
    out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  }
  return out;
}

function collectEvidence(text: string, detect: Detect): Evidence[] {
  const cs = detect.case_sensitive === true;
  const found: Evidence[] = [];

  for (const kw of detect.keywords ?? []) {
    for (const start of findKeyword(text, kw, cs)) {
      found.push({ start, end: start + kw.length, text: text.slice(start, start + kw.length) });
    }
  }
  for (const rx of detect.regex ?? []) {
    found.push(...findRegex(text, rx, cs));
  }

  // de-dup by span, keep at most 3 pieces of evidence per rule
  const seen = new Set<string>();
  const unique = found.filter((e) => {
    const k = `${e.start}:${e.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  unique.sort((a, b) => a.start - b.start);
  return unique.slice(0, 3);
}

export function evaluateRule(text: string, rule: Rule): Evidence[] {
  const detect = rule.detect ?? {};
  const cs = detect.case_sensitive === true;

  // context gate: rule only fires when a contextual term is also present
  if (detect.context_gate?.length) {
    const gateOk = detect.context_gate.some((g) => findKeyword(text, g, cs).length > 0);
    if (!gateOk) return [];
  }

  // exclusion: rule is cancelled by any exclude_regex hit
  if (detect.exclude_regex?.some((rx) => findRegex(text, rx, cs).length > 0)) return [];

  return collectEvidence(text, detect);
}

export interface CheckOptions {
  platform: string;
  text: string;
  contentType?: (typeof CONTENT_TYPES)[number];
  locale?: "zh" | "en";
}

export interface CheckResult {
  verdict: "pass" | "warn" | "review" | "block" | "unsupported_platform";
  risk_score: number;
  findings: Finding[];
  coverage?: {
    platform: string;
    content_type: string;
    rule_pack: string;
    rules_checked: number;
    verified_rules: number;
    law_basis_rules: number;
  };
  human_review_required: boolean;
  disclaimer: string;
  note?: string;
}

export function checkContent(opts: CheckOptions): CheckResult {
  const locale = opts.locale ?? "zh";
  const contentType = opts.contentType ?? "note_text";
  const disclaimer = locale === "en" ? DISCLAIMER_EN : DISCLAIMER_ZH;

  const pack = loadPack(opts.platform);
  if (!pack) {
    const scheduled = (SCHEDULED_PLATFORMS as readonly string[]).includes(opts.platform.toLowerCase());
    return {
      verdict: "unsupported_platform",
      risk_score: 0,
      findings: [],
      human_review_required: true,
      disclaimer,
      note: scheduled
        ? `平台 ${opts.platform} 已在排期，当前规则包未实装，请勿据此放行内容。`
        : `未知平台 ${opts.platform}。已支持：${SUPPORTED_PLATFORMS.join(", ")}。`,
    };
  }

  const text = opts.text ?? "";
  const findings: Finding[] = [];
  let score = 0;
  let verified = 0;
  const lawBasis = pack.rules.filter((r) => r.basis_type === "law").length;

  for (const rule of pack.rules) {
    if (rule.policy_verified_at) verified += 1;
    const evidence = evaluateRule(text, rule);
    if (!evidence.length) continue;
    score += SEVERITY_WEIGHT[rule.severity] ?? 0;
    findings.push({
      rule_id: rule.id,
      category: rule.category,
      severity: rule.severity,
      action: rule.action,
      label: locale === "en" && rule.label_en ? rule.label_en : rule.label,
      evidence,
      policy_ref: rule.policy_ref,
      policy_source_hint: rule.policy_source_hint,
      policy_verified_at: rule.policy_verified_at,
      basis_type: rule.basis_type ?? "platform_rule",
      suggestion: rule.suggestion,
    });
  }

  findings.sort((a, b) => (SEVERITY_WEIGHT[b.severity] ?? 0) - (SEVERITY_WEIGHT[a.severity] ?? 0));

  const hasBlock = findings.some((f) => f.action === "block" || f.severity === "critical");
  const hasReview = findings.some(
    (f) => f.action === "review" || f.severity === "high" || pack.rules.find((r) => r.id === f.rule_id)?.requires_human
  );

  let verdict: CheckResult["verdict"] = "pass";
  if (hasBlock) verdict = "block";
  else if (hasReview) verdict = "review";
  else if (findings.length) verdict = "warn";

  return {
    verdict,
    risk_score: Math.min(100, score),
    findings,
    coverage: {
      platform: pack.platform,
      content_type: contentType,
      rule_pack: pack.rule_pack,
      rules_checked: pack.rules.length,
      verified_rules: verified,
      law_basis_rules: lawBasis,
    },
    human_review_required: hasBlock || hasReview,
    disclaimer,
  };
}
