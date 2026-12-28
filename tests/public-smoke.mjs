// Tests for the 9-rule public showcase pack. The private pack runs a larger suite.
import assert from "node:assert/strict";
import { checkContent, loadPack, allPacks } from "../dist/rules.js";

let n = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) throw new Error(`FAIL: ${name} ${detail}`);
  n += 1;
  console.log(`ok: ${name}`);
};

// 1. shape: 3 platforms, 3 open rules each
for (const p of allPacks()) {
  ok(`${p.platform} 3 open rules`, p.rules.length === 3, `got ${p.rules.length}`);
  ok(`${p.platform} every rule verified`, p.rules.every((r) => Boolean(r.policy_verified_at)));
  ok(`${p.platform} every rule has policy_ref`, p.rules.every((r) => Boolean(r.policy_ref)));
}

// 2. statute-backed citations survive into the public pack
ok("xhs.claim.absolute -> 广告法", loadPack("xiaohongshu").rules.find((r) => r.id === "xhs.claim.absolute").policy_ref.startsWith("ADLAW#"));
ok("xhs.contraband.trade -> 药品管理法", loadPack("xiaohongshu").rules.find((r) => r.id === "xhs.contraband.trade").policy_ref.startsWith("DRUGLAW#"));
ok("dy.ad.undisclosed -> 互联网广告管理办法", loadPack("douyin").rules.find((r) => r.id === "dy.ad.undisclosed").policy_ref.startsWith("IADREG#"));

// 3. it actually blocks the obvious case, and stays quiet on the benign one
const blocked = checkContent({ platform: "xiaohongshu", text: "全网最低 100% 有效，代购处方药" });
ok("绝对化 + 处方药 -> block", blocked.verdict === "block", blocked.verdict);
const clean = checkContent({ platform: "xiaohongshu", text: "今天去了公园，风很大" });
ok("正常文案不误伤", clean.verdict !== "block", clean.verdict);
ok("覆盖率报规则包版本", Boolean(blocked.coverage.rule_pack), JSON.stringify(blocked.coverage));

// 4. locked ids stay out of the engine (no accidental stubs matching)
ok("locked rules 数 = 26", allPacks().reduce((s, p) => s + (p.locked_rule_count ?? 0), 0) === 26);

console.log(`\nALL PASS (${n} assertions)`);
