# Wave C 积分经济与奖励走读

审计范围：`src/rewards/**`、`src/cards/**`、`src/data/points.ts`、`src/data/checkin.ts`、`src/data/date-utils.ts`（积分/打卡相关）、`src/HomePage.tsx`（积分/奖励/卡册/心愿入口与刷新）、`src/settings` 与 `src/SettingsPage.tsx` 的奖励配置入口、`src/quests` 的周宝箱/每日轻任务发分链路，以及上述能力用到的 `src/sync/{sync-keys,merge}.ts`、`src/data/api.ts`、`src/data/db.ts`、`src/companion/companion-service.ts`（snack/shop 两种消耗 kind）。
方法：只读代码走读 + `npx vitest run src/rewards src/cards src/quests src/companion/companion-service.test.ts`（11 个文件 / 79 个用例全绿，2026-12-15）。未修改任何业务代码/测试/配置，仅写本报告。
口径注记：AGENTS.md 明示接受的「两台设备离线各兑换一次 → 超额」**不**计为本次缺陷；本报告中的超支/重复问题均发生在**同一台设备的同一页面/同一套本地校验**内，与该已知缺口不是同一件事。

## 覆盖清单

- `src/rewards/ledger.ts`、`ledger.test.ts`：`REPAIR_COST=2000`、`REPAIR_MONTHLY_MAX=3`、`availablePoints`（累计 + questClaims 奖励 − 所有非 cancelled 消耗）、`overspend`、`monthRepairCount`、`findRepairTarget`、`canRepair` 顺序、`sumQuestBonusPoints`。
- `src/rewards/rewards-service.ts`、`rewards-service.test.ts`：奖励 CRUD、`requestRedemption`、`fulfillRedemption`、`cancelRedemption`、`getRepairStatus`、`doRepair`、待确认变更通知。
- `src/rewards/RewardConfig.tsx`：奖励项新增/停用、待确认列表的兑现/取消、超支提示、愿望池配置（新增/删除/seed）、愿望价格写入。
- `src/rewards/RewardsPage.tsx`：可用积分、奖励列表与兑换、愿望扭蛋（含抽卡锁）、兑换历史、撤销按钮、扭蛋揭晓 portal。
- `src/rewards/wish-gacha.ts`：价格常量与 localStorage 读写、tier 权重 75/25、6 个默认愿望、`pickWish`（过滤 active）。
- `src/rewards/wish-service.ts`、`wish-service.test.ts`、`wish-contract.test.ts`：愿望列表/增删、`seedDefaultWishes`、`spinWishGacha` 事务、契约测试。
- `src/cards/card-defs.ts`、`card-defs.test.ts`、`pack.ts`、`pack.test.ts`：两套各 32 张、2×2 宫格、`PACK_COST=2000`、`PACK_WEIGHTS={65,28,7}`、稀有度按位置（18/10/4）、卡 id `setId-n` 不含冒号。
- `src/cards/cards-service.ts`、`cards-service.test.ts`：`openPack`（事务/校验位置）、`getSetProgress`、`getOwnedCards`。
- `src/cards/CardAlbum.tsx`、`CardImage.tsx`：`busy` 守卫、开包按钮禁用/文案、网格/进度、放大与获得弹窗（portal）、缺图回落。
- `src/data/db.ts`（RedemptionRow 的 `kind/status` 联合、v7 cards、v8 wishes/questClaims 等）、`src/data/points.ts`、`src/data/checkin.ts`、`src/data/date-utils.ts`、`src/data/pick-weighted.ts`。
- `src/data/api.ts`（pushWishes/pushRedemptions/pushCards 等入队与 uuid 戳）、`src/sync/sync-keys.ts`（KINDS/KEYED_KINDS/naturalKeyOf）、`src/sync/merge.ts`（card/quest 取最早，wish/reward/redemption 走 LWW）。
- `src/quests/quest-engine.ts`、`quest-service.ts`、`QuestBoardCard.tsx`：每日 3 任务、每日 1⭐+10XP、周宝箱 10⭐+500 分/50XP、claim 事务与 id 去重、`pickDailyQuests` 依赖已解锁皮肤。
- `src/companion/companion-service.ts`、`companion-math.ts`：零食 500 分/每日一次、商店物品、均走同一余额口径（snack/shop kind）。
- `src/HomePage.tsx`、`src/App.tsx`、`src/SettingsPage.tsx`：补签横幅与按钮、奖励/卡册/图鉴入口、刷新链路、RewardConfig 挂载方式。
- `src/i18n.tsx`：`reward.*`/`wish.*`/`card.*`/`repair.*` 中英文键与 `card.notEnough` 文案。
- 资源：`public/cards/{pony,deep}/sheet1..8.webp` 共 16 个文件均在，`sheet8.webp` 存在。
- 同步/并发机制：Dexie 事务范围、`db.redemptions.add` 的 `createdAt` 自然键、React 事件处理器中的 in-flight 守卫。

## 发现

### Critical

本次未发现无需交互即可触发的 Critical 级缺陷。可复现的最高级别问题集中在**同一页面内并发/连点**与**家长状态机竞态**（High）。

### High

#### W-C-01 「兑换」的余额校验与写入不在同一事务，且按钮没有 in-flight 守卫 → 连点产生重复 pending / 超支

