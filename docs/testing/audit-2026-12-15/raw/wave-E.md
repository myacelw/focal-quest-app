# Wave E 全局/页面/PWA/数据安全走读

- 审计分支：`season2-christmas`，仓库 `E:\developer\fzp`
- 方式：只读代码走读（未改业务代码/测试/配置；未运行 build/dev/db:*；未修改仓库状态）
- 范围：全局外壳与导航、页面与 i18n、PWA/SW、备份/恢复/清空、同步与账号边界的横切面、图鉴/勋章/考试/提醒的 UI 口径、管理后台、CI 质量门
- 说明：训练阈值/统计数值口径/服务端 SQL 细节归 Wave D 或服务端 wave；本报告只对横切面与客户端行为下结论

## 覆盖清单

**已读（全文或关键段）**
- 全局：`src/App.tsx`、`src/main.tsx`、`src/ErrorBoundary.tsx`、`src/index.css`、`src/i18n.tsx`（隐私/重置/管理/同步文案段）、`src/i18n.test.ts`、`src/useCountUp.ts`、`src/layout/layout-budget.ts` + `layout-budget` 相关测试、`src/nav.test.ts`
- PWA/构建：`src/sw.ts`、`src/sw-route.ts` + 测试、`vite.config.ts`、`public/_headers`、`public/` 资源存在性（icons/hero/badges/cards/skins/companion/models）、`index.html`、`package.json` 脚本、`.github/workflows/deploy.yml`、`.github/workflows/deploy-cf.yml`
- 页面：`src/HomePage.tsx`、`src/SettingsPage.tsx`、`src/Onboarding.tsx`、`src/PrivacyPage.tsx`、`src/Season2WelcomeModal.tsx`、`src/settings/Collapsible.tsx`、`src/SettingsPage.tsx` 导入/重置入口
- 数据生命周期：`src/backup/{backup,backup-service,BackupCard}.ts(x)`、`src/backup/backup.test.ts`、`src/reset/{reset,ResetCard}.ts(x)`、`src/sync/account.ts` + `account.test.ts`、`src/sync/engine.ts` + `engine.test.ts`、`src/sync/CloudSyncCard.tsx`、`src/sync/sync-keys.ts`、`src/data/api.ts`、`src/sync/kick.ts`
- 图鉴/勋章：`src/dex/{dex-service,DexWall,MonsterImage,capture,monster-defs}.ts(x)`、`dex-service.test.ts`、`src/badges/{BadgeWall,BadgeCard,evaluate,stats-derive,badge-service,badge-defs}.ts(x)`（S1/S2）
- 管理后台：`src/admin/{AdminPage,format,admin-api}.ts(x)` + `format.test.ts`
- 考试/提醒：`src/exams/{ExamConfig,exams-service}.tsx/ts`、`src/exams/acuity.ts`、`src/reminder/{ReminderCard,ics}.ts(x)`
- 统计 UI：`src/stats/{StatsPage,LineChart,BarChart,DualLineChart}.tsx`（只看渲染/权限/i18n，未复核数值口径）
- 旧审计对照：`docs/testing/blackbox-2026-12-02/defects.md`（仅核对 DEF-04/05/07/08/11/12/14 相关现状）

**未覆盖**：Wave A-D 的专属模块（训练状态机、数值口径、后端 SQL、同步合并算法细节）；未做浏览器/实库实测（需要主代理复验的项见文末）。

---

## 发现

### Critical

（无）

### High

#### W-E-01 未登录时的同步会清空整个 outbox，连带删除 `op='delete'` 墓碑，导致已删除记录复活

- **位置**：`src/sync/engine.ts:302-307`
- **证据**：
  ```ts
  const acc = await getAccount()
  if (!acc) {
    // 没登录：纯本地使用，一个请求都不发。顺手清掉 outbox——未登录是**默认状态**，
    // 只进不出会无界增长（约 20 行/天）。注册/登录时的 pushAll() 会把存量全推一遍，不会丢。
    await db.outbox.clear()
    return 'skipped'
  }
  ```
  对比 `src/sync/account.ts:70-75` 明确写着墓碑**刻意不清**：`pushAll()` 从现存行读取、**重建不出墓碑**，清掉就等于永久丢失删除意图，重新登录从 seq 0 拉会把云端那条正常 payload 写回本地（“被复活”）。而 `src/sync/engine.ts:397` 的 `startSync` 在启动时立刻 `schedule(0, ...)`，未登录状态每台设备启动都会跑一次这里；`online` 事件也会触发（`:392-395`）。`clearAccount()` 只删 `op='put'` 的 outbox 行（`account.ts:84-87`），保留墓碑，但下一次引擎启动/上线就被 `db.outbox.clear()` 全部抹掉。
- **场景**：①登录设备上家长删除一条验光记录（或未来任何带墓碑的删除），此时离线/尚未同步成功；②家长点“退出登录”（`clearAccount` 保留墓碑与 `boundUserId`）；③App 重启或网络恢复 → `syncNow` 发现无账号，`db.outbox.clear()` 清掉墓碑；④重新登录同一账号，`auth()` 把 `lastPulledSeq` 重置为 0（`account.ts:217`），全量拉取 → 云端那条删除前的记录仍在，`mergeRecord(local=null, remote=put)` 把它写回本地；另一台设备也永远看不到这次删除。
- **影响**：用户明确的“删除验光记录”在跨设备/重新登录后静默复活；与 `AGENTS.md` 与 `clearAccount` 注释中“退出登录保留 outbox 里的墓碑”的数据安全口径直接冲突。纯本地未登录用户不受影响，凡是用过云同步的家庭都会踩到。
- **建议**：未登录分支只清理 `op='put'` 的行（与 `clearAccount` 一致），保留 `op='delete'` 墓碑；或改为给墓碑加归属（userId）并保留。补一条单测：未登录时 outbox 中 delete 行必须保留。
- **置信度**：高（代码路径 + 启动即调度两条都直接可读；已有测试 `engine.test.ts:73-81` 只塞了 `op:'put'` 行并断言 outbox 归零，未覆盖墓碑，等于把该行为固化成了测试而不自知）
- **是否已有测试锚定**：部分（`engine.test.ts:73-81` 锚定了“未登录清空 outbox”，但没有 delete 行；`account.test.ts:62-66` 锚定 `clearAccount` 保留 `boundUserId`，未测 outbox 墓碑保留）

#### W-E-02 「清空训练数据」只清本地业务表，不产生删除墓碑、不动 outbox/syncMeta，云端数据原样保留

- **位置**：`src/reset/reset.ts:8-32`（清表清单 `:9-31`）；文案 `src/i18n.tsx:432`、`:1245`
- **证据**：
  ```ts
  export async function resetTrainingData(): Promise<void> {
    await db.transaction('rw', [db.sessions, db.checkins, db.badges, db.monsters, db.rewards, db.redemptions, db.exams,
      db.cards, db.bossWeeks, db.companions, db.companionItems, db.questClaims, db.wishes], async () => {
        await Promise.all([db.sessions.clear(), ... db.wishes.clear()])
    })
  }
  ```
  注释仍写“7 张 Dexie 表 / 后端 SQLite…不再被前端调用”，已过时；函数不写 outbox、不清 `lastPulledSeq`、不调用任何删除推送。UI 文案只说“清空全部打卡、积分、图鉴、兑换、验光记录……（保留屏幕标定和设置）”，未说明云端。重置后 `window.location.reload()`（`ResetCard.tsx:18-20`）。
