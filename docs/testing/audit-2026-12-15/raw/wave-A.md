# Wave A 后端与同步走读

审计日期：2026-12-15｜分支：season2-christmas｜范围：functions/**、migrations/**、wrangler.toml、public/_headers、src/sync/**、src/data/**、src/backup/**、src/reset/**。只读走读，未改任何业务代码。

## 覆盖清单（读了哪些文件/测试）

- 后端：`functions/api/auth/{register,login}.ts`、`functions/api/sync/{push,pull}.ts`、`functions/api/account/invite.ts`、`functions/api/admin/stats.ts`；`functions/lib/{auth,crypto,db,http,invite,ratelimit,sync-validate,admin-stats}.ts` 及其单测（auth / invite / invite-quota / ratelimit / admin-stats 等）；`migrations/0001_init.sql`、`0002_invite_rotate.sql`。
- 同步层：`src/sync/{sync-keys,sync-policy,merge,reconcile,migrate-fields,engine,account,credentials,authkey,invite-api,kick}.ts`、`CloudSyncCard.tsx`；测试 `src/sync/*.test.ts`（含 engine/account/merge/sync-keys/sync-policy/kinds-parity/reconcile/migrate-fields/credentials/authkey）。
- 本地数据层：`src/data/{db,api,storage,date-utils,streak,points,checkin,pick-weighted}.ts`；测试 `db.test.ts`、`db-migrate.test.ts`、`api.test.ts`、`checkin.test.ts` 等。
- 备份 / 清空：`src/backup/{backup,backup-service,BackupCard.tsx}`、`src/reset/{reset,ResetCard.tsx}`；`src/backup/backup.test.ts`。
- 关联阅读（用于判断自然键/表键一致性）：`src/quests/quest-service.ts`、`src/companion/companion-service.ts`、`src/rewards/wish-service.ts`、`src/boss/boss-engine.ts`、`src/exams/exams-service.ts`、`src/i18n.tsx`（mergeConfirm 文案）。
- 实测基线：`npx vitest run src/sync src/data src/backup` → **19 文件 / 219 测试全绿**（2026-12-15）。
- 未运行任何 build/dev/db:* 命令，未触碰工作区其它文件。

## 发现（按严重度）

### W-A-01（High）退出登录保留的墓碑，会被下一次"未登录同步"整体清空
- 位置：`src/sync/engine.ts:302-308`；对照 `src/sync/account.ts:64-88`（第 70-74 行注释明说墓碑刻意保留）。
- 证据：
  - `account.ts:79-88` `clearAccount()` 只 `bulkDelete` `op === 'put'` 的 outbox 行，保留 `op: 'delete'` 墓碑；
  - `engine.ts:302-307`：
    ```ts
    const acc = await getAccount()
    if (!acc) {
      // 没登录：纯本地使用……
      await db.outbox.clear()
      return 'skipped'
    }
    ```
  - 未登录路径清的是**整张 outbox**，连墓碑一起清。
- 触发场景：A 账号登录状态下删除一条验光记录（`deleteExam` → `pushExamDeleted` 写入 `op:'delete'` 墓碑）→ 在墓碑还没推上云（离线/恰好没触发同步）时点退出登录 → `clearAccount()` 保留墓碑 → 之后任意一次 `kickSync`（启动、网络恢复、下一节训练完成入队）在未登录状态下跑 `syncNow` → 墓碑被 `outbox.clear()` 删除 → 重新登录 A（`setLastPulledSeq(0)` 从头拉）→ 云端仍是删除前的 exam payload → `mergeRecord(local=null)` 走 `put` 把记录复活。
- 影响：直接违背 AGENTS.md 明示的"退出登录保留 outbox 里的墓碑"安全闸门；删除意图永久丢失，被删记录跨设备复活。
- 建议：未登录分支只清 `op === 'put'` 的行（与 `clearAccount` 同一口径），或保留 delete 墓碑、仅清理 put 队列；同时把 `engine.test.ts:73-82` 的"顺手清掉 outbox"用例补上墓碑断言。
- 置信度：高。
- 已有测试锚定：**部分**——`src/sync/engine.test.ts:73-82` 只插了一条 `op:'put'` 并断言 outbox 归零；`src/sync/account.test.ts:49-60` 单独锚定 `clearAccount` 保留墓碑。两条测试各说各话，没有任何测试覆盖"退出登录后跑一次 syncNow 墓碑还在不在"，因此该缺陷全绿通过。

### W-A-02（High）「清空数据」只清本地，云端数据原样保留，重新登录后全部复活
- 位置：`src/reset/reset.ts:8-32`。
- 证据：
  ```ts
  /**
   * 清空全部训练/进度数据（7 张 Dexie 表）……
   * 后端 SQLite 是防丢副本、只增不删且 app 不从它读，故不同步删除……
   */
  export async function resetTrainingData(): Promise<void> {
    await db.transaction('rw', [ ...13 张表... ], async () => { ... clear() ... })
  }
  ```
  注释仍是 3b 之前的"本机 Node 后端"口径；函数不写任何墓碑、不清 outbox、不重置 `syncMeta` 游标、不通知云端。
- 触发场景：已登录账号在设置页「清空训练数据」→ 本地 13 张表清空，但云端 records 一条未删、outbox 里既有 `op:'put'`（以及旧墓碑）也未清、`lastPulledSeq` 未清 → 之后云端数据仍被其他设备看到；本机退出再登录（或换新设备登录、或 `lastPulledSeq` 被重置）时从 seq 0 拉全量，清掉的数据被完整写回本地；云端的旧待推 put 还会在下次同步继续上传。
- 影响：用户可见的破坏性操作承诺（还在双闸确认之后）在云同步开启时形同虚设；数据"删了又回来"，且另一台设备的数据与新设备不一致。
- 建议：明确产品语义——若"清空"应同步，需为清空前的 13 张表逐行生成 `op:'delete'` 墓碑入 outbox 并清掉未推的 put；若"清空仅本机"，至少在确认文案/说明里写明云端不受影响，并在清空时清 outbox/游标以避免旧写入回灌。当前两者都不是。
- 置信度：高。
- 已有测试锚定：无（`src/reset/` 无测试文件）。

### W-A-03（High）备份恢复与同步交互不一致：旧 outbox 未清、被覆盖掉的记录不产生墓碑、全量重推沿用旧时间戳
- 位置：`src/backup/backup-service.ts:57-96`、`src/data/api.ts:161-199`。
- 证据：
  - `restoreBackup` 只在 13 张业务表事务里 `clear()` + `bulkPut`，**不碰 outbox、syncMeta**（第 58-85 行）；
  - 恢复后直接 `await pushAll()`（第 96 行），`pushAll` 以 `keepUpdatedAt: true` 入队（`api.ts:181-194`），即 restored 行保留文件里的旧 `updatedAt`；
  - `pushAll` 只读现存行，无法为"本地原有、但备份里没有"的行生成墓碑；`CloudSyncCard`/`BackupCard` 恢复后 `window.location.reload()`。
  - 注释（第 92-95 行）说"全量重推一遍让云端与恢复后的本地一致"，但服务端是 `ON CONFLICT ... WHERE excluded.updated_at > records.updated_at`（`push.ts:57`），旧 `updatedAt` 根本盖不掉云端更新的行。
- 触发场景：
  1) 设备上 7 月做了训练，之后导出备份；8 月又训练并同步到云（云端行 `updated_at` 更新）；恢复 7 月备份 → 本地回到 7 月，`pushAll` 用 7 月（或迁移前）时间戳推送，云端 8 月行不被覆盖且原样保留；本设备 `lastPulledSeq` 未重置（不重拉），另一台设备/新设备仍能看到 8 月数据 → 两端分裂，恢复"回到备份时刻"不成立。
  2) 恢复备份前 outbox 里残留的 `op:'put'`（例如刚完成的一节训练、刚开的卡包）没有被清掉，恢复完成后它们会被继续推到云端，把备份里不存在的记录重新写进云端再被拉回本地。
  3) 本地原有而备份中没有的行（例如 8 月的 exams）没有生成墓碑，云端保留；换设备登录（seq 0）时复活。
- 影响：恢复语义（"覆盖恢复"）在开启云同步时不能兑现，产生云端脏数据与跨设备分叉；与 W-A-02 同源（破坏性本地操作未映射到同步墓碑）。
- 建议：恢复事务内同时清 outbox（或按语义保留 delete 墓碑），对本地原有且不在备份的行生成 delete 墓碑；恢复后重置 `lastPulledSeq` 并触发一次完整"先推后拉"同步（或明确恢复只影响本地并把云端保留语义写进提示）；`pushAll` 的 `keepUpdatedAt` 是否适合恢复场景需要单独评估（恢复旧备份通常应让恢复后的值胜出，或明确以云端为准）。
- 置信度：高。
- 已有测试锚定：`src/backup/backup.test.ts` 只测 `buildBackup/validateBackup` 纯函数，**没有任何 restore 与 outbox/云同步交互的测试**。

### W-A-04（High）换账号时选「取消（不并入）」，A 账号的记录仍会经 reconcile 写进 B 账号的云端
- 位置：`src/sync/account.ts:207-224`、`src/sync/CloudSyncCard.tsx:90-102`、`src/sync/engine.ts:267-280`。
- 证据：
  - 确认框文案（`src/i18n.tsx:617`）：「不确定就选『取消』——**本机数据不会有任何变化，只是不上传**」；
  - `auth()`：`decision === 'ask'` 且 `confirmMerge` 返回 false 时 `merge=false`，不调用 `pushAll()`；但紧接着 `saveAccount(account)`、`setLastPulledSeq(0)`（第 215-217 行）；
  - `CloudSyncCard.onSubmit` 在登录成功后**无条件** `await syncNow()`（第 101-102 行）；`syncNow` 拉取 B 的全部历史后调用 `reconcileAndWriteBack()`，`reconcileCheckins` 把 A 留在本地的 checkins 与 B 的 checkins 一起按日期重排 streak/totalPoints，任何变化都会 `enqueuePut('checkin', changed)` 并 `drainOutbox` 推给 B（`engine.ts:267-280, 326-334`）。同时 merge 的 LWW 对 A 本地较新的行（`session/checkin/wish/...`）是 `skip`，A 的行原封不动留在本地。
  - 另外 `countLocalRows()`（`account.ts:143-149`）只统计旧 7 张表，漏了 `cards` 与第二季 5 张新表（8 张表），当本机只有卡册/愿望/任务/伙伴数据时 `localRows===0`，`mergeDecision` 直接返回 `'push'` 跳过询问。
- 触发场景：设备上先登录 A 并训练过；退出登录（业务数据一条不动）；同一台设备登录 B；弹出确认框选「取消」；登录流程立即跑 `syncNow`：先拉下 B 的 checkins，再重算合并后的打卡链，只要链条有变化（几乎必有：A 的 checkin 日期与缺口都会改变 B 的 streak/totalPoints），A 的 checkin 就被写成新 `updatedAt` 推送到 B 的云端。即使链条恰好零变化，A 的本地行也留在库里，后续任何本地重算/改动都会继续流入 B。
- 影响：隐私/数据隔离承诺被打破——A 孩子的训练与积分进入 B 账号云端且不可撤回，与 `mergeDecision` 注释里的"防跨账号串账"目标相反。
- 建议：decline 时要么要求用户选择清空/备份本机数据后再登录，要么在 `auth()` 判定不并入后阻止本轮及后续 `syncNow` 的推路上行（只读模式/换库），不能只在登录时跳过 `pushAll`；`countLocalRows` 应包含全部 13 张表（至少去掉"只数 7 张"的硬编码）。
- 置信度：高（代码路径确定；"链条是否必有变化"取决于数据，但"不保证为零"即构成缺陷）。
- 已有测试锚定：`src/sync/account.test.ts:69-91` 只测 `mergeDecision` 纯函数返回 `'ask'`/`'skip'`，没有测试 `auth()` 在不并入后的行为；`CloudSyncCard` 无测试。

### W-A-05（Medium）push 的记录总量配额把"更新已有 uuid"也算新增，且 507 被客户端当暂时错误
- 位置：`functions/api/sync/push.ts:29-34`；`src/sync/sync-policy.ts:72-73`。
- 证据：
  ```ts
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM records WHERE user_id = ?`).bind(user.id).first<{ n: number }>()
  if ((total?.n ?? 0) + v.records.length > MAX_TOTAL_RECORDS) { ... return errorJson('storage_quota_exceeded', 507) }
  ```
  `v.records.length` 是本批**所有记录**数，不区分新 uuid 还是更新已有行；`MAX_TOTAL_RECORDS = 100_000`。客户端 `isPermanentStatus` 对 507（5xx）返回 false，按暂时错误保留 outbox 无限退避。