- 位置：`src/rewards/rewards-service.ts:90-104`；`src/rewards/RewardsPage.tsx:45-48`、`src/rewards/RewardsPage.tsx:184-191`
- 证据：
  ```ts
  // rewards-service.ts:90-104
  export async function requestRedemption(rewardId: number): Promise<RedemptionRow | null> {
    const reward = await db.rewards.get(rewardId)
    if (!reward || !reward.active) return null
    const available = await getAvailablePoints()
    if (available < reward.cost) return null
    const now = Date.now()
    ...
    const id = await db.redemptions.add(row)
  ```
  ```tsx
  // RewardsPage.tsx:45-48
  async function onRedeem(r: RewardRow) {
    const ok = await requestRedemption(r.id!)
    if (ok) await refresh()
  }
  // RewardsPage.tsx:184-191
  <button className="fq-btn" disabled={!affordable} onClick={() => void onRedeem(r)} ...>
  ```
- 场景：孩子在同一页面连续点两次「兑换」。两个处理函数都会先 `await getAvailablePoints()` 读到同一个余额快照，再各自 `add` 一条 `pending`。第二次点击时按钮的 `disabled` 仍只由 `affordable`（上一次 refresh 的结果）决定，不体现「已有请求在飞」。即便余额只够一次也会两条都通过校验，直接超额；余额足够时则出现两条相同奖励的待确认记录。
- 影响：本地账本出现未授权的重复消耗与重复待兑项（家长可能实际兑现两次，或需要人工取消）；`availablePoints` 夹到 0，孩子看到「积分不够」却找不到原因。后续 `pushRedemptions` 若两条 `createdAt` 落在同一毫秒，还会撞同一条同步 uuid（见 W-C-11）。
- 建议：把「读奖励 → 读余额（checkins + redemptions + questClaims）→ 校验 → add」整体包进一个 `db.transaction('rw', [db.rewards, db.redemptions, db.checkins, db.questClaims])`；同时给 `RewardsPage` 增加 `useRef` 级别的 in-flight 守卫并在请求期间禁用按钮（只能防 UI，事务才是根因修复）。`getAvailablePoints()` 需要拆出可在事务内调用的同步/直读版本，避免事务里再调基于外部 Promise.all 的读。
- 置信度：高
- 已有测试锚定：无并发用例。`rewards-service.test.ts:54-71` 只按顺序发起/兑现/取消并断言通知次数；没有断言并发调用的余额结果。

#### W-C-02 补签的资格校验在事务外，首页按钮无任何锁 → 连点扣两次 2000 分、只补上一天

- 位置：`src/rewards/rewards-service.ts:160-169`、`src/rewards/rewards-service.ts:189-196`；`src/HomePage.tsx:162-179`
- 证据：
  ```ts
  // rewards-service.ts:160-169
  export async function doRepair(today: string): Promise<boolean> {
    const [checkins, available, reds] = await Promise.all([
      db.checkins.toArray(), getAvailablePoints(), db.redemptions.toArray(),
    ])
    const target = findRepairTarget(checkins, today)
    const targetAttempted = target ? await fellShortOn(target.missedDate) : false
    const elig = canRepair({ target, targetAttempted, monthRepairCount: monthRepairCount(reds, monthOf(today)), available, cost: REPAIR_COST })
    if (!elig.ok || !target) return false
  ```
  ```ts
  // rewards-service.ts:192-196
  await db.transaction('rw', db.redemptions, db.checkins, async () => {
    id = await db.redemptions.add(redemption)
    await db.checkins.put(phantom)
    if (fixedToday !== undefined) await db.checkins.put(fixedToday)
  })
  ```
  ```tsx
  // HomePage.tsx:165-179
  <button className="fq-cta coral" style={{ width: '100%' }} onClick={async () => {
    const ok = await doRepair(toDateStr(new Date()))
    if (ok) { ... setRepair(...); setAvailable(...) }
  }}>
  ```
- 场景：补签横幅出现时快速点两次「补签」。两次调用都在事务外读到「昨天漏签、本月 0 次、余额够」的同一份状态，均通过 `canRepair`；随后各自进入串行的事务，各写一条 `kind:'repair'` 消耗记录并 `put` 同一条漏签日期的打卡行（后写覆盖前写）。结果：扣 2×2000 分，只补出一天；`monthRepairCount` 也额外消耗一次月度配额。事务只保证了「一条消耗 + 一条打卡」同生共死，没有保证**资格判定与扣分是一次原子决策**。
- 影响：积分直接损失 2000 且无法自动修复（家长只能取消一条消耗，但取消后还可再来一次）；月度 3 次上限的语义被破坏。
- 建议：把 `checkins`/`redemptions`/`questClaims` 的读取与 `findRepairTarget`/`fellShortOn`（需能在事务内执行）`canRepair` 全部移入同一个 `db.transaction`，在事务内完成校验与两次写入；HomePage 按钮加 `useRef`+`disabled` 的 in-flight 守卫。
- 置信度：高（服务层无并发保护是确定的；UI 按钮无锁也可直接复现连点）
- 已有测试锚定：部分。`rewards-service.test.ts:27-42` 只测「成功写两张表」和「写打卡失败时回滚消耗」，恰好绕开了校验在事务外的问题。旧注释（`rewards-service.ts:189-190`）仍写「补签价 500」，已是过期说明。

#### W-C-03 家长「兑现 / 取消」无条件改状态、无行级锁 → 已兑现后仍可取消退分；pack 不可退分只靠 UI