- **场景**：已登录账号（尤其已绑定云同步）点“清空数据”→ 本地 13 张表清空、页面刷新；云端 records 原样保留。之后：①家长重新登录（`lastPulledSeq` 被 `auth()` 置 0）→ 全部旧记录/图鉴/勋章/积分被拉回本地；②换设备或重装 App 登录同一账号 → 旧数据全部出现；③另一台已绑定设备继续在线 → 它的数据仍在；④若重置时 outbox 里还有未推送的 put（如离线刚练的 session），重启后引擎推送这些 put，把已删记录重新写回云端（以及 `rescanOrphans` 不会捞已清空的行，但 outbox 残留的行仍在）。
- **影响**：家长为保护隐私或“重开账本”执行的数据删除在云端无效、且无任何提示；换设备/重登后完整反噬。对儿童训练/验光数据来说属于数据删除承诺失效；与隐私页“清空训练数据删除本机数据”的限定其实一致（`i18n.tsx:647` 只写“删除本机数据”），但普通用户无法从重置卡文案获知这一点。
- **建议**：明确产品语义后再实现：若重置即“本机重置”，文案必须显著提示“云端数据不受影响，请另在云端处理”，并清空/作废 outbox 中的 put、重置游标；若语义为“删除全部数据”，则要针对 13 类表逐条入队 delete 墓碑（或调用服务端删除接口）并等待推送成功再清本地。无论哪种都要先处理 outbox 残留 put。
- **置信度**：高（代码直接可见；`reset.ts` 无任何同步相关调用）
- **是否已有测试锚定**：无（`src/reset` 下无测试文件；`src/backup/backup.test.ts` 只覆盖纯函数 `backup.ts`，未测 `reset.ts`/`backup-service.ts`）

#### W-E-03 恢复备份不处理 outbox / 游标 / 墓碑，且沿用旧 `updatedAt` 全量重推，云端与本地的收敛语义不成立

- **位置**：`src/backup/backup-service.ts:57-97`；`src/data/api.ts:49-52`、`:157-158`、`:161-195`
- **证据**：
  - `restoreBackup` 清空并 `bulkPut` 13 张表后，遍历 `file.settings` 写回 `fzp.*`，然后 `await pushAll()`（`:96`）。**没有** `db.outbox.clear()`、`setLastPulledSeq(0)`、删除备份中缺失行的墓碑、或重置 `syncMeta` 中的错误/同步状态。
  - `pushAll()` 用 `const keep = { keepUpdatedAt: true }`（`api.ts:181`），`enqueuePut` 注释（`api.ts:49-52`）明确：沿用行内既有 `updatedAt`，“若盖上本机时间，本设备会凭 LWW 压掉另一台设备后写的合法修改”。服务端 upsert 条件是 `ON CONFLICT DO UPDATE … WHERE excluded.updated_at > records.updated_at`（`api.ts:157-158` 注释）。
  - 恢复后没有等待推送完成就 `window.location.reload()`（`BackupCard.tsx:26-28`）。
- **场景**：
  1. 已登录设备，云端有记录被删除（墓碑，`updatedAt=T2`），本地在 T1 做过备份；导入 T1 备份：该记录被 `bulkPut` 回本地并以 T1 的 `updatedAt` 入 outbox；服务端因 T2 > T1 拒绝覆盖；本地暂时有、云端无/有墓碑 → 两台设备长期不一致；之后任何一次从 seq0 的拉取会把本地这条再删掉（或反之）。
  2. 备份后本地又产生、且未同步的 outbox put（或删除墓碑）仍留在 outbox 中；恢复备份后这些“旧动作”会被继续推送到云端，覆盖刚恢复出来的数据或删除云端记录；而备份里“没有的行”不会被生成墓碑，云端仍保留。
  3. 备份是另一台设备的：`file.settings` 里的 `fzp.cssPxPerMm` 被写回本机（见 W-E-11），恢复后若没按提示重新标定，视标物理尺寸按旧设备参数渲染；`fzp.flipMs`、`fzp.optotypeSizeMm` 等也会被覆盖。
  4. 老备份（v6 之前行里无 `uuid`/`updatedAt`）`bulkPut` 后由 `pushAll` 重新派生 uuid；这部分依赖确定性派生（AGENTS 已记），但配合上面的 LWW 仍然无法保证覆盖云端较新记录。
- **影响**：备份恢复在带云同步的账号上不是“恢复到备份时刻”，而是与云端旧墓碑/旧 outbox 动作互相打架，出现本地/云端长期分叉、恢复后被再次删除或被旧 pending put 覆写；且恢复前没有清理 outbox，属于真实可复现的数据安全问题。
- **建议**：恢复流程开始时先停同步/清空 outbox、清 `lastPulledSeq`（或将其设为云端最新游标）；对备份中相对现有本地/云端“缺失”的 row 需要决策是否需要墓碑（备份不是删除操作时通常不应产生墓碑，但必须清掉旧墓碑）；恢复后以“重新拉取+合并”而非“旧时间戳重推”收敛；至少对 `fzp.cssPxPerMm` 等设备相关键在恢复后强制重新标定/提示。补单测覆盖 outbox/游标状态。
- **置信度**：中高（客户端代码路径确定；服务端 LWW 条件来自仓库内注释与 AGENTS.md，未在本次实库复核）
- **是否已有测试锚定**：无（无 `backup-service.ts` 测试；`backup.test.ts` 仅校验纯函数序列化/校验）

### Medium

#### W-E-04 注册新账号不受 `boundUserId` 保护，会把本机上一个账号的数据静默全量推入新账号

- **位置**：`src/sync/account.ts:131-141`（`if (p.isRegister) return 'push'`）、`:207-224`；测试 `src/sync/account.test.ts:72-74`
- **证据**：
  ```ts
  export function mergeDecision(p: {...}): 'push' | 'ask' | 'skip' {
    if (p.isRegister) return 'push'                       // 新号：这台设备的数据本来就是它的
    if (p.boundUserId === null || p.boundUserId === '') return 'push' // 从未绑定过
    ...
  }
  ```
  测试显式锚定：`it('注册：一定推（这台设备的数据本来就是这个新账号的）', ... mergeDecision({ ...base, isRegister: true, boundUserId: 'u1' })).toBe('push'))`（`account.test.ts:72-74`）。同时 `countLocalRows()` 只统计 7 张旧表（`account.ts:143-150`），即使只存在 cards/boss/companions/companionItems/questClaims/wishes 也不被计入 `localRows`。