- 触发场景：某账号 records 接近 10 万（全量重推、多设备合并、备份恢复都会让计数增长）后，任何一次修改类推送（改名愿望、更新心愿、更新打卡链、LWW 覆盖）都会 507；由于 507 不算永久错误，outbox 永不排空，之后所有同步（包括新的训练数据）全部被堵在队首后面；云同步卡只显示"待上传 N 条"，无明确处理路径。
- 影响：用户同步永久卡死且无自愈；D1 免费 5GB 保护本身合理，但判据与失败分类把"更新"误伤成"新增"。
- 建议：配额只统计净新增 uuid（例如先 `SELECT uuid FROM records WHERE user_id=? AND uuid IN (...)` 计算实际新增数，或 `INSERT OR IGNORE` 后再判）；507 在客户端应有明确终态提示/隔离策略，而不是与断网同类无限重试。
- 置信度：高（配额语义），触发距离（10 万条）取决于产品生命周期，故定 Medium。
- 已有测试锚定：无（`functions/api/sync/push.ts` 无单测，集成断言 `test:api` 未覆盖配额分支；`sync-policy.test.ts` 有"5xx 不算永久"断言，反而把 507 暂时化锚定为预期）。

### W-A-06（Medium）验光删除的墓碑绕过时钟钳制，且不入事务
- 位置：`src/data/api.ts:143-153`。
- 证据：
  ```ts
  export function pushExamDeleted(uuid: string): void {
    if (!uuid || !SYNC_ENABLED) return
    void db.outbox
      .add({ uuid, kind: 'exam', payload: TOMBSTONE, updatedAt: Date.now(), op: 'delete' })
  ```
  对比 `enqueuePut`（`api.ts:69-83`）用 `clampUpdatedAt(fields.updatedAt, now)` 并把本地行写入与 outbox 放在同一事务；墓碑这里直接 `Date.now()`、不钳制、不入事务。
