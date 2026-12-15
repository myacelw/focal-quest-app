# Wave B 第二季伙伴/任务/Boss 走读

> 审计日期：2026-12-15 · 分支 `season2-christmas`（HEAD `8e2c16f`）
> 方法：只读代码走读（read/grep）+ 只读单测（`npx vitest run`，6 个 S2 相关测试文件 26 条用例通过）。未改动任何业务代码/测试/配置，未运行 build/dev/db:*。
> 结论口径：先核实代码与文档再落笔；`CLAUDE.md` 中已有的「现已确认且接受」的缺口不重复计为新缺陷。

## 覆盖清单

| 模块 | 文件 | 结论摘要 |
|---|---|---|
| 伙伴定义/数值 | `src/companion/companion-defs.ts`、`companion-math.ts` | 9 只搭档、26 件装扮（含 1 件免费房 + 1 件礼物帽）、等级门槛/XP 常量已读；无「同款模型跨世界共享 owned」实现（全局 item id 即天然共享，见「无问题」） |
| 伙伴服务 | `src/companion/companion-service.ts` | 领养区、养成、喂食、商店、赠品、已加冕集合全部逐行读 |
| 伙伴 UI | `CompanionRoomPage.tsx`、`CompanionAvatar.tsx`、`TrainingCompanionBuddy.tsx`（含训练页挂载点） | 刷状态/喂食/购买/装扮/切换搭档/皇冠页；Hero 动画与计时器 |
| 任务 | `src/quests/quest-engine.ts`、`quest-service.ts`、`QuestBoardCard.tsx` | 每日 3 条、信号、领取、周宝箱、周进度 |
| Boss | `src/boss/boss-engine.ts`、`boss-service.ts`、`BossCard.tsx`、`BossHallPage.tsx` | 选怪、HP 目标、35% 上限、周伤害、击败记录、战绩 |
| 勋章 | `src/badges/badge-defs.ts`（S2 段）、`badge-service.ts`、`evaluate.ts`、`stats-derive.ts` | S2 实际 **24 枚**（非任务书写的 36），阈值逐条核对 |
| 接线 | `src/Season2WelcomeModal.tsx`、`src/HomePage.tsx`、`src/App.tsx`、`src/training/TrainingPage.tsx`（结算/完成页调用点） | 弹窗、首页卡片、View 路由、结算链路 |
| 存储/同步 | `src/data/db.ts`、`src/sync/merge.ts`、`migrate-fields.ts`、`sync-keys.ts`、`engine.ts`、`src/data/api.ts` | 新 kind 分派、时间字段、UUID 自然键 |
| 重置/清空 | `src/reset/reset.ts` | 13 张表清空；localStorage 保留 |
| 文案 | `src/i18n.tsx`（S2 相关 key + 脚本核验 716 个 key 无缺失） | 中英文案齐全；部分文案未提示上限/缺分（见发现） |
| 旧审计复验 | `docs/testing/blackbox-2026-12-02`、`docs/testing/blackbox-adapter.md` | 逐条核对 DEF-03/08/09/10/11/14 现状 |

## 发现

### W-B-01 搭档 XP 跨设备合并取 max 而非累加，离线两端的 XP 永久丢失
- **级别**：High
- **位置**：`src/sync/merge.ts:67-72`
- **证据**：
  ```ts
  // 搭档养成：xp 只增不减（取较大值），相等时比较最早 crownedAt，最后回落 LWW
  const remoteXp = num(remote.payload.xp) ?? 0
  const localXp = num(local.xp) ?? 0
  if (remoteXp > localXp) return { op: 'put' }
  if (remoteXp < localXp) return { op: 'skip' }
  ```
  `src/companion/companion-service.ts` 的 `grantCompanionXp` 是在**本地旧值**上 `prevXp + delta` 再写整行 `xp`，没有事件账本；`src/sync/merge.test.ts:119-124` 还把「xp 取较大值」写成了断言（`low{xp:30}` vs `high{xp:60}` → `put`/`skip`）。