- **场景**：家庭 iPad 先登录账号 A（A 的训练、验光记录已在本地且已上云），退出登录（`clearAccount` 保留业务数据与 `boundUserId=A`）；亲友/家长在同一设备用另一邮箱注册新账号 B（注册 Tab 在 `CloudSyncCard.tsx` 始终可用）。`mergeDecision` 因 `isRegister` 直接返回 `push`，`pushAll()` 把本机 A 的全部 7 类旧数据（加上 `pushAll` 中其余 13 类实际也全推）入队并推到 B 的云端。由于一期没有删记录/删号 UI，这批数据不可撤回；A 的孩子训练与验光记录进入 B 的账号。
- **影响**：跨账号儿童隐私/验光数据泄漏，违背 `account.ts:126-129` 注释自己写的“不做跨账号历史合并”的设计目标；注册路径是当前唯一绕过 `boundUserId` 的路径。测试把该行为当作预期，属于“测试锚错了需求”。
- **建议**：注册也走 `boundUserId` 判断：若已绑定其他账号且本机有业务数据，应先确认（复用 `confirmMerge`）或直接跳过全量上推；`countLocalRows()` 覆盖全部 13 张表。同步修改 `mergeDecision` 与测试。
- **置信度**：高（代码与测试都直接证明）
- **是否已有测试锚定**：有，但锚定的是当前有问题的行为（`account.test.ts:72-74`）

#### W-E-05 PWA 预缓存清单漏掉 `cards/**`，离线时卡册图片不可用

- **位置**：`vite.config.ts:43-44`；卡册图片 `public/cards/*.webp`（16 张、约 1.9MB，已存在于 `public/`）
- **证据**：
  ```ts
  globPatterns: ['**/*.{js,css,html}', 'badges/*.webp', 'hero.webp', 'icon-*.png', 'apple-touch-icon.png', 'skins/**/*.{webp,png}', 'companion/**/*.webp'],
  ```
  有意列出了 `skins/**`、`companion/**`，但没有任何 `cards/**` 模式；注释（`:41-42`）称“预缓存…离线结算、换肤预览与伙伴小屋才不会坏图”，却未覆盖卡册。
- **场景**：PWA 安装后离线（或联网但未打开过某张卡）：进入卡册/开卡包看到新卡 → 图片请求 `cards/...webp` 未在 precache，运行时缓存也没有（只有正常加载过一次后 `sw.ts:140-151` 才能回填），SW 走 fetch 失败返回 503 → `CardImage` 走渐变+编号回落（可用但无图）；已联网打开过的卡才会进 `fq-runtime`。首次离线开包（或网络差）时整包卡面掉图。
- **影响**：卡册（孩子高频入口）离线体验不完整；`CardImage` 有纯色回落所以不白屏，但“离线可用”的 PWA 承诺对卡册不成立。
- **建议**：在 `globPatterns` 增加 `'cards/**/*.webp'`（并核对预缓存总大小，1.9MB 可接受）；或对 cards 采用与 models 类似的“首次在线按需 runtime cache + 缺图提示”。
- **置信度**：高（配置与磁盘文件对照直接可见）
- **是否已有测试锚定**：无（未见对 vite PWA glob 的契约测试；`public/` 资源截图/黑盒脚本未覆盖离线卡面）

#### W-E-06 Service Worker 安装阶段吞掉所有预缓存失败仍立即 `skipWaiting`，激活后又删除旧缓存

- **位置**：`src/sw.ts:52-63`（尤其 `:57-60`）、`:65-77`、`:91-105`
- **证据**：
  ```ts
  const cache = await caches.open(PRECACHE)
  await Promise.all(
    PRECACHE_URLS.map((u) => cache.add(u).catch(() => undefined)),
  )
  await sw.skipWaiting()
  ```
  激活时 `keys.filter(k => k.startsWith('fq-precache-') && k !== PRECACHE).map(k => caches.delete(k))`（`:72-73`），随后 `clients.claim()`。导航请求只要当前 `PRECACHE` 里 `index.html` 命中就直接返回（`:96-97`），不联网刷新。