- 触发场景：iPad 系统时间被调快超过 24 小时（`clampUpdatedAt` 注释里明说这是现实场景）→ 删 exam 时 `updatedAt` 是未来时间 → 服务端 `validatePushRecords` 整批 400（`bad_updated_at`）→ 客户端二分后把这条墓碑当永久错误**隔离丢弃**（`engine.ts:181-184`）→ 删除意图永久丢失，其他设备上该验光记录永不被删。另外 `deleteExam` 只在 `row?.uuid` 存在时才推墓碑，若该行是因 v6 迁移单行失败而没 uuid 的存量行（`db.ts:250-260`），删除也不会传播。
- 影响：删除传播失败且静默（仅云同步卡提示 rejected），与 `clampUpdatedAt` 专门为"毒药记录堵死同步"设防的初衷相悖。
- 建议：`pushExamDeleted` 复用 `clampUpdatedAt` 与事务写法（本地删除+入队同事务）；对无 uuid 的行在删除时至少记录/可推导墓碑。
- 置信度：中（对时钟超前路径与迁移漏行的可达性有明确依据，但需实际触发条件）。
- 已有测试锚定：`src/data/api.test.ts:101-116` 只断言写出 `op:'delete'` 与本地行删除，不涉及时间钳制/时钟未来值。