- 位置：`src/rewards/rewards-service.ts:108-121`；`src/rewards/RewardConfig.tsx:83-91`；`src/rewards/RewardsPage.tsx:207-210`
- 证据：
  ```ts
  // rewards-service.ts:108-121
  export async function fulfillRedemption(id: number): Promise<void> {
    await db.redemptions.update(id, { status: 'fulfilled', fulfilledAt: Date.now() })
    const row = await db.redemptions.get(id)
    if (row) pushRedemptions([row])
    notifyPendingChange()
  }
  export async function cancelRedemption(id: number): Promise<void> {
    await db.redemptions.update(id, { status: 'cancelled' })
    const row = await db.redemptions.get(id)
    if (row) pushRedemptions([row])
    notifyPendingChange()
  }
  ```
  ```tsx
  // RewardConfig.tsx:87-88（同一行渲染两个按钮，均无 disabled / busy）
  <button className="fq-btn" onClick={async () => { await fulfillRedemption(p.id!); await refresh() }}>{t('reward.fulfill')}</button>
  <button className="fq-btn" onClick={async () => { await cancelRedemption(p.id!); await refresh() }}>{t('reward.cancelBtn')}</button>
  ```
  ```tsx
  // RewardsPage.tsx:208 —— pack 不可撤销只靠这一处渲染门控
  {h.status === 'pending' && h.kind === 'reward' && (
    <button className="fq-btn" onClick={...}>{t('reward.revoke')}</button>
  )}
  ```
- 场景：
  1. 家长在待确认列表点「兑现」，在 `refresh()` 返回前（或另一台家长设备/另一个打开的设置页）点「取消」。两个 handler 都直接 `update`，最终状态被后写的取消覆盖，`cancelRedemption` 把 2000/500 分发回可用积分，而现实中奖励已经/正在交付。
  2. 两个设备分别操作同一 pending：`merge.ts` 对 redemption 走 LWW，后到者整体覆盖，同样可能把已兑现行改成取消。
  3. 服务层的 `cancelRedemption` 不校验 `kind` 和当前状态；「`pack` 恒 fulfilled 不可撤销」仅由 `RewardsPage.tsx:208` 的渲染条件和一个 `?raw` 源文本测试（`wish-contract.test.ts:9-13`）兜底。任何新调用点、旧版本页面、或直接调用/控制台的路径都能取消 pack 并退分而不收回卡；`snack` 同理。
- 影响：现实奖励可能「给了又退分」，或者已核销记录被改回取消造成积分超发；pack 退分漏洞一旦被任何非 UI 路径触发就是白得一张卡。
- 建议：`fulfillRedemption`/`cancelRedemption` 改为在事务内读当前行，仅允许从 `pending` 迁移（`fulfilled` 仅由 `pending` 进入；`cancelled` 仅由 `pending` 进入且 `kind !== 'pack'`），状态不符时返回 `false` 且不推送；UI 每行请求期间禁用两个按钮（可同时在按钮上方 `aria-busy`）。服务层的 kind 校验要比 UI 门控更根本。
- 置信度：高（代码路径确定；触发需快速连点或双设备/旧页面，均可复现）
- 已有测试锚定：弱。`rewards-service.test.ts:45-71` 只按顺序调用 fulfill/cancel；没有「已 fulfilled 再 cancel」「cancel pack」的断言。卡册测试 `cards-service.test.ts:38-43` 断言了 pack 记录 `fulfilled`，但没有断言服务会拒绝撤销它。

### Medium

#### W-C-04 `openPack` 的「已拥有 / 余额 / 抽哪张」都在事务外，只包住了写两张表 → 并发时可能重复扣分、同卡覆盖（破坏不出重复）

- 位置：`src/cards/cards-service.ts:44-76`；`src/cards/CardAlbum.tsx:63-79`
- 证据：
  ```ts
  // cards-service.ts:49-55
  const owned = await getOwnedCardIds()
  const ownedInSet = set.cards.filter((c) => owned.has(c.id)).map((c) => c.id)
  if (ownedInSet.length >= set.cards.length) return { ok: false, reason: 'complete' }
  if ((await getAvailablePoints()) < PACK_COST) return { ok: false, reason: 'no-points' }
  const card = pickCard(ownedInSet, set, rand)
  ...
  // cards-service.ts:68-71
  await db.transaction('rw', db.cards, db.redemptions, async () => {
    await db.cards.put(row)
    id = await db.redemptions.add(redemption)
  })
  ```
  ```tsx
  // CardAlbum.tsx:63-68（busy 是 state，不是 ref；只防同一组件重渲染后的点击）
  async function onOpen(setId: string): Promise<void> {
    if (busy) return
    setBusy(true)
    try { const res = await openPack(setId, Date.now()) ... }
  ```
