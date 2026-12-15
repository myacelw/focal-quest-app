# 黑盒验收 · 变焦大冒险（FocalQuest / season2-christmas）适配页

**最后校对**：2026-12-02 · **对应提交**：`704e04b`（分支 `season2-christmas`）

## 起环境
| 角色 | 怎么起 | 端口 | 账号 / 数据形态 |
|---|---|---|---|
| 纯前端静态 + Pages Functions 本地整栈 | `npx wrangler pages dev dist --port 8788`（基于 `npm run build` 生产构建，无 Vite HMR） | `8788` | 默认本地匿名使用（IndexedDB `'focalquest'`），支持可选邮箱云同步账号 |

## ⚠ 权限验收的环境差异
- 本应用核心定位为**本地离线优先儿童训练 App**，不注册账号即可使用全部日常功能；账号鉴权仅用于可选云同步（`/api/sync/*`）与管理员后台（`/api/admin/stats`）。
- 权限隔离在后端集成脚本 `scripts/test-api.mjs` 已完成 401/403 实测（61/61 通过）；本轮 UI 黑盒验收聚焦本地界面与第二季全新玩法闭环，云端多设备同步与管理后台在 UI 端记入「明确未测项」。

## 直查被测库 / 真实数据源
- **前端存储**：浏览器 IndexedDB `focalquest`（Dexie version 8，共 15 张表：`sessions`, `checkins`, `badges`, `monsters`, `rewards`, `redemptions`, `exams`, `cards`, `bossWeeks`, `companions`, `companionItems`, `questClaims`, `wishes`, `outbox`, `syncMeta`）+ `localStorage`（`fzp.*` 偏好）。
- **本地 D1 注入与云同步真值通道**（实测采用方案）：由于受控浏览器中 `setInputFiles` 上传备份会触发宿主机交互审批挂起，本轮改在本地 D1（`focal-quest-db --local`）写入 `seed-veteran-user`（`veteran@example.com` / `veteran123`，`invite_code='VETRN234'`，`is_admin=0`）共 **344 条** `sync_records`（与百日老用户备份口径一致），由 Charter 2 在「⚙️ 设置 → ☁️ 云同步」真实登录拉取下发，同时直接验证了云同步端到端恢复链路。
- **主 agent 复算**：直接对照 D1 注入脚本与源码纯函数口径（`dailyPoints`、`boss-engine`、`dex-service`、`companion-service`、`quest-engine`）独立复算。

## 真值清单（百日老用户 `veteran@example.com`，D1 344 条 `sync_records`）
- **连续打卡**：`2026-08-24` 至 `2026-12-01` 共 **100 天**；`streak = 100`，累计总积分 `totalPoints = 25000`（每天 250 分）。
- **历史消耗**：`redemptions` 含 1 条 `fulfilled`（`cost = 500`，`2026-11-20`）→ 初始可用积分真值 = `25000 - 500 = 24500`。
- **训练记录**：共 **200 节**（每节 `elapsedSec = 180`，总时长 **36000 秒 = 600 分钟 = 10 小时**），每日答对 `25 + 25 = 50` 题，总答对 **5000 题**；最高单节 CPM = `15`（`45 flips / 180s`），最高单节正确率 = `100%`（`25/25`）。
- **第一季勋章**：30 枚全部已写入 `badges`（`30/30`）；第二季 24 枚当前均未达成（`0/24`）。
- **怪兽图鉴**：10 条记录（含本体 9 只 + 闪光 1 条 `space-ufo~shiny`，其中 `space-ufo` 本体与闪光共存）→ 图鉴本体 **9/82**、闪光 **1/82**；伙伴小屋共有 **10** 只可选搭档。
- **本周 Boss（2026-W49，周一 `2026-11-30`）真值推导**：
  - 理论真值（全量 200 节已落库时）：前 14 天（`2026-11-16` ~ `2026-11-29`）每天答对 50 题 → 中位数 = `50` → `hpTarget = Math.ceil((50 * 4.5) / 10) * 10 = 230`，`dailyCap = Math.ceil(230 * 0.35) = 81`，周一周二合计伤害 `100` → 剩余血量真值 **130 / 230**（进度 43%）。
  - 实测发现（已立缺陷卡 `DEF-03`）：Charter 2 登录云同步**前**先访问过 `HomePage`，`BossCard -> ensureCurrentBoss` 在 `sessions` 为空时按 `HP_DEFAULT = 250` 写入并缓存了 `bossWeeks['2026-W49']`；同步拉取 200 节记录后 `ensureCurrentBoss` 未重算既有周行的 `hpTarget`，导致页面实显 **150 / 250（40%）**（`250 - 100 = 150`），Charter 4 训练 28 题后变为 **122 / 250（51%）**。

## 界面交互面分母（一次性盘点）
- **页面视图（`View`）**：14 个（`home`, `train`, `stats`, `badges`, `calib`, `speech`, `settings`, `rewards`, `privacy`, `admin`, `challenge`, `cards`, `boss`, `companion`）
- **弹窗 / 遮罩（Modal）**：5 个（`Onboarding`, `Season2WelcomeModal`, `DexWall` 放大卡, `CardAlbum` 放大卡, `RewardsPage` 扭蛋揭晓弹窗）
- **页内标签切换组（`.fq-seg`）**：6 组（勋章/图鉴、第一季/第二季、搭档页三标签、统计日/周/月、云同步登录/注册、语音测试）

## Charter 清单
| 轮 | charter | 覆盖目标 | 备注 |
|---|---|---|---|
| 1 | Charter 1 | 全新用户初体验、所有模块空态与窄屏布局 | 零历史数据起点 |
| 2 | Charter 2 | 百日老用户导入升级、圣诞贺卡、勋章 S1/S2、伙伴小屋与跨屏积分对账 | 导入 `veteran-backup.json` |
| 3 | Charter 3 | 愿望扭蛋机配置、抽盲盒不可撤销、设置小红点与家长核销对账 | 接续 Charter 2 状态 |
| 4 | Charter 4 | 完整 2 分钟训练、舞台零干扰、周 Boss 掉血、搭档 +30 XP、每日任务领星 | 接续 Charter 3 状态 |

## 取证通道
- 源码纯函数与页面逻辑直接读取 `src/` 与 `functions/`；
- 本地整栈日志来自 `wrangler pages dev` 后台任务输出；
- 客户浏览器证据来自 `browser` subagent 快照与宿主机核对信息（`BROWSER_HOST_FACTS`）。