- **触发场景**：iPad 与手机都离线。iPad 当天训练完成 +30 XP，手机喂食 +20 XP。两端各自把 `xp` 从 60 写成 90 / 80 并推云；LWW/取大合并后落库为 90，另一边那次 +20 被静默吞掉。反之亦然。
- **影响**：养成等级、加冕（600 XP）、S2 的 crown-1/3/8 勋章全部被拖慢甚至永不到达；孩子看到「喂了没涨/白喂」。每次跨设备离线都会复现，不是边角场景。这不是「xp 只增不减」的语义能解释的：单端确实只增不减，多端硬合并时是丢增量。
- **建议**：把 XP 做成可累加的事件（如 `companion_xp` 记录或复用 quest/checkin 派生的基础），合并时对增量求和；至少要意识到当前规则是「取大」，并在文档/产品上明确接受。若暂不改，至少在 test 注释里写明这是已知损失。
- **置信度**：高（行为确定）；「是否接受」为中（测试已锚定取大，说明设计时考虑过，但未见文档说明损失可接受）
- **测试锚定**：是。`merge.test.ts:119-124` 锚定了「取较大值」——测试把有损合并固定成了预期，属于「测试掩盖缺陷」的一类。

### W-B-02 每日任务集合由可变累计分派生，领取 id 却按位置编号；跨阈值/跨设备会错位或静默失败
- **级别**：Medium
- **位置**：`src/quests/quest-engine.ts:73-94`、`src/quests/quest-service.ts:37-41,89,103-115`、`src/quests/QuestBoardCard.tsx:30-39`
- **证据**：
  ```ts
  // quest-engine.ts:74-81
  const pool: QuestType[] = ['accuracy', 'combo', 'reaction', 'challenge']
  if (unlockedGameSkins.length > 0) pool.push('skin')
  ...
  const second = rest[(h >>> 4) % rest.length]
  // quest-service.ts:89
  const id = `d-${dateStr}-${index}`
  // quest-service.ts:103-115（提交时重新读取并重算）
  const quests = pickDailyQuests(dateStr, unlockedGameSkins)
  const pos = quests.findIndex((q) => q.index === index)
  if (pos === -1 || !doneFlags[pos]) return { claimed: false }
  ```
  首页 `getQuestBoardState` 在挂载时用当时的 `lastCheckin.totalPoints` 算一份任务（`quest-service.ts:37-41`），`QuestBoardCard.tsx:20-23` 只在挂载时刷新；`claimDailyQuest` 在事务里又用**当时最新**的 `lastCheckin.totalPoints` 重算一遍。领取记录 id 只含日期和位置下标 `index`，不含任务类型。
- **触发场景**：
  1. 首页卡片已渲染（未解锁 1000 分皮肤，任务为 accuracy/combo…），期间孩子在另一台设备完成训练并把打卡同步下来（或本机完成另一轮使累计分跨过 `SKIN_UNLOCK_THRESHOLDS` 的 1000/2500/4000）。此时 `pool` 多出 `'skin'`，长度 4→5，同一天 `index=1/2` 对应的任务类型改变。孩子点「领 ⭐+1」提交的是旧卡片上显示的那条任务；`claimDailyQuest` 用新集合校验，可能直接 `return { claimed: false }`（UI 无任何提示，`QuestBoardCard.tsx:33-38` 只在成功分支做任何事），也可能把 `d-日期-1` 记成另一条已完成的任务——之后旧卡片再点就显示「已领」但领的其实是另一条。
  2. 两台设备 `totalPoints` 不同（离线/未及时同步），同一天看到的任务不同；A 领了 `d-日期-1`（accuracy），B 的帖子 `d-日期-1` 是 combo，B 完成后点领取直接落到已有的 claimed 行 → 返回 `{claimed:false}` 无提示；并发的另一条任务反而领不了（同一 id 被占）。
- **影响**：轻任务「看得见但点不动 / 领到别的任务」；任务与当日展示不一致，周星星与周宝箱进度受影响；用户会以为按钮坏了。任务类型/进度不由云端同步（见 W-B-06），跨设备本来就不一致，这个 id 设计把不一致放大成数据错位。
- **建议**：`pickDailyQuests` 不要在固定 4/5 候选上按「是否有解锁皮肤」改池长——把 `'skin'` 恒放进池（未解锁时给空 skin 或回退），或让每日任务完全由日期决定；领取行记录 `type`（及 `skinId`），领取时按 `id` 里含类型来校验，或直接用展示快照判定。补测试：模拟 pool 长度变化/累计分变化后领同一天两条任务。
- **置信度**：高（逻辑确定）；场景 1 在「首页常驻 + 另一设备同步/再练」下触发，单设备在首页与训练页之间切换会重新挂载所以触发面较窄
- **测试锚定**：部分。`quest-service.test.ts:49,75` 只测了领取 id 幂等与周宝箱，`quest-engine.test.ts:29-39` 用固定 `['space','shrine']` 与 `[]` 各测确定性，但没有覆盖 pool 长度在一天内变化。

