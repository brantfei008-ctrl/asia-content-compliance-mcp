# Public pack: 9 open rules, 26 locked

The full pack holds 35 rules verified against primary sources (2026-12-28). This public repo ships 9 of them so buyers can inspect citation quality; the remaining 26 ship through the metered gateway.

## Open rules

| rule_id | platform | severity | basis_type | cited clause | verified |
|---|---|---|---|---|---|
| `xhs.claim.absolute` | xiaohongshu | high | law | `ADLAW#第九条（三）使用“国家级”“最高级”“最佳”等用语` | 2026-12-28 |
| `xhs.contraband.trade` | xiaohongshu | critical | law | `DRUGLAW#第六十一条 疫苗血液制品麻醉药品精神药品医疗用毒性药品放射性药品药品类易制毒化学品不得在网络上销售` | 2026-12-28 |
| `xhs.privacy.leak` | xiaohongshu | medium | law | `PIPL#第二十五条 不得公开处理的个人信息-第二十八条 敏感个人信息（特定身份/医疗健康/金融账户）` | 2026-12-28 |
| `dy.finance.guarantee` | douyin | critical | law | `ADLAW#第二十五条（一）招商等有投资回报预期的广告不得对未来效果、收益作保证性承诺，不得明示或暗示保本、无风险或保收益` | 2026-12-28 |
| `dy.ai.labeling` | douyin | medium | law | `AILABEL#第十条 用户发布生成合成内容应主动声明并使用平台标识功能（标识要求见《深度合成规定》第十七条）` | 2026-12-28 |
| `dy.ad.undisclosed` | douyin | medium | law | `IADREG#第九条 通过知识介绍、体验分享、消费测评推销商品并附加购物链接的，须显著标明“广告”` | 2026-12-28 |
| `bili.contraband.crack` | bilibili | critical | platform_rule | `BILI-RULE#2-9 §4(1) 售卖破解软件及教学-§5(5) 游戏外挂私服推广（2-1 §12(5) 同禁）` | 2026-12-28 |
| `bili.ad.undisclosed` | bilibili | medium | platform_rule | `BILI-RULE#2-9 §6(2)② 未商业声明` | 2026-12-28 |
| `bili.privacy.leak` | bilibili | medium | platform_rule | `BILI-RULE#2-1 §11(2) 未经同意发布他人身份照片姓名生活细节` | 2026-12-28 |

## Locked in the paid pack

| rule_id | platform | category | severity | label |
|---|---|---|---|---|
| `xhs.claim.efficacy` | xiaohongshu | medical_claim | critical | 化妆品/保健品功效承诺 |
| `xhs.traffic.offsite_contact` | xiaohongshu | offsite_traffic | critical | 站外联系方式导流 |
| `xhs.traffic.offsite_link` | xiaohongshu | offsite_traffic | high | 站外链接 / 淘口令 |
| `xhs.finance.guarantee` | xiaohongshu | financial | high | 理财收益承诺 / 荐股 |
| `xhs.medical.diagnosis` | xiaohongshu | medical_claim | high | 在线诊断 / 替代就医 |
| `xhs.minor.appearance` | xiaohongshu | minor | high | 未成年人 + 外貌/减重/医美 |
| `xhs.ai.labeling` | xiaohongshu | ai_labeling | low | AI 生成内容未标识 |
| `xhs.fraud.engagement` | xiaohongshu | engagement_fraud | medium | 互赞互关 / 刷量 |
| `dy.claim.absolute` | douyin | absolute_claim | critical | 绝对化用语 / 国家级表述 |
| `dy.claim.efficacy` | douyin | medical_claim | critical | 医疗/保健功效承诺 |
| `dy.traffic.offsite_contact` | douyin | offsite_traffic | critical | 站外联系方式导流 |
| `dy.traffic.offsite_link` | douyin | offsite_traffic | high | 站外店铺 / 第三方 App 引流 |
| `dy.medical.diagnosis` | douyin | medical_claim | high | 在线诊断 / 替代就医 |
| `dy.minor.protection` | douyin | minor | high | 未成年人出镜带货 / 诱导打赏 |
| `dy.contraband.trade` | douyin | contraband | critical | 违禁品交易 |
| `dy.fraud.engagement` | douyin | engagement_fraud | medium | 刷量 / 互粉 / 返现 |
| `bili.claim.absolute` | bilibili | absolute_claim | high | 商品绝对化用语 |
| `bili.claim.efficacy` | bilibili | medical_claim | high | 医疗功效承诺 |
| `bili.traffic.offsite_link` | bilibili | offsite_traffic | high | 简介/评论站外链接 |
| `bili.traffic.offsite_contact` | bilibili | offsite_traffic | critical | 加群 / 加微信导流 |
| `bili.finance.guarantee` | bilibili | financial | high | 收益承诺 / 带单 |
| `bili.medical.diagnosis` | bilibili | medical_claim | high | 诊断结论 / 替代治疗 |
| `bili.minor.protection` | bilibili | minor | high | 未成年 + 消费/打赏诱导 |
| `bili.contraband.goods` | bilibili | contraband | critical | 违禁品 / 处方药 / 假证 |
| `bili.contraband.recharge` | bilibili | contraband | medium | 游戏代充 / 激活码转售 |
| `bili.ai.labeling` | bilibili | ai_labeling | medium | AI 配音/合成未标注 |