- **场景**：新版本发布时孩子处于弱网（`index.html` 可能已缓存成功，但某个新 hash 的 JS/CSS chunk 请求失败或 404）；install 吞掉失败并 `skipWaiting`，activate 把上一版完整的 `fq-precache-*` 删除；当前版缓存不完整。之后离线打开：导航拿到新 `index.html`，其引用的未缓存 chunk 在 precache 与 runtime 都找不到 → 503 “offline”；应用白屏/卡在加载。即使在线，`index.html` 永远 cache-first，而缺失资源走网络重试；若该 chunk 本身发布异常/弱网持续，用户无法回退到上一版。`
- **影响**：一次弱网更新即可把设备从“上一版离线可用”变成“新版离线不可用”，且旧版被删无法回退；对儿童离线训练场景风险直观。
- **建议**：install 对核心 shell 资源用不吞错的方案（收集失败列表，任一失败则让 install reject，不 `skipWaiting`，保留旧版本继续服务）；或只在全部关键资源成功后再 swap 缓存，失败保留旧 `fq-precache` 并延后重试。导航可考虑 stale-while-revalidate / 至少在网络可用时更新 index。
- **置信度**：高（逻辑直接可见；实际触发取决于更新时网络/部署原子性）
- **是否已有测试锚定**：无（`sw.ts` 无单测；`sw-route` 只测 `/api` 放行）

#### W-E-07 管理后台 kind 标签仅覆盖 7 个旧 kind，新增 6 类同步数据回退显示原始英文 key

- **位置**：`src/admin/format.ts:18-20`、`:39-41`；`src/admin/AdminPage.tsx:116-122`；字典已有 `src/i18n.tsx:706-711`（zh）/`:1512-1517`（en）；同步全集 `src/sync/sync-keys.ts:17-20`
- **证据**：
  ```ts
  const KIND_KEYS = new Set(['session', 'checkin', 'badge', 'monster', 'reward', 'redemption', 'exam'])
  export function kindLabelKey(kind: string): string | null {
    return KIND_KEYS.has(kind) ? `admin.kind.${kind}` : null
  }
  ```
  `AdminPage.tsx:117-121`：`const key = kindLabelKey(k.kind); ... {key !== null ? t(key) : k.kind}`。`i18n.tsx:706-711` 已有 `admin.kind.card`/`boss`/`companion`/`companion_item`/`quest`/`wish` 的中英文文案，却没有被 `KIND_KEYS` 收录；`KINDS`（`sync-keys.ts:17-20`）为 13 类。
- **场景**：管理员打开设置 → 管理后台，只要云端存在 card/boss/companion/companion_item/quest/wish 任一记录，“记录量”卡片就显示 `card · 5（+2）`、`boss · 1` 等原始英文 kind，中文界面尤其突兀；对应的中文“卡册/周Boss/搭档/装扮/任务/愿望”字典存在但永远用不上。`format.test.ts` 只测旧 kind（`'profile' → null`），`i18n.test.ts:55-56` 也手抄旧 7 个，遗漏未暴露。
- **影响**：管理后台数据展示不一致、可读性差；新同步类型加入后 UI 静默劣化，且 i18n 测试给人“已覆盖”的错觉。
- **建议**：`KIND_KEYS` 改为从 `KINDS` 派生（或增加 parity 测试遍历 `KINDS`），`i18n.test.ts` 的 admin kind 列表同步从 `KINDS` 派生。
- **置信度**：高（字典与集合直接对照）
- **是否已有测试锚定**：无（测试只锚旧 kind；现有测试全绿不暴露此问题）

#### W-E-08 隐私政策页的“同步数据清单”未随 6 个新同步 kind 更新

- **位置**：`src/i18n.tsx:639`（zh）、`:1448`（en）；实际同步 [src/sync/sync-keys.ts:17-20](src/sync/sync-keys.ts)、[src/data/api.ts:27-43](src/data/api.ts)
- **证据**：隐私政策 `privacy.s1.b` 只列“家长邮箱、训练记录、打卡与积分、勋章与图鉴、奖励兑换记录、验光数据”，并称“屏幕标定、皮肤等设备设置不上传”；但同步层实际还上传 `cards`（卡册/开卡记录）、`boss`（周 Boss 战果）、`companions`、`companionItems`（搭档/装扮）、`questClaims`（每日任务领取）、`wishes`（愿望扭蛋及兑换）、`redemptions` 等共 13 类；孩子/家长自设的愿望内容（`wish`）可能包含家庭生活描述，未在隐私页披露。
- **场景**：监护人阅读隐私页判断哪些孩子数据会离开设备，按现有文案无法知道卡册抽卡、任务、周 Boss、搭档装扮、愿望池与愿望兑换结果也已上云（并同步到其他设备）；与《儿童个人信息》专节承诺的“仅收集列明项”存在不一致风险。
- **影响**：合规/信任缺陷；家长同意的基础信息不准确。另外 `privacy.s2.b` 声称“档案只存昵称”，当前单档案 `default`，没有昵称输入/上传，表述亦与实现不完全对应。
- **建议**：更新 zh/en 隐私政策逐一列出 13 类同步数据（尤其 wishes/quest/companion/boss/card），并核对“档案只存昵称”与实际字段；最好把“当前同步 kind 清单”做成源文本/契约测试引用 `KINDS`，防止下次加 kind 再漏。
- **置信度**：高（文案与 `KINDS`/`TABLE_OF` 直接对照）
- **是否已有测试锚定**：否（`i18n.test.ts:133-138` 只测隐私 6 节 key 是否存在，不测内容与实际同步范围一致）

#### W-E-09 备份/恢复与清空卡片缺少异常处理与防重入，恢复失败无用户反馈

- **位置**：`src/backup/BackupCard.tsx:22-29`（`onImport` 无 try/catch）、`:36`（`onClick={async () => { await exportBackup(); ... }}` 无 catch）、`:37-44`；`src/reset/ResetCard.tsx:15-21`；`src/backup/backup-service.ts:96` 的 `pushAll()` 内部 catch 静默
- **证据**：
  ```ts
  // BackupCard.tsx:22-29
  async function onImport(f: File) {
    const file = await parseBackupFile(f)
    if (!file) { setMsg(t('backup.badFile')); return }
    if (!window.confirm(t('backup.confirm', ...))) return
    await restoreBackup(file)
    window.alert(t('backup.done'))
    window.location.reload()
  }
  ```
  `restoreBackup` 的 Dexie 事务/`bulkPut` 或 settings 写入抛错时（如 IndexedDB 配额满、Safari 存储被回收、损坏但通过结构校验的行），Promise reject 未捕获，没有消息、没有恢复按钮状态，页面停在原地；导入过程中若已清表但 bulkPut 失败，事务应回滚（事务内），但 `fzP.*` 写入在事务外（`backup-service.ts:86-88`），可能只写回部分 settings。`exportBackup` 的 Blob/URL/apk 异常同样无提示。`ResetCard` 双击可在第一次 `resetTrainingData` 完成前发起第二次，也没有 busy/禁用态；`BackupCard` 导入期间无 busy 锁。
- **影响**：用户最需要明确反馈的数据恢复/导出失败场景静默；低配 iPad/存储紧张时可能出现“点了没反应/以为成功”的错觉；重复点击导致重复清表/导入。
- **建议**：`onImport`/`onExport`/`onReset` 增加 `try/catch/finally` 与 `busy` 状态、错误文案（区分解析失败、写入失败、配额）；把 settings 写回并入事务/失败回滚；导入成功后若 pushAll 失败不影响本地成功提示，但记录错误。
- **置信度**：高（代码直接可见）
- **是否已有测试锚定**：无

#### W-E-10 设置页拍子度数/翻拍速度与训练页 `readFlipMs` 未过滤 `NaN`，脏 localStorage 可让翻拍过渡瞬间跳过

- **位置**：`src/SettingsPage.tsx:43-50`（`const v = lsGet('fzp.flipperD'); return v ? Number(v) : 2`，`flipMs` 同理）、`:85-86`（`lsSet('fzp.flipMs', String(flipMs))`）；`src/training/TrainingPage.tsx:64-66`（`readFlipMs`）；`src/challenge/ChallengePage.tsx:61`
- **证据**：
  ```ts
  const [flipperD, setFlipperD] = useState(() => {
    const v = lsGet('fzp.flipperD')
    return v ? Number(v) : 2
  })
  const [flipMs, setFlipMs] = useState(() => {
    const v = lsGet('fzp.flipMs')
    return v ? Number(v) : 900
  })
  ```
  `Number('abc')` → `NaN`，`v ? ...` 对非空字符串为真；`useEffect` 会把 `'NaN'` 写回 localStorage。`readFlipMs` 同样 `v ? Number(v) : TRANSITION_MS`；训练页 `setTimeout(..., flipMs)`（`TrainingPage.tsx:275`）收到 `NaN` 时浏览器按 0ms 调度，翻拍阶段一闪而过；动画 `animation: fzpFlip3d ${flipMs}ms` 也失效。挑战页 `Number(lsGet('fzp.flipMs'))` 同样依赖 `challengeFlipMs` 是否对 NaN 做了钳制（未在本次范围核实其兜底，建议一并核查）。
- **场景**：历史版本/手工改 localStorage/同步恢复设置把 `fzp.flipMs` 或 `fzp.flipperD` 写成非数字字符串后：设置页显示 NaN（度数和翻拍速度按钮均不选中高亮），翻拍速度实际 0ms；若 `flipperD=NaN` 虽当前只做显示/建议，但界面失去可读性。与 AGENTS.md 已修的 `sanitizeSizeMm`/`readPxPerMm` 属同类“脏参数静默生效/失真”缺口；而且这是训练节奏的医学相关参数（翻拍太快孩子来不及真翻）。
- **建议**：为 `flipperD` 与 `flipMs` 加 `Number.isFinite`/白名单校验（非法回默认 2 / 900，或类似 `sanitizeDurationSec` 的出口）；`readFlipMs` 走同一个 sanitize 出口；为 `ChallengePage` 确认 `challengeFlipMs` 对 NaN 的行为并补测。
- **置信度**：高（纯函数行为直接可推；触发需脏 localStorage）
- **是否已有测试锚定**：无（现有测试未覆盖 flipperD/flipMs 脏值）

### Low

#### W-E-11 恢复备份会把设备相关设置（含屏幕标定 `fzp.cssPxPerMm`）覆盖为备份来源设备的值

- **位置**：`src/backup/backup-service.ts:7-15`（收集全部 `fzp.*`）、`:86-88`（逐键写回）；提示文案 `src/i18n.tsx:421`、`:1234`
- **证据**：`collectSettings()` 遍历 localStorage 所有 `fzp.` 键，包括 `fzp.cssPxPerMm`、`fzp.optotypeSizeMm`、`fzp.flipMs`、`fzp.flipperD`、`fzp.challengeBest` 等；`restoreBackup` 在表写回后直接 `lsSet(k, v)`。完成提示“若更换了设备，请到设置里重新完成屏幕标定”（`i18n.tsx:421`）只是事后提示，不阻止使用**旧设备标定值**继续训练；`fzp.optotypeSizeMm` 若与旧像素比不配套，视标物理尺寸直接错。
- **场景**：家长在旧 iPad 上标定 20 px/mm、视标 0.7mm，导出备份；换新 iPad 后导入备份 → 新设备 `fzp.cssPxPerMm=20` 直接生效，若不手动重新标定，所有视标按错误像素比显示（医学刺激强度失真），而 HomePage 的 `calibHint` 只在 `readPxPerMm()===null` 时显示（`HomePage.tsx:157`），此时不会提醒。
- **影响**：跨设备恢复后静默使用错误的标定值；对孩子训练强度是医学相关风险。此外 `fzp.lastBackupAt` 等设备状态、`fzp.challengeBest` 等也被迁移。
- **建议**：把设备相关键（至少 `cssPxPerMm`、`optotypeSizeMm` 等）从备份 settings 中排除或恢复后强制清空并引导重新标定（`readPxPerMm()` 变 null，HomePage 提示自然出现）；提示只在标定前进行具体指引。
- **置信度**：高（代码路径明确），影响取决于用户是否按提示重做标定
- **是否已有测试锚定**：无

#### W-E-12 提醒时间可被清空并写入非法 ICS；ICS 生成缺少文本转义/折行与输入校验

- **位置**：`src/reminder/ReminderCard.tsx:10-14`、`src/reminder/ics.ts:7-8`、`:17-22`
- **证据**：
  ```ts
  const [time, setTime] = useState(() => lsGet('fzp.reminderTime') || '19:00')
  function onAdd() {
    lsSet('fzp.reminderTime', time)
    const ics = buildReminderIcs(toDateStr(new Date()), time, ...)
  }
  ```
  `ics.ts:8`：`const dt = `${startDate.replace(/-/g, '')}T${time.replace(/:/g, '')}00``。若用户在 `<input type="time">` 清空 time（部分浏览器/桌面可清空），`time=''` 会写入 localStorage 且生成 `DTSTART:YYYYMMDDT00`（不合法时间，日历导入可能拒绝或显示错时间）；`buildReminderIcs` 对 `summary/description` 直接拼接，未按 RFC 5545 转义 `, ; \` 换行，也未做 75 字节折行；提示音等目前文案较短，风险潜在但一旦英文/新文案含逗号/分号或长文本就会破坏 ICS 字段。
- **影响**：生成的 `.ics` 可能无法导入（空时间）；未来文案变动/用户自定义字段含特殊字符会破坏日历事件。
- **建议**：`onAdd` 校验 `time` 必须匹配 `HH:MM`，为空/非法时不写入并提示；`buildReminderIcs` 做 text escaping（`\\,` `\\;` `\\n` 等）与按 75 octet 折行（注意 UTF-8），并补单测覆盖。
- **置信度**：高（空时间路径确定；转义为 RFC 合规缺口）
- **是否已有测试锚定**：无（`ReminderCard.tsx`/`ics.ts` 未见单测）

#### W-E-13 手动「立即同步」把 busy/skipped/unauthorized 一律显示为同步失败

- **位置**：`src/sync/CloudSyncCard.tsx:108-113`
- **证据**：
  ```ts
  const r = await syncNow()
  setSyncSummary(getLastSyncSummary())
  setStatus(r === 'ok' ? 'ok' : 'failed')
  ```
  而 `syncNow` 可返回 `'skipped' | 'busy' | 'ok' | 'failed' | 'unauthorized'`（`engine.ts:287`）；`onSubmit` 路径（`:104`）对 `unauthorized` 显示 failed、对 skipped/busy 显示 idle。手动同步场景下若另一个同步正在进行（`running` 锁，返回 `busy`）或 token 失效（`unauthorized`），界面只显示通用“同步失败”而不是“正在同步，请稍后”/“登录已失效请重新登录”；虽然 `lastError` 可能同时显示 `sync.needRelogin`（`refresh()` 读取），但状态汇总本身是误导性的。
- **影响**：排障/家长体验：明明正在同步或只需重新登录，却显示失败；可能诱导反复点同步或误以为数据丢失。
- **建议**：按 `SyncOutcome` 分别映射状态与文案（busy→“正在同步”、skipped→“未登录”、unauthorized→重新登录指引）；对 `syncNow` 返回值做穷尽 switch 或类型映射。
- **置信度**：高（代码直接可见）
- **是否已有测试锚定**：无（组件无测试）

#### W-E-14 第二季欢迎弹窗对老用户强制先“领取”才能关闭，且无关闭/错误兜底与对话框语义

- **位置**：`src/Season2WelcomeModal.tsx:83-114`、`:21-31`；`src/App.tsx:90-95`
- **证据**：`!claimed ? <button CTA onClick={onClaim}> : <div>...<button onDone>later</button></div>`：未点击领取前不渲染任何关闭按钮/遮罩点击关闭；`onClaim` 只有 `try/finally` 没有 `catch`（`grantGiftItem` 抛错时 `busy` 复位但无提示，且 `void onClaim()` 的 rejection 未捕获）；外层 `div` 无 `role="dialog"`/`aria-modal`/焦点陷阱/ESC 处理。App 侧 `Promise.all([db.sessions.count(), db.checkins.count()]).then(...)`（`App.tsx:72-79`）无 `.catch`，且新用户静默赠送（`:76-77`）失败时也未处理。
- **场景**：老用户弹窗后想先关闭去训练——只能点“领取圣诞帽”后才出现“稍后”；若 `grantGiftItem` 因 IndexedDB 异常失败，按钮恢复但页面无任何错误文案；读屏用户进入该弹窗不会被告知是模态对话框，Tab 仍可走到后面被遮挡的导航。
- **影响**：体验/可访问性问题，不是数据损坏；与全站弹窗普遍缺少 dialog 语义一致（见 W-E-16）。
- **建议**：允许未领取时关闭（或明确产品上必须领取则至少提供“稍后”）；`onClaim` 增加 catch 与错误文案；补 `role="dialog" aria-modal="true" aria-labelledby`、ESC、焦点管理；App 中 DB 查询加 catch。
- **置信度**：高（代码直接可见）；“必须领取”是否为产品有意决定不明
- **是否已有测试锚定**：无

#### W-E-15 考试记录表单不做日期校验/重复日期校验，输入无标签（仅 placeholder），写入错误未处理

- **位置**：`src/exams/ExamConfig.tsx:21-29`、`:35-39`、`:45`
- **证据**：`onAdd` 只校验 `!date || !isValidAcuity(l) || !isValidAcuity(r)`；`<input type="date">` 无 `max`，可选未来日期；同一天可重复添加多条（同一日期多条记录在 `listExams` 中并存）；三个文本框只有 `placeholder` 没有 `<label>`/`aria-label`，读屏用户无法得知“左眼/右眼/备注”；`addExam`/`deleteExam` 调用没有 catch，IndexedDB 失败时无提示。列表用 `x.left.toFixed(1)` 显示（`:44`），后台若存了更多精度会四舍五入显示（`isValidAcuity` 是否限制小数位未核）。
- **影响**：可插入未来/重复验光记录，影响后续图表趋势（W-D 数值口径以外，UI 层面没有防呆）；可访问性不足；写入失败静默。
- **建议**：`max={toDateStr(new Date())}`；同日期给出已存在提示或允许修改；为输入框补 `<label>`/`aria-label`；`onAdd`/删除包 try/catch；显示精度与校验规则统一。
- **置信度**：中（未来日期/重复日期是否属于产品允许取决于验光录入场景；可访问性与错误处理是确定的）
- **是否已有测试锚定**：无

#### W-E-16 全局可访问性与 i18n 细节：`lang` 写死中文、弱对比色、部分硬编码中文标点/全角括号、弹窗与图表语义缺口

- **位置**：`index.html`（`<html lang="zh-CN">` 硬编码；切到英文后文档语言仍中文）；`src/index.css`（`--muted: #9a8fc0`，白底对比约 2.9:1，不达 WCAG AA 正文 4.5:1；`.fq-page{max-width:460px}` 单列布局在 1440 宽屏下大面积留白）；`src/stats/StatsPage.tsx:108`（`join('、')` 英文界面仍用中文顿号）；`src/admin/AdminPage.tsx:121`（`（+n）` 全角括号）；`src/stats/{LineChart,BarChart}.tsx`（固定 `id="lcFill"/"bcFill"`，同页多图会产生重复 DOM id；SVG 只有整体 aria-label，无数据表/逐点可读值）；各弹窗（Onboarding、Season2WelcomeModal、Privacy 等）未见 `role="dialog"/aria-modal`/焦点陷阱/ESC；`.fq-btn` 等未定义 `:focus-visible`（浏览器默认 outline 仍在，但主题按钮上视觉弱）。
- **证据/场景**：英文界面下屏幕阅读器仍以中文发音；低视力家长在浅紫底上看灰色辅助文案吃力；同页出现多张折线图（如统计页 + 管理页同屏不太可能，但 StatsPage 有 Line/Bar 多个渐变 id 复用；若同页两个 LineChart 会有重复 id）；键盘用户无法通过 Tab 在 SVG 图表读到具体数值；弹窗打开时背景内容仍可被 Tab/读屏访问。
- **影响**：可访问性/i18n 质量与多语言一致性；不影响数据正确性。
- **建议**：`document.documentElement.lang` 随 `useLang/setLang` 更新；提高 `--muted` 对比或限制其用途；英文文案用 `Intl`/条件分隔符；SVG 渐变 id 用 `useId()`；图表提供 `<table>`/`aria-describedby` 或逐点标题；弹窗统一抽 `<Modal>`（role/aria-modal/focus trap/ESC）并补 `:focus-visible`；1440 下考虑多列或更大 `max-width`（产品建议）。
- **置信度**：高（静态代码/样式直接可见）；对比度为计算近似值
- **是否已有测试锚定**：无（除 layout-budget/css-contract 只测数字契约，不测上述）