### W-B-03 周 Boss 只在「被读取的当前周」结算，跨周后上周的击败永远不落库
- **级别**：Medium-High
- **位置**：`src/boss/boss-service.ts:19-51,54-76`
- **证据**：
  ```ts
  // boss-service.ts:32 只更新当前 existing 且未击败的行
  if (existing.defeatedAt === undefined && hasPriorSamples && existing.hpTarget !== hpTarget) { ... }
  // boss-service.ts:57-64 只对 row.weekKey（= 当前周）计算
  const damage = computeWeekDamage(sessions, row.weekKey, row.hpTarget, todayStr)
  if (damage.defeated && row.defeatedAt === undefined) {
    row = { ...row, defeatedAt: now }
  ```
  `getBossSnapshot` 只 `ensureCurrentBoss(todayStr)` 取当前周行；没有任何地方扫历史周行（`listBossDefeats` 只读 `defeatedAt`，不会结算）。
- **触发场景**：
  1. 孩子在周日完成右眼训练，`TrainingPage.tsx` 的完成页在右眼结束、点「完成这一轮」时才调用 `getBossSnapshot`（`TrainingPage.tsx:399`）。如果答对伤害已足以击败 Boss，但孩子没点那个按钮（直接关 App/切到别的页面），当天 session 已由 finish effect 落库，Boss 行却没有 `defeatedAt`；周一再进首页只结算新一周，上周这一行永远停在 `defeatedAt=undefined`。
  2. 周日的训练记录在周一才通过云同步/备份恢复拉到本机：同理，上周 Boss 永不标记击败。
  3. 连续两周都打了 Boss 但某周从未打开过首页（只有训练页）也会漏。
- **影响**：Boss 击败记录、`bossDefeats/bossStreak` 勋章、BossHall 战绩墙漏记；击败奖励/「新击败」提示错失。孩子确实击败了却得不到记录。
- **建议**：把「结算上一周（甚至最近若干周）」纳入 `getBossSnapshot`/`listBossDefeats` 的前置步骤：对每个有 sessions 且 `defeatedAt===undefined` 的周行重算 `computeWeekDamage` 并落 `defeatedAt`；或干脆让击败状态从 sessions 派生（行只缓存 hpTarget）。补测试：上周用满伤害 -> 周一调 `getBossSnapshot` 后上周行应 defeated。
- **置信度**：高（代码路径确定）；触发频率中（依赖跨周时未点按钮或数据后到）
- **测试锚定**：否（现有 boss-service.test 只测当前周）。

### W-B-04 BossCard/BossHall 挂载后不刷新：同步拉回历史后仍显示错误血量/目标（DEF-03 的残余）
- **级别**：Medium
- **位置**：`src/boss/BossCard.tsx:11-13`、`src/boss/BossHallPage.tsx:17-23`、`src/App.tsx:84`（同步时机）
- **证据**：
  ```ts
  // BossCard.tsx:11-13
  useEffect(() => {
    void getBossSnapshot(toDateStr(new Date())).then(setSnap)
  }, [])
  ```
  BossHall 同样是空依赖 `useEffect`；`HomePage.tsx:203` 的 `<BossCard onOpen={onOpenBoss}/>` 在首页常驻，不随同步完成、窗口聚焦、日期变化重新取快照。