- 场景：同一设备打开两个页面/两个组件实例（或紧连点使 React 尚未提交 `busy` 重渲染）并发调用 `openPack`。两次都读到同一份 owned 与余额，都可能选中同一张未拥有卡；串行事务里第一次 `cards.put(row)` 与第二次 `cards.put(row)` 命中同一主键，第二次覆盖（仍只有 1 张卡），但两条 `pack` 消耗都落了盘：`-2×PACK_COST`、`+1 张卡`。若两次抽到不同卡则是 `-2×2000` 得到两张——对单次操作而言仍是重复扣费。`createdAt` 都来自 UI 的 `Date.now()`，同毫秒时还会产生相同同步 uuid。
- 影响：「扣了钱没拿到卡」的类型换成了「扣了两次钱只拿到一张卡」；「不出重复」规则在并发场景被 `put` 覆盖绕过，且无法从卡册看出被吞了一张。事务注释和测试（`cards-service.test.ts:76-80`）只证明了「redemptions.add 失败会回滚卡」，未覆盖校验与抽卡的原子性。
- 建议：把 `getOwnedCardIds`、`getAvailablePoints`、`pickCard`、两次写入全部收进同一个 `db.transaction('rw', [db.cards, db.redemptions, db.checkins, db.questClaims])`；`now` 由服务内部生成以减少同毫秒冲突；UI 用 `useRef` 锁并保留 `busy` 禁用（双保险）。
- 置信度：中（服务层非原子为确定；单标签页快速双击是否被 React 离散事件同步刷新拦截取决于时序，双标签页/双组件确定可触发）
- 已有测试锚定：只有回滚测试（`cards-service.test.ts:76-80`）；无并发 / 双组件用例。

#### W-C-05 每日任务的「题目定义」随已解锁皮肤变化，但领取时用当前积分重算、id 只含日期+序号 → 当天题目会错位

- 位置：`src/quests/quest-engine.ts:72-94`；`src/quests/quest-service.ts:36-50`、`src/quests/quest-service.ts:100-115`
- 证据：
  ```ts
  // quest-engine.ts:73-81
  export function pickDailyQuests(dateStr: string, unlockedGameSkins: readonly string[]): DailyQuestDef[] {
    const pool: QuestType[] = ['accuracy', 'combo', 'reaction', 'challenge']
    if (unlockedGameSkins.length > 0) pool.push('skin')
    const h = hashStr(dateStr)
    const idx1 = h % pool.length
    ...
  }
  ```
  ```ts
  // quest-service.ts:36-41（展示时按当前积分算皮肤）与 :108-115（领取时又算一遍，id 只有 d-date-index）
  const totalPoints = lastCheckin?.totalPoints ?? 0
  const unlockedGameSkins = SKINS.filter((s) => s.id !== 'plain' && isSkinUnlocked(s.id, totalPoints)).map((s) => s.id)
  const quests = pickDailyQuests(todayStr, unlockedGameSkins)
  ...
  const id = `d-${dateStr}-${index}`
  ...
  const quests = pickDailyQuests(dateStr, unlockedGameSkins)
  const doneFlags = evaluateDailyQuests(...)
  const pos = quests.findIndex((q) => q.index === index)
  if (pos === -1 || !doneFlags[pos]) return { claimed: false }
  ```
- 场景：`pool.length` 在 4（无皮肤解锁）与 5（有任一非 plain 皮肤解锁）之间切换时，`h % pool.length` 与 `rest[(h >>> 4) % rest.length]` 的结果可能改变，index 1/2 对应的任务类型整体重排。`QuestBoardCard` 在挂载时取一次 `board`（`QuestBoardCard.tsx:20-23`）；`claimDailyQuest` 却在事务内按**领取时**的 `lastCheckin.totalPoints` 重新计算。可以通过：在首页打开期间触发云同步拉入一条更高 `totalPoints` 的 checkin（或同账号另一台设备改动），使展示的任务与领取时重算的任务不一致。此时点击屏幕上显示的 index 可能被服务端判为「另一道任务没完成」而领取失败；反过来，屏幕上未显示的某道任务若恰好被新定义认作 index 对应的已完成项，则可能领到本不该显示的星。
- 影响：每日任务奖励（1⭐/10XP，进而影响周宝箱 10⭐ 的进度）在边界时刻错位；孩子看到「已完成却领不了」或「没做过却可领」。同类问题也会出现在两台设备因同步延迟拥有不同 `totalPoints` 的场景（展示不一致，领取 id 相同导致本地已领标记互相覆盖）。
- 建议：把每日三题「当天定义」持久化到本地库（或从稳定的历史积分快照推导），`getQuestBoardState` 与 `claimDailyQuest` 都读同一份冻结定义；或者领取 id 里带任务类型（`d-${date}-${type}`）而不是仅序号，从根本上消除重排歧义。若坚持无存储派生，应基于当天开始时/前一天结束时的 `totalPoints`，而非领取当时的最新值。
- 置信度：中（代码上确定；触发依赖首页打开期间 `totalPoints` 变化，可用同步/双设备复现）
- 已有测试锚定：无。`quest-engine.test.ts` 覆盖了固定皮肤集下的抽取确定性，但未覆盖「同日皮肤集变化」或「展示与领取不一致」。

#### W-C-06 默认愿望池按**当前语言标题**与 `createdAt` 时间戳入库 → 多设备/切换语言后 seed 会生成重复池；标题生成后不随语言变化（70566ab 核验）

- 位置：`src/rewards/RewardConfig.tsx:52-55`、`src/rewards/RewardConfig.tsx:145-147`；`src/rewards/wish-service.ts:27-51`；`src/rewards/wish-gacha.ts:15-22`
- 证据：
  ```ts
  // RewardConfig.tsx:52-55
  async function onSeedWishes() {
    await seedDefaultWishes(DEFAULT_WISH_PRESETS.map((p) => ({ title: t(p.titleKey), tier: p.tier })))
    await refresh()
  }
  ```
  ```ts
  // wish-service.ts:31-44
  const saved = await db.transaction('rw', db.wishes, async () => {
    const existing = await db.wishes.toArray()
    const seen = new Set(existing.filter((w) => w.active).map((w) => w.title))
    const inserted: WishRow[] = []
    for (let i = 0; i < presets.length; i++) {
      if (seen.has(presets[i].title)) continue
      seen.add(presets[i].title)
      const row: WishRow = { title: presets[i].title, tier: presets[i].tier, active: true, createdAt: now + inserted.length }
      ...
  ```