### W-A-07（Low）多处"字节上限"实际按字符数（UTF-16 length）度量
- 位置：`functions/lib/http.ts:19-23`、`functions/lib/sync-validate.ts:65`、`src/sync/sync-policy.ts:49`。
- 证据：`http.ts` `if (text.length > maxBytes) return null`；`sync-validate.ts` `JSON.stringify(r.payload).length > lim.maxPayloadBytes`；`sync-policy.ts` `JSON.stringify(r.payload ?? null).length + r.uuid.length + 64`。中文/emoji 的 UTF-8 字节是字符数的 3–4 倍，变量名/注释/错误码都叫 bytes。
- 影响：实际允许的 payload/请求体可比注释承诺大 3–4 倍；服务端读体限制与客户端切批上限都被放宽，但两端口径一致所以今天不会因此 400/截断（Cloudflare 请求体上限远高于 1MB，D1 行上限 2MB），属契约与注释失真及配额估算偏差。
- 建议：改用 `TextEncoder` 计算 `byteLength` 或把命名/注释改为字符数并据此重定上限，两端保持一致。
- 置信度：高（事实层面），影响低。
- 已有测试锚定：`sync-policy.test.ts:51-64` 用 ASCII payload 断言"按字节切"，未覆盖多字节字符。

### W-A-08（Low）邀请码生成器使用 `Math.random`
- 位置：`functions/lib/invite.ts:8`。
- 证据：`export function genInviteCode(rand: () => number = Math.random): string`，取 `Math.floor(rand() * ALPHABET.length)`。
- 影响：邀请码是唯一的注册准入凭证（每码 5 个名额），非密码学随机；在 Workers 里 `Math.random` 已被 Cloudflare 做了一些隔离但仍是可预测 PRNG 语义。目前注册限速（每 IP 失败 10/小时）与 8 位 33 字符（≈33^8）空间把暴力猜测风险压得很低，故仅 Low。
- 建议：用 `crypto.getRandomValues` 生成（保留可注入 `rand` 便于测试）。
- 置信度：高（代码事实），风险低。
- 已有测试锚定：`functions/lib/invite.test.ts:4-23` 只测形状/确定性，不测随机源。