- **触发场景**：已修好的服务层逻辑（`boss-service.ts:32` 在有历史样本时把 hpTarget 从 250 改成 230）在 UI 看不到：App 启动时首页先挂载、`ensureCurrentBoss` 以空本地 sessions 建 250 的行；随后 `startSync` 拉回历史，服务层不会主动再跑；`BossCard` 不重挂载，显示仍是 250/每日上限 88，只有离开首页再回来才变 230/81。同理跨零点/跨周（周日→周一）首页常驻时仍显示上周 Boss 与血量，直到重挂载；BossHall 也冻结在打开那一刻。
- **影响**：DEF-03 的「首页血量与真实不一致」在「启动即首页 + 后台同步」路径上仍然存在；跨周后首页还挂着旧 Boss/旧血量，BossHall 上上周数据不更新。
- **建议**：让两张卡订阅同步完成事件（或 `syncMeta` 版本变化）、`visibilitychange`/`focus`、以及按 `toDateStr(new Date())` 的日期变化触发重取；或者把 `getBossSnapshot` 的取数放进 `onRewardChanged`/Home 的 refresh 链里。
- **置信度**：高（代码路径确定）
- **测试锚定**：部分。`boss-service.test.ts` 有「同步后重算 hpTarget」测试，但测的是服务层，没有 UI 刷新契约，测试通过掩盖了 UI 侧的同类缺陷。

### W-B-05 周宝箱/任务在跨周时冻结且不作废：上周未领的 500 分永久拿不到，跨周后仍可能按旧日期领取
- **级别**：Medium
- **位置**：`src/quests/QuestBoardCard.tsx:20-23,32,43`、`src/quests/quest-service.ts:145-194`
- **证据**：
  ```ts
  // QuestBoardCard.tsx:20-23
  async function refresh() { setBoard(await getQuestBoardState(toDateStr(new Date()))) }
  useEffect(() => { void refresh() }, [])
  // :32 / :43 用的都是挂载时算出的 board.todayStr / board.weekKey
  const res = await claimDailyQuest(board.todayStr, idx)
  const res = await claimWeeklyChest(board.weekKey)
  ```
  `claimWeeklyChest` 只校验该 `weekKey` 的星星数 ≥10 且未领过，不校验「是否本周」。
- **触发场景**：
  1. 周日晚上首页常驻，过了零点（或周一早上 App 未杀进程回前台）：卡片仍显示昨天/上周的进度与宝箱按钮；点「开宝箱」会用上周 `weekKey` 成功领取（服务端允许，没问题），但之后 `refresh()` 会刷新到新一周，新一周的宝箱按钮得再等重新挂载；如果没点，周一以后再也看不到上周宝箱——上周 10⭐ 换的 500 分没有任何过期提醒或补领入口，永久丢失。
  2. 跨零点未刷新时点任务「领」：用旧的 `board.todayStr` 提交昨天任务——昨天的已完成任务会直接 `claimed:false`（已领过）且无提示；昨天的任务今天做也可能因为 `readDaySignals(dateStr)` 返回空而失败。
- **影响**：上周已攒满但没及时开箱的 500 分 + 50 XP 永久损失；跨周时首页卡片状态误导。
- **建议**：周宝箱在 `getQuestBoardState` 里提供「上周宝箱待领」入口（或结算时自动发放/提示）；卡片订阅日期/周切换重取；`claimWeeklyChest` 明确只允许当前周或上一周，并在服务层给出不可领原因，UI 显示失败提示。
- **置信度**：高（逻辑确定）；触发依赖家长/孩子跨周没打开首页
- **测试锚定**：否（无跨周/过期测试）。

### W-B-06 3 类轻任务信号只存 localStorage：不落库、不随备份/同步走；清空数据后信号残留可白领
- **级别**：Medium-Low
- **位置**：`src/quests/quest-engine.ts:46-61`、`src/reset/reset.ts:8-33`
- **证据**：
  ```ts
  /** 上报当日轻任务信号（纯 localStorage，不写 Dexie，不触碰云同步或挑战页契约） */
  export function recordQuestSignal(dateStr, patch) { ... lsSet(QUEST_DAY_KEY, JSON.stringify(next)) }
  ```
  `resetTrainingData` 清空 13 张 Dexie 表但保留 localStorage（注释「保留 localStorage 设置」），`fzp.questDay` 与 `fzp.s2WelcomeSeen` 不在清理范围。