#### W-E-17 GitHub Pages 热备流水线没有跑测试与类型检查，质量门与主链不一致

- **位置**：`.github/workflows/deploy.yml:30-35`（仅 `npm ci` → `npm run build`）；对照 `.github/workflows/deploy-cf.yml:34-43`（`npm test`、`typecheck`、`typecheck:functions`）
- **证据**：`deploy.yml` 无任何 `npm test`/`npm run typecheck` 步骤，push master 即直接构建并发布到 GitHub Pages；`deploy-cf.yml` 不跑 `npm run test:api`（AGENTS.md 已明示为已知缺口，不作为新缺陷重复计）。
- **场景**：若主链因某原因未部署/失败，或热备被手动触发时，类型错误/单测红的代码可以直接发布到 Pages；且热备链 `VITE_BACKEND=off` 的行为差异没有自动校验。
- **影响**：双部署链质量门不一致，热备不“热备”；属于工程可靠性缺口。
- **建议**：在 `deploy.yml` 的 build 前补 `npm test`、`npm run typecheck`（与 CF 链对齐）；如需省时，至少 build 前 typecheck。
- **置信度**：高（YAML 直接可见）
- **是否已有测试锚定**：无

#### W-E-18 旧缺陷 DEF-14（首次捕获闪光不计 `owned`）仍存在，且被测试显式锚定

