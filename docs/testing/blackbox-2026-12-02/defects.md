# 黑盒验收缺陷卡清单（2026-12-02）

- **约束声明**：按黑盒测试规范，本轮验收**只定位与记录，不修改任何 `src/` / `functions/` 业务代码**，全部代码行号与分支行为均已完成 `[实证]` 复核与同类反扫（defect-shape sweep）。
- **数量总览**：共 **14 张缺陷卡**（`P0`: **0** · `P1`: **5** · `P2`: **9**）。

---

## P1 严重功能与状态失真（5 张）

### `DEF-01` [P1] 图鉴/卡册/扭蛋弹窗的 `position: fixed; inset: 0` 被祖先 `.fq-rise` 动画包含块截获，弹窗掉到长页面底部视口外
- **发现来源**：C2-F1（[step_26_media_0.png](file:///C:/Users/myace/.gemini/antigravity/brain/00eae910-daf6-4cd1-b1fc-abb0a36b9ab9/.system_generated/logs/media/step_26_media_0.png)）
- **复现路径**：进入「🏅 勋章 → 📖 图鉴」（含 82 张卡片的长页）→ 滚动到中段点已获得的「幽灵飞碟」→ 查看视口。
- **现象**：遮罩宽度被约束在 460px `.fq-page` 主栏内（两侧留白未被遮罩覆盖），且弹窗居中在整份超长 `.fq-page` 底部视口之外，必须手动滑到页面最下方才看得到 `看闪光版 ✨` 和关闭按钮 `✓`。
- **源码根因 `[实证]`**：
  - [BadgeWall.tsx](file:///e:/developer/fzp/src/badges/BadgeWall.tsx#L26)（`<div className="fq-page fq-rise">`）及 [DexWall.tsx](file:///e:/developer/fzp/src/dex/DexWall.tsx#L68)（`<div className="fq-rise">`）包裹了 [DexWall.tsx](file:///e:/developer/fzp/src/dex/DexWall.tsx#L130) 的 `{zoom && <div style={{ position: 'fixed', inset: 0 }}>}`；
  - `.fq-rise` 应用了 `@keyframes fqRise`（`transform: translateY(12px) -> none` + `animation-fill-mode: both`）及层叠上下文，在 Chromium/WebView 下使 `position: fixed` 子孙退化为相对于 `.fq-page` 长容器定位。
- **同类缺陷反扫 `[实证]`**：
  - [CardAlbum.tsx](file:///e:/developer/fzp/src/cards/CardAlbum.tsx#L85,L205)：开包/放大弹窗 `CardModal` 同样嵌套在 `<div className="fq-page fq-rise">` 内（64 张卡片同为长页面）。
  - [RewardsPage.tsx](file:///e:/developer/fzp/src/rewards/RewardsPage.tsx#L56,L182)：愿望扭蛋揭晓弹窗同样嵌套在 `<div className="fq-page fq-rise">` 内。
  - （对照正常样本：[Onboarding.tsx](file:///e:/developer/fzp/src/Onboarding.tsx#L19) 与 [Season2WelcomeModal.tsx](file:///e:/developer/fzp/src/Season2WelcomeModal.tsx#L25) 挂载在 `.fq-rise` 之外的 `.fq-app` 顶层，未受影响。）
- **修复建议**：将上述 3 个弹窗用 `createPortal(..., document.body)` 挂载，或移出带 `.fq-rise` 的容器外层渲染。

---

### `DEF-02` [P1] 训练页异步开启 Vosk 麦克风后无关闭/禁麦开关，环境噪声误触发答题导致题数失真
- **发现来源**：C4-Q1、C4-F2
- **复现路径**：进入训练（默认点击十字方向盘答题）→ 等待几秒待底部提示变为「🎧 在听…说出方向」→ 停手静置等待倒计时走完或只按方向键作答 10~15 次。
- **现象**：左眼只人工点击 15 次却记录「`18/21`（`86%`）」；右眼只点击 10 次后静置 20 秒未操作却变成「`10/12`（`83%`）」，直接污染当节准确率、总答对数（Boss 伤害）及当日结算积分。
- **源码根因 `[实证]`**：
  - [session.ts](file:///e:/developer/fzp/src/training/session.ts) 全文没有任何单题超时自动交卷/判错逻辑。
  - [TrainingPage.tsx](file:///e:/developer/fzp/src/training/TrainingPage.tsx#L279-L286) 在 `beginSession` 无条件自动调用 `startVosk`，而 [vosk.ts](file:///e:/developer/fzp/src/speech/vosk.ts#L83-L94) 将受限词表 `["上","下","左","右","[unk]"]` 的 `partialresult` 与 `result` 直接送入 `handleAnswer`。右上角只有音效静音按钮 `🔊`，没有任何「🔇 关闭语音识别 / 仅触控作答」开关。
- **修复建议**：在训练顶栏增加语音麦克风开关（或设置页增加「仅触控/键盘模式」选项），关闭时 `voskRef.current?.stop()` 释放麦克风，避免环境嘈杂或家长旁白被识别为作答。

---

### `DEF-03` [P1] 首次先访问首页再登录云同步/恢复，本周 Boss 缓存了空库默认 `hpTarget=250` 且永不重算
- **发现来源**：C2 对账 R-07
- **复现路径**：新设备打开应用先停留在「首页」（此时 `sessions` 为空）→ 去「⚙️ 设置 → ☁️ 云同步」登录老账号拉取百日历史 → 返回首页看本周 Boss。
- **现象**：按近 14 天每日 50 题真值计算，本周 Boss `2026-W49` 应为 `hpTarget = 230`（剩余 `130/230`, `43%`）；但界面永久停在 `150/250`（`40%`），C4 训练后变 `122/250`（`51%`）。
- **源码根因 `[实证]`**：
  - 新设备首次挂载 `HomePage` 时，`BossCard` 调用 [boss-service.ts](file:///e:/developer/fzp/src/boss/boss-service.ts) `ensureCurrentBoss`，见 `db.bossWeeks.get(weekKey)` 为空且 `sessions` 为空，遂按 `HP_DEFAULT = 250` 写入 `bossWeeks`；
  - 随后云同步拉取 200 节历史 `sessions` 入库，但 `ensureCurrentBoss` 见到本地已有 `2026-W49` 行（`updatedAt` 更新）后直接沿用缓存 `250`，不再基于同步后的前 14 天中位数重算 `hpTarget`（且本地初始化的空行也会参与推云/LWW 竞争）。
- **同类缺陷反扫 `[实证]`**：跨设备首次登录云同步场景下，所有「首次空库读取即落库默认配置」的初始化都需注意（`checkins` 已靠 `reconcile.ts` 整体重算修复，但 `bossWeeks` 在 `ensureCurrentBoss` 未纳入云同步拉取后的重校正）。
- **修复建议**：要么在收到 `sessions`（且当前 `bossWeeks[weekKey]` 尚无伤害或来自空库初始化）时重算当周 `hpTarget`；要么在 `sessions.length === 0` 且尚无历史时不急于写死 `bossWeeks` 默认行（或用特定初始时间戳避免 LWW 压过老设备真实 `bossWeeks`）。

---

### `DEF-04` [P1] 顶部导航「⚙️ 设置」待确认红点仅在切换主视图时刷新，同页兑换/核销均滞后
- **发现来源**：C3-Q1、C3-Q2
- **复现路径**：① 在「🎁 奖励兑换」抽中愿望盲盒或兑换奖励（新增 `pending` 记录），观察顶部「⚙️ 设置」图标；② 进入「⚙️ 设置 → 🎁 奖励设置」点击 `✅ 已兑现` 处理全部待确认记录，观察顶部「⚙️ 设置」红点。
- **现象**：① 兑换后红点**不亮**，家长切回首页或看设置才知道；② 家长全核销完后红点**不灭**，仍误报有未处理事项，必须切离设置页才消失。
- **源码根因 `[实证]`**：[App.tsx](file:///e:/developer/fzp/src/App.tsx) 中查询 `pendingCount` 的 `useEffect` 仅把 `[view]` 列为依赖，当用户停留在 `rewards` 或 `settings` 页内修改 `db.redemptions` 时不会触发重查。
- **修复建议**：引入轻量的 `rewards-service` / `App` 订阅事件或变更计数器（在 `requestRedemption`、`spinWishGacha`、`fulfillRedemption`、`cancelRedemption` 后广播刷新），实时更新 `pendingCount`。

---

### `DEF-05` [P1] 「⚙️ 设置」页内登录「☁️ 云同步」后，同页「🎨 皮肤」累计积分与解锁按钮状态不刷新
- **发现来源**：C2-Q1、C2-Q2
- **复现路径**：打开「⚙️ 设置」→ 展开「☁️ 云同步」登录老账号 `veteran@example.com` → 查看当前页上方的「🎨 皮肤」区块。
- **现象**：皮肤区块仍停留在「`⭐ 累计 0 分 · 再练 1000 分解锁新皮肤`」和 🔒 禁用按钮；云同步卡自身也不展示本次拉取/上传了多少条记录的完成反馈，必须先切换去首页再回来才更新为 `25000 分 · 已全部解锁`。
- **源码根因 `[实证]`**：[SettingsPage.tsx](file:///e:/developer/fzp/src/SettingsPage.tsx#L55-L58) 中 `useEffect` 更新了 `isAdmin`（依赖 `[accountRev]`），却把 `getHomeStats(...) -> setTotalPoints` 遗漏在空依赖 `[]` 中；且 [CloudSyncCard.tsx](file:///e:/developer/fzp/src/sync/CloudSyncCard.tsx#L98-L103) 登录自动 `syncNow()` 完成后只设 `status = 'idle'`，未在界面上明确反馈同步成功与变更条数（也不触发 `onAccountChange` 重读积分）。
- **同类缺陷反扫 `[实证]`**：[RewardConfig.tsx](file:///e:/developer/fzp/src/rewards/RewardConfig.tsx#L28) 与 `ExamConfig.tsx` 同样仅在首次展开挂载时拉库（登录前展开后再登录云同步同样不会自动刷新）。
- **修复建议**：登录同步完成回调 `syncNow()` 后触发统一刷新（通知 `SettingsPage` 重查 `totalPoints` 等首页统计，并在 `CloudSyncCard` 显示「同步完成，已拉取/上传 N 条」提示）。

---

## P2 体验缺陷、状态残留与文案歧义（9 张）

### `DEF-06` [P2] 训练换眼（左眼 → 右眼）未清理 `comboFx` 残留，右眼首题未答先飘左眼 `🔥 连击 ×7`
- **发现来源**：C4-F2（`Step 14`）
- **源码根因 `[实证]`**：[TrainingPage.tsx](file:///e:/developer/fzp/src/training/TrainingPage.tsx#L68,L215,L402,L652) 仅在 `restartRound()` 调用 `setComboFx(null)`；左眼 `done` 切右眼时仅重置 `session`，`comboFx` 状态保留，导致右眼阶段舞台立即残留左眼最高连击浮层。
- **修复建议**：切换左右眼（`nextEye`）及 `beginSession` 时调用 `setComboFx(null)`。

---

### `DEF-07` [P2] 首页屏幕校准提示 `home.calibHint` 无条件常驻，已标定且百日老用户仍一直可见
- **发现来源**：C2-Q3、C1-Q10、[final_step_39.png](file:///C:/Users/myace/.gemini/antigravity/brain/d4c9c5de-4be9-4ae9-87b5-0c27c169f02b/browser_evidence/8de73a81-8bcd-4229-90e0-1733c4b6eb14/final_step_39.png)
- **源码根因 `[实证]`**：[HomePage.tsx](file:///e:/developer/fzp/src/HomePage.tsx#L140) 直接渲染 `<p>{t('home.calibHint')}</p>`，未检测 `readPxPerMm() !== null`；而未标定时主 CTA「▶ 开始今日训练」依然高亮可点、进训练页才拦，导致新人无感误点。
- **修复建议**：已标定时隐藏该提示；未标定时将主 CTA 文案或跳转收口为直达「📐 去完成屏幕标定」。

---

### `DEF-08` [P2] `Season2WelcomeModal` 仅按引导标记触发，对 0 训练新用户弹出「第一季马上就要圆满通关啦」
- **发现来源**：C1-Q1
- **源码根因 `[实证]`**：[App.tsx](file:///e:/developer/fzp/src/App.tsx#L72) 条件为 `!showOnboard && showS2Welcome`，零记录新人看完 5 步新手引导即刻弹出针对百日老用户的圣诞升级贺卡（文案称「第一季马上就要圆满通关啦」），且点击领取后没有「已放入伙伴小屋 → 去看看」的落点指引。
- **修复建议**：零训练新用户直接静默发放圣诞帽或用新人友好的节日欢迎卡，避免出现与事实相悖的「第一季快通关」措辞；领取按钮后给出明确落地去向反馈。

---

### `DEF-09` [P2] 伙伴小屋切换搭档时不清除上一只怪兽的喂食反馈 `msg`，且未写明全小屋每日限喂 1 次
- **发现来源**：C2-Q7
- **源码根因 `[实证]`**：[CompanionRoomPage.tsx](file:///e:/developer/fzp/src/companion/CompanionRoomPage.tsx) 在切换 `activeId` 选新搭档时未执行 `setMsg(null)`；且每日零食频控是全小屋共用 1 次，切到 `Lv.1 · 0/40` 新怪兽时同时看到「✓ 今日已喂饱，明天再来吧」和刚喂给上一只的「吃饱啦！亲密度 +20 💖」。
- **修复建议**：切换搭档时重置 `msg`；按钮或副文案写明「每天全小屋可喂 1 次（今日已喂给 XXX）」。

---

### `DEF-10` [P2] 全站 5 处同类文案与符号歧义 / 反向表述（含 Boss 百分比、轻任务领星、屋饰「戴上」、双爪印、待兑现用词）
- **发现来源**：C1-F1、C2-Q6、C3-Q3、C4-Q2、C4-Q3
- **实证清单**：
  1. **Boss 百分比反向**：[BossCard.tsx](file:///e:/developer/fzp/src/boss/BossCard.tsx#L17,L69-L71) & [BossHallPage.tsx](file:///e:/developer/fzp/src/boss/BossHallPage.tsx#L27,L74) 展示「剩余血量 `122/250`」紧邻「`51%`」（实际按已打伤害 `128/250` 计算），应改为「已讨伐 51%（剩余 122/250）」或统一成剩余比例 `49%`。
  2. **轻任务领星误导**：[i18n.tsx](file:///e:/developer/fzp/src/i18n.tsx#L775) `quest.claimStar: '领 ⭐+10'` 让孩子误以为领 10 颗周宝箱星星（实为 `+1⭐ · 亲密度 +10`），建议改为「领 ⭐+1 · 💖+10」。
  3. **小屋主题按钮用错动词**：[CompanionRoomPage.tsx](file:///e:/developer/fzp/src/companion/CompanionRoomPage.tsx#L259) 对 `slot === 'room'` 在未启用态也复用了 `t('comp.equip')`（「戴上」/ `Wear`）[i18n.tsx](file:///e:/developer/fzp/src/i18n.tsx#L752)，建议按槽位区分「使用」与「戴上」。
  4. **首页入口双爪印**：[HomePage.tsx](file:///e:/developer/fzp/src/HomePage.tsx#L282-L283) 单独画 `🐾`，叠加 [i18n.tsx](file:///e:/developer/fzp/src/i18n.tsx#L730) `comp.homeCard: '🐾 伙伴小屋'`，出现 `🐾 🐾 伙伴小屋`。
  5. **兑换状态称谓三处不统一**：愿望弹窗说「待兑现」（`L704`）、孩子记录说「待确认」（`L356`）、设置后台说「待确认兑换」（[RewardConfig.tsx](file:///e:/developer/fzp/src/rewards/RewardConfig.tsx#L77-L78)）。

---

### `DEF-11` [P2] 子页面缺少「← 返回」与一级导航高亮丢失
- **发现来源**：C1-F3、C2-F2
- **源码根因 `[实证]`**：[App.tsx](file:///e:/developer/fzp/src/App.tsx#L108-L120) 中仅 `PrivacyPage`、`ChallengePage`、`BossHallPage`、`CompanionRoomPage` 传入并渲染 `onBack`；而 [RewardsPage.tsx](file:///e:/developer/fzp/src/rewards/RewardsPage.tsx)、[CardAlbum.tsx](file:///e:/developer/fzp/src/cards/CardAlbum.tsx)、[CalibrationPage.tsx](file:///e:/developer/fzp/src/calibration/CalibrationPage.tsx)、[SpeechTestPage.tsx](file:///e:/developer/fzp/src/speech/SpeechTestPage.tsx) 均未提供返回按钮，且 `rewards` / `cards` 停在无高亮状态。
- **修复建议**：为上述 4 个非一级导航子页面补齐 `onBack`（「← 返回」回首页或设置页）。

---

### `DEF-12` [P2] 首页 `useCountUp` 每次回首页从 0 重播计数，造成三卡数字不同步与读数错觉
- **发现来源**：C2-F3、C3-Q4、C4-F1、[final_step_39.png](file:///C:/Users/myace/.gemini/antigravity/brain/d4c9c5de-4be9-4ae9-87b5-0c27c169f02b/browser_evidence/8de73a81-8bcd-4229-90e0-1733c4b6eb14/final_step_39.png)
- **源码根因 `[实证]`**：[useCountUp.ts](file:///e:/developer/fzp/src/useCountUp.ts#L4-L28) 每次 `HomePage` 挂载（切页返回）都将 `streak`、`totalPoints` 从 `0` 缓动滚 750ms（截图中可见 `100 / 24973`、`57 / 14225`、`96 / 23882`），而旁边的「可用积分」立刻显示终值（如 `16840`）。
- **修复建议**：仅在当前会话首次挂载或数值增长时做 delta 滚动（或直接瞬时显示准确数字），避免每次返页闪烁半截数字。

---

### `DEF-13` [P2] 达标训练结算页（「🎉 打卡成功！」）底部无收口「← 返回首页」按钮
- **发现来源**：C4-Q4、C4-F3
- **源码根因 `[实证]`**：[App.tsx](file:///e:/developer/fzp/src/App.tsx#L106) 注释显式说明 `onHome` 仅用于不达标结算页，达标结算页在看完 4 张收获卡片并滚到底后无任何操作按钮，只能回顶部点导航 `首页`。
- **修复建议**：在达标结算页底部也提供「← 回到首页 / 再看收获」收口主/次按钮。

---

### `DEF-14` [P2] 新人引导与信息清晰度缺口集合（空态无跳转、`CPM`/抽卡规则不明、设置占位符截断及调试入口暴露、首获闪光不入本体计数）
- **发现来源**：C1-Q2~Q9、C1-F2、C1-F4、C1-F7、C2-Q5、C4-图鉴
- **实证清单**：
  1. 空态缺直达 CTA：`伙伴小屋`、`讨伐大厅` 无「去训练」按钮，`愿望扭蛋机` 只写去「⚙️ 设置」未写「🎁 奖励设置」。
  2. 概念/规则缺解释：Boss 未写「1 答对=1 伤、自动攻击」；轻任务未标单条 `⭐ +1`；图鉴未写获取机制及 `?` 卡引导、与卡册区别、与小屋计数差（尤其是 [dex-service.ts](file:///e:/developer/fzp/src/dex/dex-service.ts#L54-L55) 首获闪光不计入 `owned/82` 造成 C4「捕获 3 只但图鉴仅 +2」）；卡册「再练 2000 分」消费 vs 门槛歧义；`CPM` 未在勋章/统计页内加注释；首页🔒皮肤在触屏设备上看不到所需分数门槛。
  3. 设置页细节：[RewardConfig.tsx](file:///e:/developer/fzp/src/rewards/RewardConfig.tsx#L118-L122) 愿望输入框在 `1024×768` 下因与「普通 / 稀有 / 添加」同排挤压而截断 placeholder；[SettingsPage.tsx](file:///e:/developer/fzp/src/SettingsPage.tsx#L303-L306) 常驻「🎤 语音识别测试（调试用）」按钮；第一季未解锁勋章图标偏淡、第二季未折叠后期超高目标（`100000题` / `365天`）。