- **触发场景**：
  1. 考核池里 `combo`（连对 15）、`skin`（穿某皮肤训练）、`challenge`（限时挑战）三条不来自 sessions，而是 localStorage 信号，因此：换设备/备份恢复到新设备后，今天已完成的这三类任务无法领取（信号不在）；`resetTrainingData` 之后 `questClaims` 清空但 `fzp.questDay` 仍在——当天已满足的 combo/skin/challenge 立刻又能领一遍（仅清空数据这一个明确动作后出现，算低危）；反过来清空后 `fzp.s2WelcomeSeen` 仍在，已经送过的圣诞帽被清掉后不会再送。
  2. 任何清浏览器存储/换浏览器的操作都会让当天的 combo/skin/challenge 进度归零（虽然 `fzp.questDay` 是纯本地，不受支持）。
- **影响**：跨设备/恢复备份后当天的轻任务进度缺失、任务无法完成；清空数据后残留信号与已清空的任务表不一致。
- **建议**：把这三类信号纳入 Dexie 或由 sessions/checkins 派生（例如 combo 已由 session 内 maxCombo 落库则直接从 sessions 派生；skin 已由 session 的 skinId 派生；challenge 可落一行当日标记），至少让「今日信号」与 `questClaims` 同生命周期；`resetTrainingData` 顺带清理 `fzp.questDay`/`fzp.s2WelcomeSeen`（或明确在产品上说明赠品不重发）。
- **置信度**：高（代码确定）
- **测试锚定**：否（`quest-engine.test.ts` 测的是 localStorage 读写本身）。

### W-B-07 第二季欢迎弹窗在矮屏/横屏上无滚动，CTA 可能被裁掉且无法关闭
- **级别**：Low
- **位置**：`src/Season2WelcomeModal.tsx:33-45,83-91`
- **证据**：外层 `position: fixed; inset: 0; display: grid; placeItems: center; padding: 18`，内层 `maxWidth: 380` + 5 行 feature 列表 + 按钮，**没有 `overflow:'auto'` / `maxHeight`**；领取前只有唯一一个 `s2welcome.cta` 按钮，没有关闭按钮。`App.tsx:90-95` 渲染该弹窗，并带 `backdropFilter`。
- **触发场景**：手机竖屏 + 系统字体较大、或横屏/矮窗口下（旧审计文档里也出现过矮屏弹窗被裁的同类问题），卡片总高超过视口，`placeItems:center` 让内容上下同时溢出且无滚动，按钮落到视口外，此时既不能领取也没有跳过/关闭按钮，只能杀进程。`zIndex:60` 且无返回键处理。
- **影响**：老用户首次进 S2 被卡在无法操作的弹窗（除非关闭应用）；这不是审美意见，是可复现的不可操作态。
- **建议**：外层加 `overflowY:'auto'`、内层 `maxHeight:'calc(100dvh - 36px)'` 并允许滚动；或给弹窗加关闭/稍后按钮（但要注意 W-B-09 的新用户判定与赠品一致性）。需在 375×667 与小高度视口实测。
- **置信度**：中（从样式推导确定；需要浏览器确认具体裁切视口）
- **测试锚定**：否（无渲染测试）。

### W-B-08 喂食/任务反馈的 UX 缺口：缺分被禁用却不说原因、上限只在已喂后说明、失败全部静默
- **级别**：Low
- **位置**：`src/companion/CompanionRoomPage.tsx:68-82,213-222`、`src/quests/QuestBoardCard.tsx:30-50`
- **证据**：
  ```ts
  // CompanionRoomPage.tsx:213-215
  disabled={!state || state.fedToday || available < SNACK_COST || busy}
  // :68-72 失败分支没有 else，没有 setMsg
  const res = await feedDailySnack(state.monsterId, toDateStr(new Date()))
  ```
  `comp.feedBtn` 只写「喂每日零食（{cost} 分，+{xp} 亲密度）」，没有任何文案说明**全小屋每日 1 次**（`comp.fedTodayBtn` 是喂完才出现）；`available < 500` 时按钮直接禁用，没有像商店那样显示「积分不够」（`reward.notEnough`）；`onFeed` 返回 `already-fed` / `no-points` 时静默（只有 `onBuy` 有失败提示）。`QuestBoardCard.onClaimQuest/onOpenChest` 失败分支也没有提示，且按钮无 `busy` 禁用态（快速连点会发两次请求，幂等只是靠服务端兜住）。