- 现状核验（AGENTS.md 提到 70566ab 修过 wish seeding）：**同一语言、同标题的重复/并发已被修好**——`seedDefaultWishes` 在单个 `rw` 事务里读 existing、按 active title 去重，`createdAt = now + inserted.length` 避开同毫秒 uuid 碰撞；`wish-service.test.ts:48-63` 锚住了「重复调用/并发调用不会重复激活」。但修复只覆盖了「标题字符串相同」这一种情况：
  - 去重键是**已本地化标题**。中文界面 seed 出的 6 条是中文标题；英文界面/另一台设备 seed 出的是英文标题，`seen` 匹配不到，同步合并后奖池同时存在 12 条 active（同语义不同语言），稀有度权重也被重复放大。
  - 两台设备离线各点一次 seed（即便语言相同）都会以各自的 `now` 生成不同 `createdAt`，而 wish 的同步自然键是 `createdAt`（`sync-keys.ts` 对 wish/redemption 取 `str(row.createdAt)`）→ 两边各自 6 条，同步后 12 条。
  - seed 按钮只在 `wishes.length === 0`（`RewardConfig.tsx:145`）时展示，但家长把愿望全部删除后按钮重新出现，再点 seed 会重新灌入默认项（inactive 旧行仍留在表里）。此行为至少是产品语义需明确：删光后「恢复默认」还是「保留空池」。
  - seed 写入的 `title` 是当时语言的字符串，之后切换中英文不会变化（RewardConfig 用的是 `t(p.titleKey)`，[`wish-service.ts:40`] 存的是已翻译文本）。同一台设备切语言后重 seed 会再次因标题不同而重复。
- 影响：家长配置的奖池被静默加倍，抽中概率与期望花分失真；同步后两台设备看到的池子不一致，且可能继续被另一台设备 seed 再叠加。属于真实的数据一致性缺陷，但需要多设备/切语言/手动重 seed 才触发。
- 建议：seed 去重不用标题，改用稳定的 `presetKey`（如 `wish.preset.1` 作为唯一键或写到行里）并在数据模型中随行同步；或 seed 时把默认愿望的 `title` 改为固定 artifact（语言在渲染时翻译），同时把 `presetKey` 纳入同步 uuid 自然键。/不要把 `createdAt` 当唯一自然键/（或为 seed 行派生确定性 uuid）。文档写明「删光后恢复默认」的预期，并考虑 seed 按钮条件改为「无 active 且无历史 presetKey」。
- 置信度：高（去重键=本地化标题、自然键=createdAt，均可从代码直接确认）
- 已有测试锚定：部分。`wish-service.test.ts` 只测同标题重复/并发；无跨语言、跨设备、切换语言后重 seed 用例。

#### W-C-07 愿望扭蛋价格只存 localStorage，不同步 → 家长在一个设备改价，其他设备仍按旧价扣分

- 位置：`src/rewards/wish-gacha.ts:5-8`、`src/rewards/wish-gacha.ts:31-39`；`src/rewards/RewardConfig.tsx:38-43`；`src/rewards/wish-service.ts:62-63`
- 证据：
  ```ts
  // wish-gacha.ts:5-8
  export const WISH_COST_KEY = 'fzp.wishCost'
  export const DEFAULT_WISH_COST = 2500
  ...
  // wish-gacha.ts:31-39
  export function readWishCost(): number { return sanitizeWishCost(lsGet(WISH_COST_KEY)) }
  export function writeWishCost(cost: number): number { ... lsSet(WISH_COST_KEY, String(clean)); return clean }
  ```
  ```ts
  // wish-service.ts:62-63
  export async function spinWishGacha(now = Date.now(), rand = Math.random()): Promise<SpinWishResult> {
    const cost = readWishCost()
  ```
- 场景：家长在 iPad 的「奖励设置」把愿望扭蛋价从 2500 改成 100（或 5000），同步引擎只同步 Dexie 各争论表，localStorage 不参与同步；孩子手机/另一台 iPad 上的 `readWishCost()` 仍返回 2500（或默认值）。于是同一账号不同设备抽取同样代价不同；RewardConfig 也不可能显示另一台设备的真实价格。
- 影响：孩子看到的按钮金额与实际扣分不一致（如果另一台设备改过价），或家长以为已改价但孩子设备按旧价扣；没有「配置不同步」提示。虽然每笔消耗记录 `cost` 是快照、不会造成跨设备账本算错，但配置语义与「家长配置奖池」的预期不一致。
- 建议：把 `wishCost` 纳入同步数据（例如放在一个 `settings`/`wishConfig` 单行记录，随 sync 推送；或在 `wishes` 表迁移时加 meta 行），或者至少在产品上明确「价格按设备本地配置」并在 UISettings 标注；从一致性出发推荐入库同步。
- 置信度：高（localStorage 参与同步与否可从 `api.ts`/`sync` 直接确认——没有任何 pushWishCost 接口）
- 已有测试锚定：无。