- **位置**：`src/dex/dex-service.ts:52-56`；测试 `src/dex/dex-service.test.ts:41-45`
- **证据**：`getDexProgress` 仅当 `ids.has(def.id)` 时 `owned++`，闪光行 id 为 `base~shiny`，不会计入本体；测试 `it('只有闪光、没有本体时：owned 是 0，shinyOwned 是 1，byWorld 也是 0', ...)` 明确断言 `owned=0`。`DexWall.tsx:61` 的 `shinyCount` 单独按 `MONSTER_DEFS` 过滤 `shinySet`，与 `ownedCount` 分开，逻辑一致。
- **场景**：孩子先抽到某只怪的闪光形态（`capture.ts` 先掷闪光骰，闪光可能先于本体出现）→ 首页/图鉴显示“已拥有 0/82”但“✨ 闪光 1/82”，卡面可看/可切换正常，但拥有数不增加；从收集进度看像没收集到，可能减少正反馈。
- **影响**：产品展示口径问题（不是数据丢失），且旧审计已提出；是否将“拥有闪光”视作拥有本体属于产品决策。
- **建议**：与产品确认口径：若闪光应计入“拥有”，首页/图鉴的 `owned` 改为 `本体 or 闪光` 的并集（仍保持分分母展示）；若维持“本体收集/闪光收集”分轨，至少在首页/图鉴用文案说明“拥有=本体，闪光单独计”，并同步更新测试注释。注意不要因为修复把 `owned` 顶到 >82（测试已警惕这点）。
- **置信度**：高（代码与测试直接可见；属于旧问题未修）
- **是否已有测试锚定**：有（`dex-service.test.ts:41-45` 锚定时为当前行为）

#### W-E-19 无 router 的视图状态：刷新/浏览器返回/深链均回到首页，子页状态不可恢复

- **位置**：`src/App.tsx:55-57`（`const [view, setView] = useState<View>('home')`）；无 history/popstate/URL 同步
- **证据**：14 个 View（`App.tsx:39`）全部由 `useState` 驱动，各子页（calib/speech/rewards/privacy/admin/challenge/cards/boss/companion/settings）靠 props 回调 `setView` 返回；没有 `history.back` 拦截、“返回”按钮或 URL hash。浏览器返回键在 PWA standalone 中通常退出/回到上一个网页，而不是回到上一 View；刷新永远回首页，自动训练中刷新会丢当前会话状态（训练未落库部分）。子页内返回目标硬编码（如 calib/speech/privacy 回 settings、rewards/challenge/cards 回 home）。
- **场景**：家长在设置→隐私页按系统返回/刷新 → 回首页或退出独立应用；从首页进入图鉴点开某怪放大，切走再返回状态归零；直接分享 `/?view=stats` 不存在。
- **影响**：体验/可发现性限制，非数据损坏；项目自始无 router，属于已知产品架构约束而非回归。
- **建议**：如需要，可用 `history.pushState` + `popstate`（轻量，不引入依赖）在 view 切换时压栈/恢复，至少覆盖子页返回与刷新；或在 PWA 内明确提供子页返回按钮（当前已有）并接受刷新回首页。列为产品/体验建议。
- **置信度**：高（代码直接可见）
- **是否已有测试锚定**：否