- **触发场景**：家长/孩子看到灰色喂食按钮不知道为什么；积分不足时点了没反应；网络/事务失败时点头无反应；任务领取因 W-B-02 失败时页面无任何文字。
- **影响**：可解释性差，孩子反复点、以为有 bug；旧审计 DEF-09/DEF-14 中「全局限 1 次不可见」的问题仍在（仅喂完后的文案补了一句）。
- **建议**：喂食按钮下方在 `available < SNACK_COST` 时复用 `reward.notEnough`；在喂食按钮/标题旁常显「每天全小屋限 1 次」；`onFeed` 给失败分支加提示（already-fed/no-points）；任务领取/开箱加 `busy` 与失败提示（服务层返回失败原因枚举）。
- **置信度**：高（代码确定）
- **测试锚定**：否。

### W-B-09 返回用户在新设备/清空本地库后会被当成新用户：不弹 S2 欢迎、圣诞帽被静默发放
- **级别**：Low
- **位置**：`src/App.tsx:70-80`
- **证据**：
  ```ts
  if (showOnboard || lsGet('fzp.s2WelcomeSeen')) return
  void Promise.all([db.sessions.count(), db.checkins.count()]).then(([sessions, checkins]) => {
    if (sessions > 0 || checkins > 0) { setShowS2Welcome(true) }
    else { lsSet('fzp.s2WelcomeSeen', '1'); void grantGiftItem('hat-santa') }
  })
  ```
  这个 effect 在 `App` 挂载即跑，**早于首次云同步拉取**；判定「老用户」只看本地 `sessions/checkins` 行数。
- **触发场景**：老用户换设备、重装、清浏览器数据后首次打开：本地 sessions/checkins 都是 0，于是被当新用户——`s2WelcomeSeen` 被写死，不弹 S2 欢迎（同步拉回历史后也不再弹），圣诞帽被静默写进本地（同步后会正常拥有）。结果不是数据丢失，但老用户在新设备上看不到欢迎与 5 大玩法速览，后续也无法补看（本地标记已写）。另外若同步失败/离线，欢迎永远不出现。
- **影响**：S2 引导触达缺失；与 W-B-07/W-B-08 叠加时体验不一致（不同设备一个弹窗、一个不弹）。
- **建议**：把「是否老用户」的判定推迟到首次同步完成之后（或同时看 syncMeta 是否首次注册），并在判定完成前不要写死 `s2WelcomeSeen`；补一条「已有云端历史但本地为空」的测试。
- **置信度**：高（代码顺序确定）
- **测试锚定**：否。

### W-B-10 「训练完成 +30 XP」只在当日首次打卡时发，second round 与 already 轮次为 0
- **级别**：Low（契约/需求待确认）
- **位置**：`src/training/TrainingPage.tsx:429-458`
- **证据**：`grantCompanionXp(compId, XP_ON_CHECKIN, Date.now())` 只在 `result.outcome === 'checked-in'` 分支内调用；同一天再练一轮 `doCheckIn` 返回 `already`，走 `:426-458` 之外，不触发 XP；`below-goal` 分支也不发。`comp.checkinXp` 文案是「今日打卡 +30 亲密度」。
- **触发场景**：孩子一天练两轮、第二轮完成（`already`）→ 搭档没有 XP；一天只练一轮但未达门槛（`below-goal`）→ 也没有 XP。
- **影响**：若产品口径是「每次训练完成 +30 XP」（任务书原文），则当前实现漏发；若口径是「每天首次打卡 +30 XP」，则文案/文档应统一。`quest-engine` 对 checkin 任务也只在 `checkedInToday` 为真时算完成，与现状一致。
- **建议**：与产品确认口径；若是按日，明确文案「今日打卡 +30」并补文档；若按次，把发放点移到 session 完成处并防重（需要与每日一次的设计对齐）。
- **置信度**：高（行为确定）；是否算缺陷为「中」
- **测试锚定**：否（无对应测试）。