### Low

#### W-C-08 卡册「还差多少分」文案把 2000 写死，未与 `PACK_COST` 绑定 → 调价后 UI 与真实扣分不一致

- 位置：`src/i18n.tsx:452`、`src/i18n.tsx:1263`；`src/cards/CardAlbum.tsx:132`
- 证据：
  ```ts
  // i18n.tsx:452（zh）
  'card.notEnough': '还差 {n} 可用积分（每包消耗 2000 分）',
  // i18n.tsx:1263（en）
  'card.notEnough': 'Need {n} more available pts (2000 pts/pack)',
  // CardAlbum.tsx:132
  : t('card.notEnough', { n: PACK_COST - available })}
  ```
- 场景：未来按「真实数据重定积分定价」再次调 `PACK_COST`（如 2000 → 2500）时，卡片上「还差多少」会正确变化，但括号里的「每包消耗 2000 分」不会变。AGENTS.md 自己记录了「测试 fixture 写死假设导致漂移」的教训，此处是同类隐患。
- 影响：UI 文案与真实扣分不一致，误导家长与孩子；无功能崩溃。
- 建议：把 `cost: PACK_COST` 作为参数传给 `t('card.notEnough', { n, cost: PACK_COST })`，文案改为 `(每包消耗 {cost} 分)`；或去掉数字只保留差值。同步检查 `wish.*` 是否有类似写死金额。
- 置信度：高
- 已有测试锚定：无（`i18n.test.ts` 只列 key 存在，不校验金额与常量一致）。

#### W-C-09 `CardImage` 的 `failed` 状态不随 `def` 变化重置 → 复用同一组件实例时缺图回落后不复位

- 位置：`src/cards/CardImage.tsx:14-36`
- 证据：
  ```tsx
  export function CardImage({ def, size }: { def: CardDef; size: number }) {
    const [failed, setFailed] = useState(false)
    ...
    if (failed) return (<div ...>{def.id.replace(`${def.setId}-`, '')}</div>)
    ...
    <img src={url} alt="" onError={() => setFailed(true)} style={{ display: 'none' }} />
  ```
- 场景：`CardImage` 以同一组件实例从缺图卡切换到有图卡（React 复用）时 `failed` 仍为 true，新卡继续走渐变+编号回落；当前 `CardAlbum` 的放大/获得弹窗每次是重新挂载（`setGot(null)` 后打开），网格的卡片 key 固定，正常路径下不会复用不同 def，因此是潜在问题。
- 影响：低（当前交互路径基本触发不到；未来若把 `CardImage` 放进轮播/切换或复用模态会显现）。
- 建议：在 `def` 变化时重置 `failed`（`useEffect` 或给 `CardImage` 加 `key={def.id}` 由调用方保证）。
- 置信度：高（机制确定；触发路径有限）
- 已有测试锚定：无。

#### W-C-10 `card-defs.ts` 注释仍写「闪卡恒落在 sheet2 的最后一行」，与 2×2 网格（8 张/套）不符

- 位置：`src/cards/card-defs.ts:57-62`
- 证据：
  ```ts
  /**
   * 稀有度按位置分配：第 1-18 张普通、19-28 稀有、29-32 闪卡。
   *
   * 位置固定是刻意的——闪卡恒落在 sheet2 的最后一行，出图时把那 4 格画得最华丽即可，
   * 不必在代码与素材之间来回对照编号。
   */
  ```
  `SHEET_GRID = 2`、`PER_SHEET = 4`、`PER_SET = 32` → 实际每套 8 张 sheet，闪卡（29-32）对应 sheet8；`public/cards/*/sheet8.webp` 也确实存在。素材与代码正确，仅注释过期。
- 影响：后续出图/改网格的人可能被误导去改 sheet2；不影响运行时。
- 建议：更新为「闪卡落在最后一张 sheet（sheet{PER_SET/PER_SHEET}）的最后一行」。
- 置信度：高
- 已有测试锚定：无（`card-defs.test.ts` 断言的是偏移/编号正确性）。

#### W-C-11 兑换 / 愿望用 `createdAt` 毫秒值作为同步 uuid 自然键，同毫秒新建两条会合并丢一条

- 位置：`src/sync/sync-keys.ts`（`naturalKeyOf`：wish/reward/redemption 取 `String(row.createdAt)`）；`src/rewards/wishes`/`redemptions` 写入处：`rewards-service.ts:95-100`、`wish-service.ts:39-44`、`cards-service.ts:58-64`、`wish-service.ts:81-89`
- 证据：redemption 行主键为自增 `id`，而同步自然键只取 `createdAt`（毫秒时间戳）。`wish-service.ts` 的 seed 已刻意用 `now + inserted.length` 错开，但以下路径没有错开：
  - `requestRedemption`：`const now = Date.now()` 后直接 `add`；并发连点如果落在同一毫秒，两条 pending 会用同一个自然键；
  - `doRepair` / `openPack`：各自的 `now` 来自调用方/服务内 `Date.now()`，一次事件循环中两次调用可能同毫秒；
  - `spinWishGacha`：`now` 默认 `Date.now()`，并发/同毫秒两次抽取同键。
  两张本地行在 `uuid = kind:profileId:naturalKey` 下派生同一 uuid；推送时服务端 upsert 一条，拉回另一设备后只有一条。本地 `availablePoints` 按两条行扣分、云端/另一设备只看到一条 → 两侧余额不一致。