### W-A-09（Low）pull 的 `JSON.parse` 未做保护，一条坏 payload 会卡死该用户全部拉取
- 位置：`functions/api/sync/pull.ts:30-37`（第 34 行 `payload: JSON.parse(r.payload)`）。
- 证据：map 中直接 `JSON.parse`，无 try/catch；一旦 D1 中出现非 JSON 字符串（人工改库、写入被截断等），`onRequestGet` 抛 500。
- 影响：该用户所有设备每次 pull 都 500，`syncNow` 记 network 失败并无限退避；push 仍成功（推上去的行永远拉不下来），问题静默且不可恢复，直到有人改库。
- 建议：解析失败按损坏记录跳过并记录指标/返回可诊断错误，或把该条置墓碑，而不是整页 500。
- 置信度：中（代码确定，触发需 D1 损坏行）。
- 已有测试锚定：无。

### W-A-10（Low）`wish` 等自增表用毫秒 `createdAt` 作自然键，同一毫秒可撞 uuid
- 位置：`src/sync/sync-keys.ts:65-68`（reward/redemption/wish 取 `createdAt`）、`src/rewards/wish-service.ts:13-18`（`addWish` 直接用传入的 `now=Date.now()`，没有像 `seedDefaultWishes:38-43` 那样错开 1ms）。
- 触发场景：同一毫秒内创建两条 wish（快速两次添加、或另一设备恰好同毫秒创建）→ 两行派生同一 `wish:default:<createdAt>` → 云端/本地后写覆盖先写，丢一条；`reward`/`redemption` 同理（`openPack`、`spinWishGacha` 等都用 `now`）。`seedDefaultWishes` 里的注释已意识到"错开 1ms 保证每条自增记录的 createdAt 自然键唯一"，但 `addWish` 没做同样的保护。
- 影响：极端罕见的数据覆盖；但这是同步身份核心前提（自然键唯一），属真实设计缺口。
- 建议：`addWish` 等入口生成唯一键（例如库内已有同 `createdAt` 时递增 1ms），或改自然键为包含稳定随机/本地 id 派生。
- 置信度：中（机制确定），触发概率低。
- 已有测试锚定：`sync-keys.test.ts:48-57` 断言 wish 用 createdAt，未覆盖同毫秒冲突。

### W-A-11（Low）推送 DTO 的 profileId 被硬编码为 `'default'`
- 位置：`src/sync/engine.ts:145-153`（`profileId: 'default'`）。
- 说明：outbox 行没有保存 profileId，`toDto` 恒发 `'default'`；当前 3c 多档案"已决定不实施"，`profileId` 恒为 `'default'`，因此**今天无实际后果**。但 `enqueuePut` 会把行的真实 `profileId` 编进 uuid（`sync-keys.ts:78-80`），服务端 `profile_id` 列与 uuid 内 profile 可能不一致，未来一旦启用多档案会错位。
- 建议：outbox 增加 profileId 字段或从 uuid 解析，保持两端一致；或在 `enqueuePut` 明确固定 `'default'`。
- 置信度：高（代码事实），影响低。
- 已有测试锚定：无（kinds-parity 只校验 KINDS 列表）。

## 测试与契约缺口