### W-B-11 多端离线同时购买/喂食会重复扣分（与已接受的兑换超额同类）
- **级别**：Low（已知缺口同类，不计为新漏洞）
- **位置**：`src/companion/companion-service.ts:158-228,235-277`
- **证据**：`feedDailySnack` 的「今日已喂」检查、`buyCompanionItem` 的「已拥有」与余额检查都只在本地事务里；两台设备各自离线各买一次同一件装扮 → 两条 `redemption`（各扣一次分），`companionItems` 行 id 相同合并为一条 → 多扣一份。跨设备同时喂食也会各扣 500、各 +20 XP（XP 合并还会取大，见 W-B-01）。
- **影响**：积分被多扣一次；与 CLAUDE.md 已知缺口「两台设备离线各兑换一次会超额（余额校验纯本地）」属同一类，但 S2 把它扩到了日常喂食/装扮。
- **建议**：在已知缺口清单里补上 S2 的喂食/装扮同类风险，或购买前依赖同步后的余额校验；`redemption` 兑换记录里的 shop/snack 可用自然键去重（如 `kind:date:itemId`）来避免双扣。
- **置信度**：中（机制确定；多端同时操作概率中低）
- **测试锚定**：否。

## 测试与契约缺口

1. `src/sync/merge.test.ts:119-124` **锚定了 companion XP 取较大值**——这是有损合并，测试把损失固定成了预期（W-B-01）。如果选择修复，需要同时改这条断言。
2. `src/quests/quest-engine.test.ts:29-39` 用固定 `['space','shrine']` 与 `[]` 分别验证确定性，但**没有覆盖 pool 长度 4↔5 在同一天变化**；`quest-service.test.ts` 的双击幂等用例在相同状态下并发两次调用，覆盖不到 W-B-02 的「展示快照 ≠ 领取时重算」。
3. `src/boss/boss-service.test.ts` 有「同步拉回历史后 hpTarget 由 250 重算」断言，但只在服务层；**没有 UI 刷新契约**（W-B-04），BossHall/BossCard 空依赖 `useEffect` 无人测。
4. **没有跨周测试**：上周未领宝箱、Boss 跨周结算、旧周 `defeatedAt` 永久缺失（W-B-03/W-B-05）均无覆盖。
5. **没有 S2 文案/交互断言**：喂食禁用原因（缺分）、全小屋每日 1 次提示出现在「喂之前」、任务领取失败提示、弹窗在矮视口的可滚动性——现有测试都不涉及。旧审计 DEF-09 的「全局 1 次不可见」在当前 i18n 中只在**已喂后**的 `comp.fedTodayBtn` 出现，喂之前仍不可见。
6. **没有「清空数据后 localStorage 残留」的测试**（W-B-06）；`reset.ts` 只清表这一行为是否正确取决于产品口径，测试也缺。
7. 计数器口径：任务书说 36 枚 S2 勋章，代码实际 **24 枚**（S1 30 枚，合计 54）。建议主代理统一口径/文档（这是文档与实现的口径差，不是代码缺陷）。

## 已确认无问题的关键点（简短）