- 场景/影响：与 W-C-01/02/04 的并发事件叠加放大；独立触发需要同一毫秒内创建两条同 kind 记录（同一设备脚本/极快连点，或两台设备时钟恰好同毫秒）。属于低概率但真实的同步数据丢失与余额漂移。
- 建议：redemption/wish 的同步自然键改用自增行 id（Dexie 本地 id 只在单库唯一，需配合既有「自增表用行内写入时刻」口径，或在写入时生成随机 uuid 的确定性替代键）；至少像 seed 一样保证同批写入的 `createdAt` 互不相同，并在同步键中结合 `kind`+`createdAt`+序号。领奖/兑换是货币操作，建议单独评审自然键设计。
- 置信度：中（机制来自 `sync-keys.ts` 读取；触发概率低）
- 已有测试锚定：无（`sync-keys.test` 只测键派生规则，不测同毫秒冲突）。

## 测试与契约缺口

1. **没有并发 / 重入用例**：`rewards-service.test.ts` 只验证顺序调用与两表回滚；`cards-service.test.ts` 只验证「`redemptions.add` 失败回滚卡」。没有用例在「校验读」与「写入」之间插入另一个调用，因而不可能发现 W-C-01/02/04。建议新增：并发 `Promise.all([requestRedemption(id), requestRedemption(id)])`、`Promise.all([doRepair(...), doRepair(...)])`、`Promise.all([openPack(...), openPack(...)])`，断言余额只扣一次、只产生一条消耗、卡册不丢卡。
2. **状态机迁移没有契约**：没有断言 `fulfillRedemption` 只能作用于 `pending`、`cancelRedemption` 拒绝 `pack`/已兑现行。现有「pack 不可撤销」保护是 `wish-contract.test.ts` 对 `RewardsPage.tsx` 源文本的 `?raw` 匹配，只证明「UI 有这一行」，不证明服务层安全（W-C-03）。
3. **愿望 seed 的去重语义只测同语言**：缺跨语言、跨设备（不同 `createdAt`）、切语言后重 seed 的用例（W-C-06）；也缺 `wishCost` 跨设备一致性用例（W-C-07）。
4. **每日任务定义稳定性无锚**：`quest-engine.test.ts` 对固定 `unlockedGameSkins` 有确定性断言，但缺「同一天 `totalPoints` 变化导致 pool 长度变化」的用例，也未测试 `getQuestBoardState` 与 `claimDailyQuest` 使用同一份定义（W-C-05）。
5. **i18n 金额未绑定常量**：`i18n.test.ts` 只检查 key 存在；`card.notEnough` 的 2000 与 `PACK_COST` 无关联测试（W-C-08）。
6. **同步自然键唯一性缺测试**：无「同一毫秒创建两条同 kind 记录」的用例，`sync-keys` 的 `wish/redemption = createdAt` 假设未锚定（W-C-11）。
7. **篡改/旧页面场景无覆盖**：旧版本客户端页面、已打开未刷新的设置页、多标签页等「绕过 UI 门控」的调用路径均无测试；服务层函数都是导出的，测试只覆盖了顺序 happy path。
8. 提示（非缺陷）：`rewards-service.ts:189-190` 的注释「补签价 500 之后这是真事故」已过期（现价 2000）；`card-defs.ts:60` 注释已过期（W-C-10）。

## 已确认无问题的关键点（简短）

