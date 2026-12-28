规则包许可协议 / Rule Pack License
==================================

> 文件名说明：本文件故意不叫 `LICENSE-*`。GitHub 会把任何 `LICENSE*` 文件当作仓库许可证候选，两个口径不同的候选会让侧边栏退回 "Other / NOASSERTION"。双轨关系见 `NOTICE.md`。

适用范围 / Scope
----------------
本协议覆盖规则数据与其核对成果，具体包括：

- `rules/*.json`（规则条目、关键词、正则、`policy_ref`、`policy_source_hint`、`policy_verified_at`）
- `docs/policy-verification.md`、`docs/policy-verification.csv`（逐条条款核对结果）
- `docs/sources.md`（官方入口登记与失效记录）
- `docs/prefill-*.md`（条款定位过程记录）

`src/`、`scripts/`、`tests/` 及构建配置为 MIT 许可，见 `LICENSE`。代码是工具，规则包是产品，两者刻意分开授权。

一、无需付费即可做（Free use）
----------------------------
1. 本地运行本仓库、评估是否值得采购，不限次数。
2. 个人、学术、教学、公益研究用途的非商业使用，需保留 `policy_ref` 与 `policy_source_hint` 字段原样，不得删除出处。
3. 免费额度内的公开 MCP 调用（当前为 50 次/月/密钥），仅限评估与个人创作自检，不得转售或批量代客检测。
4. Fork 代码做二次开发（遵循 MIT），但**规则包内容不得随 fork 一起商用品化**。

二、必须取得商业授权（Commercial license required）
--------------------------------------------------
1. 把本规则包或其检测结果作为付费产品/SaaS/API 对外提供。
2. 将规则包嵌入自有产品或 Agent 工作流，作为对外收费能力的一部分。
3. 代客户批量检测内容（含 MCN、代运营、品牌方合规服务）。
4. 把规则包内容整体或实质性部分（含大段条款映射、核对结果）再发布为另一份合规规则库。
5. 用于训练、微调、评测商业模型或构建商业数据集。

商业授权按订阅或一次性授权提供，具体档位见 `README.md` 定价表；企业内网部署与 OEM 单独谈。

三、不允许（Prohibited）
-----------------------
1. 删除、伪造或改写 `policy_verified_at` 与 `policy_ref` 后分发，使人误以为出处未经核对或出处为其他条款。
2. 以本规则库名义对外承诺「平台官方判定」或「法律意见」。本规则库是静态匹配工具，判定权在平台与监管机关。
3. 将规则包内容用于规避平台审核、批量生产违规内容。

四、免责（Disclaimer）
--------------------
规则库为公开可查条款的整理与工程化，不构成法律意见，也不代表任何平台的官方立场。条款会变，`policy_verified_at` 记录的是核对日期，不保证持续有效；使用者应自行复核并承担使用后果。

---

Summary (EN): code is MIT; the rule packs, clause citations and verification
records are source-available for evaluation and non-commercial use only.
Commercial use — reselling checks, embedding into a paid product, bulk
agency screening, republishing the pack, or training models on it — requires
a commercial license. Do not strip `policy_ref` / `policy_verified_at`
before redistributing.