- **35% 伤害上限与 HP 目标**：所有 Boss 展示入口（BossCard/BossHallPage/TrainingPage 的 BossReportCard）都只用 `boss-engine.ts` 的 `computeWeekDamage`（`dailyDamageCap=ceil(hpTarget*0.35)`，`rawByDay` 按周内日期求和再 cap，`totalDamage=min(hp,Σ)`），未发现绕过的入口；`computeBossHpTarget` 的前 14 天中位数 ×4.5，取整到 10，钳制 [120,2000]，无样本默认 250；`weekKeyOf`/`mondayOfWeek`/`datesInWeek` 均本地日期、周一到周日一致。
- **幂等与事务**：`claimDailyQuest`（questClaims+companions 同事务、已有 id 直接返回）、`claimWeeklyChest`（同事务）、`feedDailySnack`（checkins/redemptions/questClaims/companions 同事务，含「今日已喂」与余额校验）、`buyCompanionItem`（redemptions+companionItems 同事务）均做了重复/余额防护；快速双击由事务 + 已有 id 兜住。
- **伙伴/装扮 owned**：`companionItems` 以全局 item id 为键，9 只搭档共享同一套已拥有装扮与同一套穿戴（`CompanionEquip` 是一份全局 hat/face/body/aura/room），不存在「某只搭档的装扮在另一只上不可用」的分裂状态。
- **S2 勋章**：实际 24 枚，阈值与 `stats-derive.ts` 字段一一对应（boss/bossStreak/crownedCompanions/questChests 均从新表派生）；`syncBadges` 读全量新表；gift/chest 奖励重复触发不会重复解锁（badge 行有主键）。
- **同步新 kind**：`src/sync/merge.ts`、`src/sync/sync-keys.ts`、`src/sync/migrate-fields.ts`、`src/sync/engine.ts`、`src/data/api.ts`、`functions/lib/sync-validate.ts` 对 boss/companion/companion_item/quest/wish 的分派、自然键、时间字段、TABLE_OF 完整且 `kinds-parity.test.ts` 锚定；worktree 同步 kind 列表 13 个。
- **中英文案**：脚本核验 716 个 `t('...')` key 在字典中全部存在（含 `boss.special.christmas`、`boss.day.*`、`comp.slot.*`、`comp.item.*`、`comp.pet.*`、`comp.stage.*`、`quest.item.*`、`reward.kind.snack` 等动态族）；`quest.claimStar`（「领 ⭐+1 · 💖+10」）已含星星与 +10 XP 口径；`quest.todoReward` 只有「⭐+1」未提 +10 XP（见 W-B-08）。
- **旧审计修复点复验**：DEF-08（新用户不再弹窗，老用户才弹）已在逻辑上修复；DEF-10 的「领奖文案误导」「戴上/使用」措辞已改；DEF-11（伙伴/任务/Boss 相关页面有返回按钮）已确认存在返回；宠物切换会清空旧提示（`CompanionRoomPage.tsx:259`）；皇冠页与勋章图鉴已接 S2；`BossCard` 的「剩余血量/已造成百分比」文案已是 `hpRemain` + `pctDealt`。**未修复/残余**：DEF-03 的 UI 刷新（W-B-04）、DEF-09 的喂食前上限不可见/全局 1 次未说明（W-B-08）。
- **资产**：S2 相关 badge sprite（sheet3/sheet4）、搭档/装扮/房间/礼物帽图片均存在，`MonsterImage` 缺图回落不崩。
- **回归**：只读运行 `npx vitest run` 覆盖的 6 个 S2 测试文件 26 条用例全部通过（`companion-math`、`companion-service`、`boss-engine`、`boss-service`、`quest-engine`、`quest-service`；另有 badge/sync 相关测试通过）。

## 需要主代理用实库/浏览器复验的怀疑点

1. **W-B-01**：用 `wrangler pages dev` + 两台浏览器上下文分别离线：一端训练 +30、一端喂食 +20 → 同步后查本机/云端 `companion.xp` 是否为 90（预期 90，实际会落 80/90 之一）。同样验证 `D1` 里 `companion` 行的 `updatedAt/xp`。
2. **W-B-02**：在本地 DB 造 `totalPoints` 跨 1000 前的首页（任务含 accuracy），随后通过 push 改 `checkin.totalPoints` 到 1000+ 并同步，不刷新页面点领取「领 ⭐+1」——观察是否无反应/领错任务；再在两个不同 `totalPoints` 的设备上对照同一天的任务。实库可查：`SELECT payload FROM records WHERE kind='quest'` 与当天 board 展示的 `index→type` 对照。
3. **W-B-03/W-B-05**：在实库造「上周已攒满星星未开箱」「上周最后一天答对伤害足以击败但未点完成按钮」的数据，周一打开 App 看上周宝箱是否还有入口、上周 `bossWeeks` 行是否 `defeatedAt` 仍为空；D1 上 `SELECT payload FROM records WHERE kind='boss'` 对照。
4. **W-B-04**：清空本地库后首次打开首页（先渲染 250/每日 88），立即让同步拉回 40 天历史，**不离开首页**观察血量是否变 230/81（DEF-03 浏览器复验）；跨零点/周一回前台再看首页是否还显示上周 Boss。
5. **W-B-06**：清空数据（设置页）后当天直接点 combo/skin/challenge 任务「领」——观察 `fzp.questDay` 残留是否让任务直接可领/已领；备份导出→清空→恢复后当天这三类任务是否丢失进度（`fzp.questDay` 不在备份里则确认丢失）。
6. **W-B-07**：375×667 与横屏（约 844×390）下打开 S2 欢迎弹窗，确认领取按钮是否出屏且无法滚动/关闭（用 `document.elementFromPoint`/截图）。
7. **W-B-10**：同一天完成两轮训练，查 `companion.xp` 是否只涨 30（对照 `TrainingPage` 的 `checked-in`/`already` 分支与产品口径）。