1. **墓碑 × 未登录同步**：`engine.test.ts:73-82` 与 `account.test.ts:49-60` 各自锚定，但缺"退出登录→再跑 syncNow→墓碑仍在"的联动用例（W-A-01 因此全绿）。
2. **清空数据 / 备份恢复对同步的影响**：`src/reset/` 无任何测试；`backup.test.ts` 只覆盖纯函数 `buildBackup/validateBackup`，`restoreBackup` 的 outbox/墓碑/游标/pushAll 语义无测试（W-A-02/03）。
3. **换账号"不并入"路径**：`account.test.ts` 只测 `mergeDecision` 的纯函数返回值，不覆盖 `auth()` 保存账号 + 重置游标 + `syncNow` 的组合后果，也没有覆盖 `countLocalRows()` 是否包含 13 张表（W-A-04）。
4. **push 配额**：无单测/集成断言覆盖"更新已有 uuid 也计入 `v.records.length`"以及 507 的客户端分类；`functions/lib/sync-policy.test.ts` 反而把 5xx 暂时化写进了断言（W-A-05）。
5. **`pushExamDeleted`**：`api.test.ts:101-116` 只断言写墓碑，不覆盖时钟钳制、无 uuid 行、与本地删除的事务一致性（W-A-06）。
6. **服务端 `/api/admin/stats`**：`functions/lib/admin-stats.test.ts` 覆盖整形与 `adminGate`，但 8 条 SQL（尤其 `invite_reset_at` 世代口径、`SUM(CASE ...)` 对 NULL 的处理、`LIMIT 20` 注入面）只在 `scripts/test-api.mjs` 的集成断言里，CI 不跑；本次只读走读确认 SQL 参数均 bind、无拼接注入。
7. **多字节长度**：`sync-policy.test.ts`/`sync-validate.test.ts` 全用 ASCII fixture，字符 vs 字节口径无用例（W-A-07）。
8. **D1 方言**：本次逐条核对 `ON CONFLICT(user_id, uuid) DO UPDATE ... WHERE excluded.updated_at > records.updated_at`、`RETURNING sync_seq`、`strftime('%Y-%m-%d', updated_at/1000, 'unixepoch', ?2)`、`GROUP BY` 里带的 `u.created_at` 裸列等，均符合 SQLite/D1 语法（`RETURNING` 需 D1 支持，现有集成测试已跑通）；`records` 主键覆盖 `ON CONFLICT` 目标，无问题。
9. **`kinds-parity.test.ts`**：断言前后端 KINDS 逐字相等（13 类），本次确认通过；但未校验 `KEYED_KINDS` 的自然键不含冒号这一前提（`naturalKeyFromUuid` 取最后一段，`sync-keys.ts:87-89`），目前各 KEYED 自然键（date / badge id / monster id / card id / weekKey / monsterId / companion_item id / quest id）均不含冒号，属"进攻性测试"建议。

## 已确认无问题的关键点（简短）