#### W-E-20 页面日期在挂载时计算，停留跨零点不更新（首页/设置/统计等）

- **位置**：`src/HomePage.tsx`（`refreshHome` 使用 `toDateStr(new Date())`，挂载时 `useEffect` 触发一次）；`src/SettingsPage.tsx:60-63`（挂载 effect）；`src/stats/StatsPage.tsx`（`weeklyReport(sessions, toDateStr(new Date()), ...)` 在渲染时算，但 `sessions` 只在挂载加载）
- **证据**：首页没有定时器/visibilitychange 监听在新一天重新计算 `getHomeStats(today, ...)`；“今天已练”/连续天数/今日门槛等状态在页面长期停留跨零点后会停留在昨天；设置页 `getHomeStats` 同样只挂载跑一次。PWA 常驻平板的场景更易发生。
- **场景**：孩子 23:50 打开首页停留，0 点后继续做题/看首页，首页仍显示昨天“已打卡”；或家长设置页停留过夜，跨天后积分数/门槛提示过时。
- **影响**：少量跨天边界下的展示滞后，通常是切换页面（view 变化导致重挂载）后恢复；不是数据错误（落库日期由操作时的 `new Date()` 决定）。
- **建议**：首页/设置页在 `visibilitychange` 或每分钟检查日期变化后触发 refresh；或将 `today` 放入基于 `setInterval` 的状态。
- **置信度**：高（代码结构直接可见）
- **是否已有测试锚定**：无

---

## 测试与契约缺口

1. **同步墓碑（delete）没有任何测试覆盖**：`engine.test.ts:73-81` 只塞 `op:'put'` 行验证未登录清空 outbox，恰好没有 delete 行；`clearAccount` 只测了 `boundUserId` 保留，没有断言 outbox 中 `op='delete'` 墓碑保留。本次 W-E-01 就是因为这条缺口被“测试绿灯”掩盖。
2. **`resetTrainingData` / `restoreBackup` 无行为单测**：`src/reset` 下无测试；`src/backup/backup.test.ts` 仅测 `backup.ts` 的序列化/校验纯函数，不接触 IndexedDB、`pushAll`、outbox、syncMeta。建议补 fake-indexeddb 测试：清空后 outbox/syncMeta 是否符合产品语义；恢复备份后 outbox/游标/其他本地行的期望状态。
3. **注册/换号路径的跨账号保护测试锚定了旧行为**：`account.test.ts:72-74` 期望 `isRegister:true, boundUserId:'u1'` → `'push'`，与跨账号保护的设计目标相反；`countLocalRows()` 只统计 7 表的缺口也无测试。
4. **管理员 kind 标签测试覆盖不全**：`format.test.ts:34-42` 只列旧 kind；`i18n.test.ts:55-56` 手抄旧 7 个 `admin.kind.*`，而字典已有 13 个；缺少从 `KINDS` 派生的 parity/覆盖测试。
5. **PWA 配置与 SW 行为无自动化契约**：没有测试断言 `injectManifest.globPatterns` 覆盖 `public/cards/**`、`badges/**`、`skins/**` 等；`sw.ts` 的 install 失败/缓存完整性/导航回退没有单测或 e2e；`sw-route.test.ts` 只测 `/api` 放行。
6. **设置/提醒/考试表单的边界值无测试**：`SettingsPage` 的 `flipperD`/`flipMs` NaN、`ReminderCard` 空时间、`ExamConfig` 未来/重复日期、`ics.ts` 转义/折行均无覆盖；组件因 vitest node 环境无 jsdom（见 `AdminPage.tsx:3-5` 注释）完全不在测试范围，属于结构性缺口。
7. **部署质量门**：`deploy.yml` 缺 test/typecheck；`deploy-cf.yml` 缺 `test:api`（后者 AGENTS.md 已记录为已知缺口，不重复计为新发现）。
8. **i18n 覆盖测试只查指定 key 清单**：`i18n.test.ts` 逐块手写 key 数组（如隐私、管理、卡册等），新增同步 kind 时隐私/管理 key 清单都手抄旧 7 项，导致“字典有、功能没接上”的缺口逃过测试；建议 clave 清单从定义数组（`KINDS`、`BADGES_S2` 等）派生，同时检查代码中实际引用的 `t('...')` 是否都有 key（静态扫描）。
9. **组件/弹窗语义无测试**：`role=dialog`、focus trap、ESC、`lang` 切换、对比色、reduced-motion 的 CSS 契约未覆盖；只有 layout-budget 数字契约。

## 已确认无问题的关键点（简短）