- **可用积分口径一致**：`ledger.ts:34-39` 的 `availablePoints` 对全部非 `cancelled` 消耗求和，覆盖 `reward`/`repair`/`pack`/`wish`/`snack`/`shop` 全部 kind；`overspend` 同口径（`ledger.ts:50-55`）；周宝箱 500 分通过 `questClaims.bonusPoints` 经 `sumQuestBonusPoints` 计入，并在 `getAvailablePoints`/`getOverspend`/`spinWishGacha`/`feedDailySnack`/`buyCompanionItem` 中一致使用。`ledger.test.ts:33-38` 有锚。
- **`spinWishGacha` / `claimDailyQuest` / `claimWeeklyChest` / `feedDailySnack` / `buyCompanionItem` 的校验与发奖在同一 Dexie 事务内**：愿望抽卡（`wish-service.ts:65-92`）在事务内读奖池/余额/claims 后写 pending 兑换；每日任务与周宝箱（`quest-service.ts:93-136`、145-194）事务内查 existing 防重并按周/日 id 去重；零食与商店（`companion-service.ts:158-228`、235-277）事务内校验每日一次/余额。并发这些入口不会重复发分/发星（与 W-C-01/02/04 形成对照）。
- **卡册不出重复与权重**：`pack.ts:31-35` 只从未拥有卡里抽；`pick-weighted.ts` 空档归一到非空档，段内下标用重算后的 frac，避免「拿一个随机数同时决定档位和池内下标」的旧 bug；`cards-service.test.ts` 覆盖集齐/跨套/连开两包后再开；`cards-service.ts:51` 集齐短路不扣分。
- **卡 id / 同步键**：`card-defs.ts:73` 的 `id = \`${setId}-${n}\`` 不含冒号，满足 `sync-keys` 自然键解析；`KEYED_KINDS` 含 card/quest，`merge.ts` 对 card/quest 取最早 `obtainedAt`/`claimedAt`；reward/wish 走 LWW。
- **愿望抽卡规则**：`pickWish` 过滤 `active`；`spinWishGacha` 对空池返回 `empty`、余额不足返回 `no-points`；权重 `common:75/rare:25`；`wish-service.test.ts` 覆盖空池/余额不足/计入 quest 奖励分/自定义价；pending 记录孩子端不显示撤销（`RewardsPage.tsx:208`），符合「抽到普通奖不能反悔重刷」。
- **周宝箱 / 每日轻任务发分路径**：每日任务 `d-date-index` 唯一 id 防重、写 `bonusPoints:0`（只给 1⭐+10XP）；周宝箱 10⭐ 门槛、`w-${weekKey}` 唯一 id、500 分/50XP 经同一 `questClaims` 表进入可用积分口径；未发现重复结算路径（W-C-05 是任务定义错位，不是重复发分）。
- **卡册/奖励页的弹窗裁剪（旧审计 DEF-01 复验）**：`CardAlbum.tsx:207-250` 与 `RewardsPage.tsx:217-247` 两个模态都用 `createPortal(..., document.body)` 并 `position: fixed`，脱离滚动容器裁剪；`Escape` 关闭逻辑也在窗口级监听。
- **空态与返回**：愿望池为空时 RewardsPage 有提示+去设置按钮（`RewardsPage.tsx:109-117`）；奖励列表为空、历史为空、待确认为空均有文案；`App.tsx` 通过条件渲染挂载/卸载页面，首页返回会重新 `useEffect` 拉取（`HomePage.tsx:34-47`），`SettingsPage` 中 `RewardConfig key={accountRev}` 随账号/清除数据变化重挂载；奖励页/卡册的 `onBack` 均接 `home`。
- **补签账面**：`findRepairTarget` 只认恰好漏 1 天且今天未打卡/已打卡被重置；补签行 `dailyPoints:0`、`totalPoints` 沿用缺口前一天；`canRepair` 顺序（target→attempted→month-limit→no-points）有测试锚；`monthRepairCount` 只数 `kind==='repair'` 非 cancelled。
- **付款与展示**：RewardsPage 按钮按 `affordable` 禁用；卡册按钮按 `prog.complete || !affordable || busy` 禁用；奖励项停用后 `requestRedemption` 重新读库并拒绝 inactive；家长取消 pending 会立即退回可用分（在无竞态前提下）。
- **奖池种子修复核验**：70566ab 的事务内 active-title 去重 + `createdAt=now+inserted.length` 已在现码中（`wish-service.ts:31-49`），并有 `wish-service.test.ts:48-63` 锚定同标题重复/并发；剩余缺口见 W-C-06。
- **测试结果**：`npx vitest run src/rewards src/cards src/quests src/companion/companion-service.test.ts` = 11 个文件 / 79 个用例全部通过；卡图 16 个 sheet 文件齐全。

## 需要主代理用实库/浏览器复验的怀疑点

1. **W-C-01/02/04 的真浏览器双击**：在 RewardsPage 奖励按钮、HomePage 补签按钮、CardAlbum 开包按钮上快速连点（Playwright `dblclick` 或两下 click），用 Dexie 实库确认是否出现两条 redemption / 余额多扣 / 卡册被覆盖。重点区分 React 离散事件提交 useState 与真实双击时序。
2. **W-C-03 家长兑现→取消**：在 RewardConfig 对同一条 pending 先点「兑现」立刻点「取消」（或两个浏览器页签分别操作），确认最终状态与积分是否退款、是否出现「实物已给但记录 cancelled」。
3. **W-C-06 愿望 seed 跨设备/跨语言**：两台设备（或同设备切语言）分别 seed、同步后看 `wishes` 行数是否为 12；把默认愿望删光再 seed，确认 inactive 行与新行共存及 UI 表现。
4. **W-C-07 愿望价格跨设备**：iPad 改价后检查另一设备 RewardsPage 按钮金额与抽卡扣分是否仍为旧价；确认产品是否接受「价格本地化」。
5. **W-C-05 每日任务错位**：在首页打开状态下通过云同步/另一页签让 `lastCheckin.totalPoints` 跨过皮肤门槛（1000/2500/4000），确认展示的三个任务与 claim 后结果是否错位（需真实 Dexie 数据）。
6. **W-C-11 同毫秒自然键**：在测试环境构造两条同 `createdAt` 的 redemption/wish，触发同步后检查是否被合并成一条、另一设备余额是否与本地不同（实库 + API 集成环境）。
7. **UI/体验复验**：中英文切换后 `card.notEnough` 文案与价格；RewardConfig/RewardsPage 的待兑/已完成/已撤回状态展示与按钮禁用；手机/iPad 上 CardAlbum 与 RewardConfig 的长列表、弹窗裁剪与滚动；愿望池为空/全部停用/停用项在配置页的显示；`CardImage` 缺图回落（临时移走某张 sheet 或断网）。
8. **DEF-01 复验**：真实设备上打开卡册放大弹窗与扭蛋揭晓弹窗，确认不再被页面滚动容器裁剪（该修复为 portal，代码已确认）。
9. **已知接受缺口**：两台设备离线各兑换一次的「超额」按 AGENTS.md 不追责；但请确认 W-C-01/02/03 的同设备竞态是否也应归入「本地余额纯本地校验」的接受范围（建议不接受：事务内校验成本低且是同一设备可触发的账本错误）。