- **鉴权/隔离**：`requireUser` 校验 token 长度、哈希查表、常数时间比较、365 天 TTL；`adminGate` 401/403 分离；`/api/admin/stats` 与 `/api/account/invite` POST 都先过 `adminGate`；pull/push/account 路由均以 token 解析出的 `user.id` 过滤，无横向越权；`clientIp` 取 CF 头。
- **邀请码配额**：`register.ts:67-72` 与 `account/invite.ts:36` 的 `used` 口径一致（`c.created_at >= u.invite_reset_at`），换码同时更新 `invite_code` 与 `invite_reset_at`；`invite-quota.test.ts` 源文本契约在位；`BOOTSTRAP_INVITE_CODE` 分支在代码中但线上 secret 已按 AGENTS 删除。
- **限速**：注册成功日 20 / 失败小时 10 两道独立窗口，先读后判且成功才记账；登录按 `email+ip` 每小时 10 次失败；换码 5 次/日/用户，且成功后才 `hitRateLimit`。
- **同步身份与 LWW**：13 类 kind 的 `naturalKeyOf`、确定性 uuid、`KEYED_KINDS` 与 Dexie v8 表主键逐一对应（bossWeeks→weekKey、companions→monsterId、companionItems→id、questClaims→id、wishes→++id）；`merge` 对 badge/monster/card/companion_item/quest 取最早、boss 已击败>未击败且最早 defeatedAt、companion 取较大 xp/crownedAt 最早、其余 LWW，均有单测；墓碑按 `naturalKeyFromUuid`/uuid 索引查找，KEYED 自然键均无冒号。
- **游标与分页**：`pull` 多取一条判 `hasMore`，`nextSince` 为页尾 seq，客户端逐页推进 `since` 并持久化；`MAX_PAGES=200` 与上限匹配；`tmp` 游标与 `clearAccount` 清游标有测试。
- **失败分类**：4xx（除 401/429）判永久、二分隔离坏记录且只清快照内 id（不误删同步期间新入队行）；5xx/401/429 保留 outbox；重算写回在本轮内二次排空。`drainOutbox` 去重取最大 `updatedAt`、同时清掉被去重中间态。
- **时钟钳制**：`enqueuePut` 与 v6 迁移均经 `clampUpdatedAt`/`syncFieldsFor`，未来 12h 上限与服务端 24h 校验留有余量；`syncFieldsFor` 存量 updatedAt 取行内业务时间戳、已有 uuid 不重算。
- **Dexie v8**：v1–v8 升级路径完整，v6 upgrade 对 7 表逐行补 uuid/updatedAt 并逐行 try/catch 防回滚白屏；v7/v8 新表无存量无需 upgrade；主键与索引（`id, uuid` / `weekKey, uuid` / `monsterId, uuid` / `++id, uuid`）与同步策略一致；`db-migrate.test.ts` 10 条覆盖升级幂等。
- **管理后台口径**：日界用东八区（`+8 hours` / `ADMIN_TZ_OFFSET_MS` 常量)，分日与活跃用 `records.updated_at` 而非 `received_at`；滥用计数 SQL 排 `rl.%` 且 `isAbuseMetric` 白名单二次过滤；8 条查询一次 `env.DB.batch()`；`LIMIT ?` 绑定常量 20，无字符串拼接注入；`totals.records` 由 kind 分组求和。
- **原子性（抽查范围外但仍相关）**：`quest-service` 每日/每周宝箱、`companion-service.buyCompanionItem`、`wish-service.spinWishGacha` 均在 Dexie 事务里同时写多表；`enqueuePut` 每行事务包住业务表写入与 outbox 入队（但 `pushExamDeleted` 例外，见 W-A-06）。
- **纯函数层**：`date-utils`、`streak`、`points`、`pick-weighted` 与单测一致；`storage` try/catch 降级合理。

## 需要主代理用实库/浏览器复验的怀疑点

1. **W-A-01 墓碑被清**：在本地整栈（`npm run build` + `wrangler pages dev` + 浏览器）登录账号 → 新增一条验光记录并同步 → 断网/离线 → 删除该验光记录（outbox 出现 `op:'delete'`）→ 退出登录（outbox 保留墓碑）→ 触发一次未登录的 `syncNow`（刷新页面/点一次训练完成/恢复网络）→ 在 DevTools IndexedDB 的 `outbox` 表确认墓碑是否消失 → 重新登录并等同步完成，看 exam 是否复活。（可直接用 `src/sync/engine.test.ts` 的 fake transport 在测试里复现，无需网络。）
2. **W-A-02 清空数据复活**：登录账号并同步 → 设置页清空数据 → 退出再登录（或换设备登录）→ 观察训练/验光数据是否全部拉回；同时检查清空后本地 outbox 是否还有残留 put。
3. **W-A-03 备份恢复**：登录并同步 → 导出备份 → 再做一次训练并同步 → 导入旧备份并确认 → 刷新后观察云端/另一设备是否保留"恢复之后应消失"的训练与 8 月数据，以及 `lastPulledSeq` 是否仍指向旧游标。
4. **W-A-04 换账号选取消**：设备上登录 A 并训练数天、同步；退出；登录 B，在确认框点「取消」；随后查看 B 云端 records（或用 `pull` 接口）是否出现 A 的 checkin / 打卡链被重算后的行；同时验证只有新表数据（如只在 B 设备建一条 wish）时是否干脆不弹确认框。
5. **W-A-05 配额**：如需验证，可在本地 D1 直接向某用户插入接近 10 万条 records，再推一条已存在 uuid 的修改，观察是否返回 507 且客户端 outbox 不排空。
6. **W-A-06 未来时钟**：把浏览器/系统时间调快 25 小时以上，删除一条验光记录，看 push 是否 400 并把墓碑隔离（outbox 清空、lastError=rejected），以及恢复时间后另一设备该记录是否仍在。
