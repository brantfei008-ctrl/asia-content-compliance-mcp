import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  allPacks,
  checkContent,
  loadPack,
  SCHEDULED_PLATFORMS,
  SUPPORTED_PLATFORMS,
} from "./rules.js";

const platformEnum = [...SUPPORTED_PLATFORMS, ...SCHEDULED_PLATFORMS] as [
  string,
  ...string[],
];

/**
 * Build the MCP server with all 4 tools registered.
 * Shared by the stdio entry (index.ts) and the HTTP gateway (gateway.ts),
 * so quota/auth live outside the MCP body and the same code serves both.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "asia-content-compliance",
    version: "0.1.0",
  });

  server.registerTool(
    "check_platform_content",
    {
      title: "Check content against a Chinese platform rule pack",
      description:
        "Check a piece of content (note text, comment, bio, video script or ad copy) against our rule pack for 小红书 / 抖音 / B站. Returns rule hits with evidence spans, the cited policy clause and a suggested rewrite. This is a static rule match, NOT a guarantee of platform approval. Treat verdict 'block' as do-not-publish and 'review' as needs a human look.",
      inputSchema: {
        platform: z.enum(platformEnum).describe("Target platform. wechat/weibo/kuaishou are not implemented yet."),
        text: z.string().min(1).max(8000).describe("The content to check. Concatenate title and body."),
        content_type: z
          .enum(["note_text", "comment", "bio", "video_script", "ad_copy"])
          .optional()
          .describe("Where the text will live. Defaults to note_text."),
        locale: z.enum(["zh", "en"]).optional().describe("Language of labels and suggestions. Defaults to zh."),
      },
    },
    async ({ platform, text, content_type, locale }) => {
      const result = checkContent({
        platform,
        text,
        contentType: content_type ?? "note_text",
        locale: locale ?? "zh",
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "list_platform_rules",
    {
      title: "List rules in a platform rule pack",
      description:
        "Enumerate the rules we currently hold for one platform, optionally filtered by category or severity. Use this to show a buyer what the pack actually covers before they subscribe.",
      inputSchema: {
        platform: z.enum(platformEnum).describe("Platform whose rule pack to list."),
        category: z.string().optional().describe("Filter by category, e.g. medical_claim or offsite_traffic."),
        severity: z.enum(["critical", "high", "medium", "low"]).optional().describe("Filter by severity."),
      },
    },
    async ({ platform, category, severity }) => {
      const pack = loadPack(platform);
      if (!pack) {
        const scheduled = (SCHEDULED_PLATFORMS as readonly string[]).includes(platform.toLowerCase());
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: "unsupported_platform",
                platform,
                scheduled: scheduled,
                supported: SUPPORTED_PLATFORMS,
              }),
            },
          ],
        };
      }
      const rules = pack.rules
        .filter((r) => (category ? r.category === category : true))
        .filter((r) => (severity ? r.severity === severity : true))
        .map((r) => ({
          rule_id: r.id,
          category: r.category,
          severity: r.severity,
          action: r.action,
          label: r.label,
          basis_type: r.basis_type ?? "platform_rule",
          verified: Boolean(r.policy_verified_at),
        }));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { platform: pack.platform, rule_pack: pack.rule_pack, total: pack.rules.length, returned: rules.length, rules },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "get_rule_detail",
    {
      title: "Get one rule with its policy citation",
      description:
        "Fetch the full definition of a single rule, including its cited policy clause, the official entry point to that document, and when we last human-verified it. A null policy_verified_at means the citation is unverified — do not present it to a lawyer as confirmed.",
      inputSchema: {
        rule_id: z.string().min(3).describe("Rule id, e.g. xhs.claim.efficacy"),
      },
    },
    async ({ rule_id }) => {
      const pack = allPacks().find((p) => p.rules.some((r) => r.id === rule_id));
      const rule = pack?.rules.find((r) => r.id === rule_id);
      if (!pack || !rule) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "rule_not_found", rule_id }) }],
          isError: true,
        };
      }
      const detectSummary = [
        rule.detect.keywords?.length ? `关键词: ${rule.detect.keywords.join(" / ")}` : "",
        rule.detect.regex?.length ? `正则: ${rule.detect.regex.join(" | ")}` : "",
        rule.detect.context_gate?.length ? `需同时出现: ${rule.detect.context_gate.join(" / ")}` : "",
      ]
        .filter(Boolean)
        .join("；");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                rule_id: rule.id,
                platform: pack.platform,
                category: rule.category,
                severity: rule.severity,
                action: rule.action,
                label: rule.label,
                label_en: rule.label_en ?? null,
                rationale: rule.rationale,
                detect_summary: detectSummary,
                suggestion: rule.suggestion,
                policy_ref: rule.policy_ref,
                basis_type: rule.basis_type ?? "platform_rule",
                policy_source_hint: rule.policy_source_hint,
                policy_verified_at: rule.policy_verified_at,
                requires_human: Boolean(rule.requires_human),
                updated_at: rule.updated_at,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "diff_rule_pack_since",
    {
      title: "List rule-pack changes since a date",
      description:
        "Show which rules were added, updated or removed since a given date. This reflects changes WE pushed into the pack after human review — Chinese platforms publish rule changes inside in-app announcements, so there is no stable official feed to diff against. Do not describe this output as a platform announcement feed.",
      inputSchema: {
        since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("ISO date, e.g. 2026-12-01"),
        platform: z.enum(platformEnum).optional().describe("Limit to one platform. Omit for all packs."),
      },
    },
    async ({ since, platform }) => {
      const packs = platform ? [loadPack(platform)].filter((p): p is NonNullable<typeof p> => Boolean(p)) : allPacks();
      const added: unknown[] = [];
      const updated: unknown[] = [];
      const removed: unknown[] = [];

      for (const pack of packs) {
        for (const rule of pack.rules) {
          if (rule.updated_at > since) {
            added.push({
              rule_id: rule.id,
              platform: pack.platform,
              label: rule.label,
              severity: rule.severity,
              verified: Boolean(rule.policy_verified_at),
            });
          }
        }
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                since,
                rule_pack: packs[0]?.rule_pack ?? null,
                added,
                updated,
                removed,
                note:
                  "变更由人工复核后入库，非平台官方发布流。policy_verified_at 为 null 的条目视为待核对。",
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}