- **常驻导航恒 5 项**：`App.tsx:46-52`；`nav.test.ts` 锚定；移动端只留图标并用 `aria-label` 兜底无障碍。
- **待确认兑换红点（旧 DEF-04）已修**：`App.tsx:64-68` 在挂载/`view` 变化时刷新，并订阅 `onPendingChange`，实时更新；非仅挂载一次。
- **管理页 lazy + 就地 ErrorBoundary（旧 DEF？）**：`App.tsx:37` React.lazy + `:150-156` 局部 `<ErrorBoundary><Suspense>`；入口卡只在 `isAdmin` 时渲染（`SettingsPage.tsx:53-58`、`:62`），非管理员直接访问 API 由服务端 401/403 拒绝；在 D1 改 `is_admin` 后需重登（AGENTS 已记录）。
- **云同步卡片登录态即时刷新（旧 DEF-05）已修**：`SettingsPage.tsx:58` `accountRev` + `:60-63` effect 重新 `getHomeStats`/`getAccount`，`:307` 将 `onAccountChange` 传给 `CloudSyncCard`；注册/登录/换码后积分、解锁皮肤与 admin 入口无需切换页面即可刷新。
- **第二季欢迎弹窗新/老用户逻辑（旧 DEF-08）已修**：`App.tsx:70-80` 新用户（无 sessions/checkins）不弹窗，静默 `grantGiftItem('hat-santa')` 并写 `fzp.s2WelcomeSeen`；老用户弹一次；`onDone` 写 seen；点击“去伙伴小屋”先 `onDone()` 再切视图（`Season2WelcomeModal.tsx:100`），不会留遮挡。
- **首启引导/标定提示（旧 DEF-07）已修**：`HomePage.tsx:157` 仅在 `readPxPerMm()===null` 时显示 `home.calibHint`；设置页长驻标定入口/重新标定按钮可用（`SettingsPage.tsx:100-108`）；`Onboarding` 仅 `fzp.onboarded` 为空时显示，且可在设置重播引导（`App.tsx:87-89`、`:159`）。
- **勋章第一季已完成展示**：`BadgeWall.tsx:72-73` 当 S1 全解锁时自动切到 `season=2`；S2 勋章 i18n 键由 `BADGES_S2` 派生校验（`i18n.test.ts:318`）；勋章合并语义为“最早”（AGENTS 记录，本次仅核对注释/调用一致性，未发现漂移）。
- **同步合并/对账核心口径**：`sync-keys.ts` 确定性 uuid、13 类 `KINDS` 前后端 parity 有测试（`kinds-parity.test.ts`）；墓碑 `TOMBSTONE` 只在删记录时入 outbox；`boundUserId` 在 `clearAccount` 保留（`account.ts:64-75`），登录路径的换号确认由 `confirmMerge` 实现（`CloudSyncCard.tsx:90-93`）。
- **备份文件格式校验先于写操作**：`parseBackupFile` 解析失败/结构不对返回 null 不动现有数据（`backup-service.ts:47-54`、`backup.ts:43-57`、`BackupCard.tsx:22-24`）；恢复前有确认框。
- **清空训练数据双闸防误删**：`ResetCard.tsx:13-17` 输入确认词才启用按钮 + 二次 `window.confirm`；`settings` 中 `fzp.cssPxPerMm` 等不被清（设计上保留）。
- **SW 的 `/api` 放行与模型缓存**：`sw.ts:89` 用 `shouldBypass(url.pathname)` 前置放行（避免离线缓存把同步拉到过期响应）；模型/大文件走跨版本 `fq-runtime` cache-first，并刻意用 `cache.put` 后回读避免 `clone` 双份内存（`:109-137`）；对非缓存请求补 COOP/COEP/CORP（`:43-50`）；`public/_headers` 在 Cloudflare 侧另设三头。
- **SW 更新无无限刷新**：`main.tsx` 中 SW 接管后“未隔离则刷新一次”带 sessionStorage 防重入（与 AGENTS 记录一致，本次读到该守卫逻辑）；`skipWaiting`/`clients.claim` 只执行一次。
- **`useCountUp`（旧 DEF-12）已修**：尊重 `prefers-reduced-motion`；模块级 `lastShown` Map 缓存最终值，避免倒计时回跳；`reduced-motion` CSS 仍覆盖主要动画类（`index.css` 末尾块）。
- **布局/断点契约**：`layout-budget.ts` 单一数字源 + `css-contract.test.ts` 读 CSS 核对；手机 560 断点、方向盘 240/210、画布 420、矮屏 480/560 规则均在；1440 单列 460px 属视觉留白（见 W-E-16），无横向溢出类逻辑回归证据。
- **公开资源存在性**：`public/_headers`、`manifest` 引用的 `icon-192.png`/`icon-512.png`/`apple-touch-icon.png`、`hero.webp`、`badges/sheet1.webp`/`sheet2.webp`、`cards/**`、`skins/**`、`companion/**`、`models/*.part*`+`parts.json` 均在磁盘存在；manifest 中 `start_url: '.'`、`display: standalone`、`orientation: any` 与 AGENTS 记录一致。
- **CI 主链**：`deploy-cf.yml:34-43` 依次跑单测、前端 typecheck、functions typecheck；`deploy.yml` 仅 build 的问题见 W-E-17。
- **隐私页关键承诺与实际一致的部分**：密码不上传（仅本机 PBKDF2 `authKey`，`account.ts:189`），无第三方分析/广告 SDK，app 不采集摄像头/麦克风内容（语音离线），“不注册不影响功能”；隐私页明确无自助删号、需人工处理；删除测试仅本机数据（重登会被拉回的问题见 W-E-02）。
- **`readPxPerMm`/`sanitizeSizeMm` 收口**：标定页与设置/训练/挑战读取已走统一出口（`src/calibration/px-per-mm.ts` 等，AGENTS 记录的修复仍在）；`HomePage` 标定提示仅在 null 时出现。

## 需要主代理用实库/浏览器复验的怀疑点

1. **W-E-01 墓碑复活（需真实 D1 + 浏览器/IDB）**：登录 → 删除一条 exam 并阻断推送 → 退出登录 → 刷新让引擎启动（或触发 online）→ 重新登录 → 确认 `records`/本地该 exam 是否复活；同时确认 `outbox` 在退出后、启动同步前后的行变化（可在 IDB 中直接观察 `outbox`）。这是最高优先级的实库复验。
2. **W-E-02 清空后云端复活**：登录 → 有若干记录 → 清空训练数据 → 重新登录（或第二台设备登录）→ 确认旧记录/图鉴/勋章/积分是否全部拉回；另外重置前保留一条未推送的 outbox put，重置后重启，观察是否被推回云端。
3. **W-E-03 备份恢复与云端一致性**：登录 → 备份到 T1 → 删除/修改一条记录并推送成功（云端时间戳更新）→ 导入 T1 备份 → 观察本地该记录与云端（D1 的 `records`）是否分叉；再在一台新设备/重登后拉取，确认最终落点；同时观察 outbox 中恢复前的旧 put/delete 是否被推送。
4. **W-E-04 注册串账**：账号 A 在本机有训练/验光数据并已绑定；退出；注册新账号 B；用 D1 Console 查 B 的 `records` 是否出现 A 的数据（同时验证本机数据行数 `countLocalRows` 在仅剩 cards 等新表时的返回值）。
5. **W-E-05/W-E-06 离线 PWA**：用真实静态服务/Cloudflare Pages 安装 PWA → 联网只打开首页（不打开卡册）→ 断网 → 打开卡册/开卡包查看 `cards/**` 是否 503 回落；再做一次“模拟弱网更新”（拦截某个新 chunk 失败或 404）→ 观察 SW 是否仍 skipWaiting、旧缓存是否被删、离线能否打开。
6. **W-E-07 管理后台新 kind 显示**：用管理员账号打开管理后台，D1 中应有 card/boss/companion/quest/wish 记录（可用已有数据或插入测试记录），查看“记录量”卡片是否显示 `card · n` 等而非中英文标签。
7. **W-E-08 隐私页对照**：浏览器/隐私页全文与 D1 `records` 实际存在的 kind 对照；确认 `wish`/`quest`/`companion`/`boss`/`card` 已上云（可查 D1 `SELECT kind, COUNT(*) ...`），验证文案确实遗漏。
8. **W-E-10 脏 localStorage**：DevTools 将 `fzp.flipMs` 设为 `abc` 刷新 → 设置页是否显示 NaN；进入训练完成一题观察翻拍过渡是否瞬间跳过（并检查 `fzp.flipMs` 是否被写回 `NaN`）；另测 `fzp.flipperD=abc` 的设置页显示。
9. **W-E-11 恢复备份后的标定**：在设备 A（有标定+设置）导出备份 → 设备 B（未标定或不同标定）导入 → 查看 `fzp.cssPxPerMm` 是否被写入、首页是否显示“需要标定”还是直接按旧值渲染视标；确认视标物理尺寸偏差。
10. **W-E-12 提醒/考试**：在浏览器清空提醒时间输入再点“添加提醒”，用文本/日历 App 打开生成的 `.ics` 验证是否可导入/时间是否异常；ExamConfig 选未来日期/同一天重复添加两条验证是否被允许；用读屏/axe 检查输入框标签。
11. **W-E-14/W-E-16 弹窗与可访问性**：老用户触发第二季欢迎弹窗，确认未领取前无关闭途径；用读屏/无障碍检查器查看弹窗 role/焦点与整页 `lang`（切英文后）；在 375/390 宽度确认无横向滚动、弹窗内容是否被裁切。
12. **首页跨零点（W-E-20）**：把系统时间跨 0 点（或模拟 `Date`）后停留首页，确认“今日已打卡/门槛”是否滞后更新，判断是否值得修。
