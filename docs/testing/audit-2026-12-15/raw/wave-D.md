# Wave D 训练核心/语音/医学/统计/挑战走读

审计日期：2026-12-15（Asia/Shanghai）  
范围：训练主循环、语音、医学参数、统计/挑战、设置与提醒、皮肤 Stage 视标与计数动效。  
方式：只读代码走读 + `npx vitest run src/speech src/training src/challenge src/stats src/calibration src/settings src/reminder src/data/checkin.test.ts`（29 文件 / 296 用例全绿；未改任何业务代码、测试或配置）。  
已知拍板口径（未作为缺陷重复报告）：自动视标多设备分叉、挑战不接语音、挑战不落库/不加载 vosk、门槛是本地写入闸门、发分不对称、保留 `user-scalable=no`、家长设置折叠是「降低可达性不是权限闸门」。

---

## 覆盖清单

| 模块 | 已读文件 |
| --- | --- |
| 训练 | `src/training/TrainingPage.tsx`、`session.ts`、`session.test.ts`、`timer.ts`、`goal.ts`、`goal.test.ts`、`goal-gate.test.ts`、`optotype-auto.ts`、`optotype-auto.test.ts`、`optotype-size.ts`、`optotype-size.test.ts`、`key-map.ts`、`TumblingE.tsx`、`sfx.ts`、`cpm.ts` |
| 语音 | `src/speech/vosk.ts`、`vosk-single.ts`、`vosk-single.test.ts`、`utterance-gate.ts`、`utterance-gate.test.ts`、`voice-guard.ts`、`voice-guard.test.ts`、`webspeech.ts`、`answer-mapping.ts`、`answer-mapping.test.ts`、`model-load.test.ts`、`SpeechTestPage.tsx` |
| 标定/验光 | `src/calibration/px-per-mm.ts`、`calibration-fit.ts`、`CalibrationPage.tsx`（及对应测试）；`src/exams/is-valid*.ts`、`ExamConfig.tsx`、`exams-service` 调用面 |
| 挑战 | `src/challenge/challenge-pace.ts`、`challenge-session.ts`、`challenge-storage.ts`、`challenge-unlock.ts`、`ChallengePage.tsx` 及 `challenge-pace.test.ts`、`challenge-session.test.ts`、`challenge-shell.test.ts`、`challenge-entry.test.ts` |
| 统计 | `src/stats/StatsPage.tsx`、`aggregate.ts`、`weekly-report.ts`、`VisionTrendCard.tsx`、`LineChart.tsx`、`BarChart.tsx` 及测试 |
| 提醒 | `src/reminder/ReminderCard.tsx`、`ics.ts`、`ics.test.ts` |
| 设置 | `src/SettingsPage.tsx`、`src/settings/settings-fold.test.ts`、`src/sync/CloudSyncCard.tsx`（刷新联动） |
| 皮肤/视标 | `src/skins/PlainStage.tsx`、`SpaceStage.tsx`、`ShrineStage.tsx`、`ForestStage.tsx`、`registry.ts`、`skins-sheet.test.ts` |
| 首页/积分/打卡 | `src/useCountUp.ts`、`src/HomePage.tsx`、`src/data/checkin.ts`、`src/data/checkin.test.ts`、`src/dex/dex-service.ts`（`captureMonster`/`captureDailyOnCheckin`） |
| i18n | `src/i18n.tsx` 键表核对（脚本比对 zh/en 共 770 键逐字一致、静态 `t('...')` 键全部存在） |

---

## 发现

### Critical

无。

### High

#### W-D-01 统计页「平均正确率」按每节等权且把 0 答题的挂机一节按 0% 计入

- 位置：`src/stats/StatsPage.tsx:49-51`
- 证据：
  ```ts
  const avgAcc = Math.round(
    (sessions.reduce((a, s) => a + (s.answered ? s.correct / s.answered : 0), 0) / sessions.length) * 100,
  )
  ```
- 触发场景：孩子开了一轮训练后走开，计时器走满落库 `{answered:0, correct:0, avgReactionMs:0}`（这是本仓明确存在的合法状态，`TrainingPage.tsx:198` 零答对落 0），之后正常 10/10 答对一节。`sessions = [idle, normal]` → `(0 + 1) / 2 = 50%`，而同一页面下方日/周/月图表与 `aggregate.ts:41` 是按 `totalCorrect / totalAnswered` 加权（`totalAnswered === 0 ? 0 : ...`），家长周报 `weekly-report.ts:24` 也是按加权口径。同一屏两处正确率互相打架。
- 影响：统计页顶部汇总卡（家长看训练效果的核心数字）系统性偏低；挂机节越多偏得越狠，且会误导「要不要调视标/加难度」的判断。只影响展示，不改数据。
- 建议：抽成一个纯函数，按 `sum(correct)/sum(answered)` 计算，`answered === 0` 的节既不进分子也不进分母（全为空时显示 `0` 或 `—`）；与 `aggregate` 共用同源出口。
- 置信度：高
- 测试锚定：无。`aggregate.test.ts` 只覆盖加权聚合，`StatsPage` 的 `avgAcc` 没有任何测试。

#### W-D-02 utterance-gate 把任意非空 partial 当作「本轮已作答」，非方向词的 partial 会吞掉随后的 final 答案

- 位置：`src/speech/utterance-gate.ts:26-44`（配合 `src/speech/vosk.ts:95-108`、`src/training/TrainingPage.tsx:326-330`）
- 证据：
  ```ts
  onPartial(partial: string): string | null {
    const s = (partial ?? '').trim()
    if (s === '') return null
    if (fired) return null
    fired = true
    return s
  },
  onFinal(text: string): string | null {
    const s = (text ?? '').trim()
    const alreadyFired = fired
    fired = false
    if (s === '') return null
    if (alreadyFired) return null
    return s
  }
  ```
  `vosk.ts:99-100` 把 gate 放行的文本交给 `opts.onResult(accepted)`；`TrainingPage.tsx:328-329` 再 `parseAnswer(text)`，不是方向就静默丢弃。`vosk.ts:87` 词表是 `[...grammar, '[unk]']`，因此即便训练页 `VOSK_GRAMMAR = ['上 下 左 右']`（`TrainingPage.tsx:52`），partial 仍可能先出 `'[unk]'` 或半截词（噪杂环境、发音含糊时）；测试页词表还含「一 二 三…九」（`SpeechTestPage.tsx:20`），非方向词更常见。
- 触发场景：孩子说「上」，vosk 先吐 partial `"[unk]"`（或「一」/半截不稳定识别）→ gate 置 `fired=true` 并放行 → `parseAnswer` 返回 null → 本轮被丢弃；随后 final `"上"` 到达 → `alreadyFired=true` → 返回 null → **这次发声的答案被整条吞掉**，孩子必须再喊一遍。若 partial 先出方向词本身则正常，这正是现有测试只覆盖的路径。
- 影响：语音答题随机丢答案（屏幕上视标没反应，孩子会以为语音坏了），且丢的是「已说完、识别也正确」的结果；减少有效训练量。触控/键盘不受影响。
- 建议：gate 不应在「文本非空」上消耗本轮，而应在「文本可解析为有效答案」上消耗（把 `parse: (s) => boolean` 注入 gate，或让 gate 返回文本但仅在真正接受时置 fired，并在 partial 变长/变化时允许重试同一轮）。同时把 `[unk]` 与非方向数字排除在「已作答」之外。补测试：非方向 partial 后 final 为方向 → 应返回 final。
- 置信度：中高（机制确定；触发频次取决于 vosk partial 输出，需真机确认）
- 测试锚定：部分锚定。`utterance-gate.test.ts` 若干条只喂正常方向词（上/下/左/右）与空串，没有非方向 partial 的用例。

#### W-D-03 训练页顶部 🎤 按钮可单方面把家长关闭的语音重新打开，并持久化写回开关

- 位置：`src/training/TrainingPage.tsx:349-363`、`771-780`
- 证据：
  ```tsx
  <button
    className="fq-btn"
    style={{ padding: '7px 10px', opacity: voiceOn ? 1 : 0.45, ... }}
    onClick={toggleVoice}
    aria-label={voiceOn ? t('train.voiceOff') : t('train.voiceOn')}
    aria-pressed={voiceOn}
    title={voiceOn ? t('train.voiceOff') : t('train.voiceOn')}
  >
    🎤
  </button>
  ```
  ```ts
  function toggleVoice() {
    if (voiceOn) { ... writeVoiceEnabled(false); voskRef.current?.stop(); ... }
    else {
      setVoiceOn(true)
      voiceOnRef.current = true
      writeVoiceEnabled(true)      // ← 写回家长设置
      if (running) startVoice(false)
    }
  }
  ```
  紧邻的注释（`TrainingPage.tsx:749-750`）写着：`「重试语音」只在起不来时出现。**'off' 态刻意不给按钮**：那是家长在设置里关的，在孩子面前摆一个一键打开等于把家长的决定架空`。但顶部 🎤 按钮无条件渲染，点一下就会 `writeVoiceEnabled(true)` 并立即 `startVosk`。
- 触发场景：家长在设置页关掉「🎤 语音答题」（如隐私/课堂/省电），孩子进训练页点一下顶部 🎤 → 语音重新开麦且设置被改成开，后续每轮/每次进入都自动加载模型开麦。
- 影响：架空家长唯一能永久关麦的开关（且会重新加载 42MB 模型、开麦克风）；与同文件注释和 AGENTS/CLAUDE 记录的「'off' 态是家长的决定、不提供一键开启」口径直接冲突。
- 建议：区分「家长永久开关」与「本轮会话内临时开关」：家长 `off` 时隐藏/禁用 🎤 按钮（或在无语音运行时点它不写回持久设置，只在当前轮临时开，退出即恢复）；只有家长在设置页能持久打开。若产品希望训练中可临时开关，应显式设计并更新注释/文档，且不写 `fzp.voiceEnabled`。
- 置信度：高
- 测试锚定：无。`goal-gate.test.ts`、`voice-guard.test.ts` 均未覆盖该按钮。

### Medium

#### W-D-04 SpeechTestPage 没有卸载清理：加载/vosk 常驻后返回设置页，麦克风与识别器持续运行

- 位置：`src/speech/SpeechTestPage.tsx:22-112`、`src/App.tsx:134`
- 证据：文件顶部仅 `import { useRef, useState } from 'react'`，全文件无 `useEffect`；`loadVosk()` 在 77 行 `voskRef.current = await startVosk(...)` 成功后常驻；`switchEngine()` 只在切回 A 时 stop（103-108）。返回按钮只调用 `onBack`（121 行），导航时 `view !== 'speech'` 直接卸载组件。若在 `startVosk` 仍未完成时切回 A 或点返回，`voskRef.current` 还是 `null`，`stop()` 根本够不到加载中的实例（与 W-D-05 同根）。
- 触发场景：设置页 → 展开调试 → 「语音识别测试」→ 加载模型（麦克风打开）→ 点返回。组件卸载但 `recognizer`、`AudioStream`、`AudioContext` 和 vosk worker 都还活着；`onResult`/`onError` 回调继续对已卸载页面 `setLog/setStats`，之后进入训练页时训练页拿到单例的同一个 controller 继续用，麦克风从头到尾没关过。
- 影响：隐私（浏览器麦克风指示常亮、可能持续采样）、耗电/发热、iPad 内存占用（42MB 模型 + worker 不释放）；已卸载页面仍在 `setState`。属于调试入口，触发面小，但该入口正是家长自检麦克风的地方。
- 建议：给 `SpeechTestPage` 加 `useEffect(() => () => { voskRef.current?.stop(); voskRef.current = null }, [])`；并在 `loadVosk` 成功回调里判断「已卸载/已切回 A」则立即 `c.stop()`（用一个 `unmountedRef` 或 `requestIdRef`）；`loadVosk` 进行中禁用返回/切引擎或让 `makeVoskStarter` 支持取消。
- 置信度：高
- 测试锚定：无。

#### W-D-05 训练页在 vosk 加载中卸载/退出时停止不到实例，模型加载完成后麦克风会一直开着

- 位置：`src/training/TrainingPage.tsx:202-205`、`299-346`；根因在 `src/speech/vosk-single.ts:30-64`
- 证据：`useEffect(() => () => { voskRef.current?.stop(); ... }, [])`（202-205）。`startVoice` 里 `voskRef.current` 只在 `.then` 成功后才赋值（333-341）；而 `startVosk` 没有取消入口，`inflight` promise 解析后仍会创建 controller（`vosk-single.ts:42-57`），坏路径上 `.then` 的 `if (!voiceOnRef.current)` 只覆盖「关麦」分支，不覆盖「组件已卸载但 voiceOn 仍为 true」。
  ```ts
  startVosk({...}).then((c) => {
    noteLoadSettled(true)
    if (!voiceOnRef.current) { c.stop(); setVoskStatus('off'); return }
    voskRef.current = c         // ← 卸载后仍执行；此时没人会再 stop 它
    setVoskStatus('ready')
  })
  ```
- 触发场景：训练开始后模型还在分片下载/解压（网络慢或首次缓存为空），孩子点「首页」/家长切页（App 卸载 TrainingPage）。cleanup 时 `voskRef.current === null` → 什么也没停；几秒后模型加载完成 → `.then` 执行（因 `voiceOnRef.current` 仍为 true，除非该轮里有人手动关麦）→ `voskRef.current = c` 写在已卸载组件上，麦克风与识别器从此常驻（直到下一次有页面调用 `startVosk`/`stop`）。
- 影响：与 W-D-04 同类：卸载后麦克风常开、worker/内存不释放、对已卸载组件 `setState`。训练页是主路径，触发窗口是模型加载期（首次进入/缓存被清后常见）。
- 建议：`makeVoskStarter` 增加取消/释放 inflight 的能力（例如返回带 `cancel()` 的 handle，或在 `stop()` 被调用且 `current===null` 时标记「下次解析出来立即 stop」）；或 `startVoice` 用 `mountedRef`，在 `.then` 中若已卸载立即 `c.stop()` 并 `noteLoadSettled(false)` 且不 `setState`。同时给 `SpeechTestPage` 使用同一机制。
- 置信度：中高（机制清楚；是否触发取决于加载是否在退出前完成，需浏览器验证）
- 测试锚定：无。`vosk-single.test.ts` 只测并发去重、回调转发、stop 清态，没有「inflight 期间 stop/卸载」的用例。

#### W-D-06 暂停训练后恢复，视标出现→答对的反应时间把暂停时长也算进去

- 位置：`src/training/TrainingPage.tsx:207-210`、`227-235`、`770`、`925`
- 证据：
  ```ts
  useEffect(() => {
    if (session.phase === 'showing') targetShownAtRef.current = Date.now()
  }, [session.phase, session.target, session.flips])
  ```
  暂停只 `setPaused(true)`（770），恢复只 `setPaused(false)`（925），`targetShownAtRef` 不调整；`handleAnswer` 里：
  ```ts
  if (right && targetShownAtRef.current) {
    sumReactionRef.current += Date.now() - targetShownAtRef.current
    reactionCountRef.current += 1
  }
  ```
- 触发场景：孩子正在答题，点 ⏸️ 暂停（或家长把 iPad 放下去改设置/接电话），几分钟后点「继续」再喊/点当前答案。该样本反应时间 = 真实反应时间 + 暂停时长，可能达数千到数万毫秒。
- 影响：`avgReactionMs` 落库并推云（`TrainingPage.tsx:198`、`saveSession`），会污染本节平均；该指标又是周报趋势（`weekly-report.ts`）、视标自适应判定（`optotype-auto.ts` 用中位数/基线）与挑战节奏（`challenge-pace.ts` 取最近 20 节中位数）的输入。一次长暂停可能把这一节均值从 1.5s 抬到数十秒。
- 建议：暂停时记录 `targetShownAtRef` 的剩余基准，恢复时把 `targetShownAtRef.current += (resumeTime - pauseStartTime)`（或暂停时清零标记，恢复时重置为 `Date.now()`，让该题不产生反应样本）；窗口 blur/visibilitychange 自动暂停时同样处理。
- 置信度：高（代码路径确定）
- 测试锚定：无。反应时间路径没有测试。

#### W-D-07 「完成这一轮 →」没有在途保护，连点可并发执行两次 doCheckIn，重复发保底怪兽 / 搭档 XP

- 位置：`src/training/TrainingPage.tsx:387-465`、`732-734`；`src/data/checkin.ts:43-92`；`src/dex/dex-service.ts:102-109`
- 证据：完成按钮 `onClick={nextEyeOrFinish}`（732）无 `disabled`、无 `inFlightRef`；`nextEyeOrFinish` 是 async，先 `await doCheckIn(...)`（395），再 `await syncBadges`（404）、`await captureDailyOnCheckin(false, ...)`（430）、`await grantCompanionXp(...)`（439）。`doCheckIn` 非事务、无锁：两个并发调用都可能在 49 行读到 `existing === null`（都停在第 44/48 行的 await 期间），于是都走完 80-91 行，双双返回 `outcome: 'checked-in'`，`db.checkins.put` 写同一行（第二次覆盖，`totalPoints` 基于同一个 `last`，积分通常不会翻倍）；但调用方在 `result.outcome === 'checked-in'` 分支里会执行两次：
  ```ts
  dailyCaptured = await captureDailyOnCheckin(false, roundDateRef.current, Date.now())
  ...
  const xpRes = await grantCompanionXp(compId, XP_ON_CHECKIN, Date.now())
  ```
  `captureDailyOnCheckin(false, …)` 只判 `shouldDailyCapture(false) === true`，`captureMonster('daily')` 无按日去重（`dex-service.ts:79-99`，仅对 `egg` 查当日次数）；两次 `pickCapture` 用独立 `Math.random()`，可抽到不同怪兽各 `put` 一行；`grantCompanionXp` 加两次经验、`syncBadges` 跑两次。
- 触发场景：结算页按钮快速双击/三击（iPad 上孩子容易连点），且第一次 `doCheckIn` 的 IndexedDB promise 尚未 resolve 前触发第二次。也可在 `syncBadges`/`grantCompanionXp` 的多个 await 窗口连点。
- 影响：一个训练日可能出现 2 只保底怪、搭档多 +30 XP、勋章/音效状态错乱；本次任务内 `capturedThisSession` 也可能被追加两次导致开箱展示重复。数据（积分/打卡行）通常不翻倍但图鉴与伙伴进度被刷。
- 建议：组件内加 `const finishingRef = useRef(false)`，进入 `nextEyeOrFinish` 即检查并置位，`finally` 复位；按钮 `disabled`；更稳的是把 `doCheckIn` 的「读 existing → 写 checkins」放进 Dexie 事务，或先 `db.checkins.get` 后立即写占位，把幂等性下移到数据层（注意与同步层 LWW 口径协同）。
- 置信度：中（并发窗口存在，需要快速连点或低端设备放大）
- 测试锚定：无。`checkin.test.ts` 只测串行调用。

### Low

#### W-D-08 「翻拍速度」读取/写回无 sanitize：脏值会让翻拍过渡变成 0ms（且被写回持久化）

- 位置：`src/SettingsPage.tsx:43-50`、`84-86`；`src/training/TrainingPage.tsx:64-67`、`275`
- 证据：
  ```ts
  const [flipMs, setFlipMs] = useState(() => {
    const v = lsGet('fzp.flipMs')
    return v ? Number(v) : 900
  })
  useEffect(() => { lsSet('fzp.flipMs', String(flipMs)) }, [flipMs])
  ```
  `Number('abc') === NaN`，`flipMs` 变成 `NaN`，每次设置页挂载的 effect 又把 `'NaN'` 写回去（永久化脏值）。训练页 `readFlipMs()` 同样不校验，`setTimeout(fn, NaN)` 等同 0ms；`setSession` 立即推进到下一题，孩子没有物理翻拍时间。对比：`ChallengePage` 已用 `challengeFlipMs` 把翻拍钳到 ≥600ms（挑战医学边界），训练页没有同等兜底；`readDurationSec` 已收口到 `sanitizeDurationSec`，`px/mm` 已收口到 `readPxPerMm`，`flipMs` 是漏网的一处。
- 触发场景：手工/故障注入把 `fzp.flipMs` 设为 `'abc'`/`'0'`/`'-100'`，或设置页首屏在脏值下渲染即回写 `'NaN'`。正常点按钮（600/900/1500）不会触发。
- 影响：翻拍节奏被静默压到 0（等于取消视觉翻转引导、破坏医学节奏）；`NaN` 状态在设置页按钮上无高亮、无法看出异常；用户除非点一次速度按钮，否则一直坏。属「脏值防护」一致性缺口。
- 建议：在 `goal.ts` 同侧新增 `sanitizeFlipMs(v)`（白名单 `[600, 900, 1500]`，否则回 900，或数值钳制 ≥600），设置页初值/effect、训练页 `readFlipMs` 与挑战共用；脏值不写回。
- 置信度：高（代码事实）
- 测试锚定：无。

#### W-D-09 提醒 ICS：时间可被清空生成非法 DTSTART；SUMMARY/DESCRIPTION 未按 RFC 5545 转义

- 位置：`src/reminder/ReminderCard.tsx:10`、`29`；`src/reminder/ics.ts:7-27`
- 证据：`<input type="time" value={time} onChange={(e) => setTime(e.target.value)} />` 在浏览器里可被清空（给 `''`），且 `onAdd` 无校验；`buildReminderIcs` 直接拼接：
  ```ts
  const dt = `${startDate.replace(/-/g, '')}T${time.replace(/:/g, '')}00`
  ...
  `DTSTART:${dt}`,
  `SUMMARY:${summary}`,
  `DESCRIPTION:${description}`,
  ```
  清空后得到 `DTSTART:20261215T00`（非法长度），任何日历客户端都会拒绝导入；另外源码本身也不含 `\\n` 转义、`\\,`、`\\;` 与 75 字节折行，`summary/description` 含逗号或换行时会破坏 ICS 结构；`UID:focalquest-daily-reminder` 固定，同一天重建/更换时间会与旧事件冲突或被识别为重复。
- 触发场景：孩子在提醒时间输入框点清空（或输入不完整）后点生成；或中英文 summary 里含逗号（如「每天晚上 19:00，练 3 分钟」）。
- 影响：生成的 .ics 无法导入/格式错误，提醒功能失效；数据无损失。
- 建议：`onAdd` 校验 `/^\\d{2}:\\d{2}$/`，空时回退 `19:00`；`buildReminderIcs` 对时间/DATE 做格式校验（非法抛错或回退），对 TEXT 做 RFC 5545 转义与折行；UID 可带日期/时间戳保证唯一。
- 置信度：高（非法 DTSTART 确定；转义影响取决于日历客户端严格程度）
- 测试锚定：部分锚定。`ics.test.ts` 只覆盖正常 `19:00` 用例，未测空时间/特殊字符。

#### W-D-10 useCountUp 首帧 0 会清掉缓存，首页每次挂载仍从 0 播动画（违背注释目的）

- 位置：`src/useCountUp.ts:13-18`；`src/HomePage.tsx:26`、`49-51`
- 证据：
  ```ts
  useEffect(() => {
    if (target <= 0) {
      setN(0)
      if (cacheKey) lastShown.set(cacheKey, 0)
      return
    }
  ```
  `HomePage` 挂载时 `stats` 为 `null`，传 `streakN = useCountUp(stats?.streak ?? 0, 750, 'home.streak')`、`pointsN = useCountUp(tp, 750, 'home.totalPoints')`（`tp = stats?.totalPoints ?? 0`）。第一次 effect 以 `target = 0` 运行，把 `lastShown` 写成 0；数据到达后再以真实值运行，`from = lastShown.get(...) ?? 0 = 0`，于是每次回到首页（或子页切回首屏重新挂载）都从 0 滚动，而不是注释第 7-8 行写明的「切子页再回首页且数值未变时直接显示终值」；同时首帧先把缓存写坏。
- 触发场景：首页每次首次渲染 `stats === null` 即触发；随后 `stats` 到达无论数值是否变化都从 0 滚到终值（首次也会因 `from=0` 动画，属预期；但之后每次回首页同样从 0 开始）。
- 影响：纯观感/动效反复触发，与设计意图和注释不符；无数据影响。
- 建议：区分「数据尚未加载」与「真实为 0」：`useCountUp` 增加 `ready` 参数，未 ready 时不写缓存、不改 `n`；或首页传 `stats ? stats.streak : undefined` 并用可选类型跳过 effect。
- 置信度：高
- 测试锚定：无。

#### W-D-11 翻拍过渡的 setTimeout 未被追踪：暂停不冻结、卸载后仍会播音效并 setState

- 位置：`src/training/TrainingPage.tsx:268-275`
- 证据：
  ```ts
  window.setTimeout(() => {
    playSfx('flip')
    setSession((cur) =>
      cur.phase === 'transitioning'
        ? advance(cur, pickDirection(cur.target, Math.random()))
        : cur,
    )
  }, flipMs)
  ```
  没有存 id、没有在 cleanup 里 clear，也没有在暂停时冻结。组件卸载后的那一刻仍会 `playSfx('flip')` 并对已卸载组件 `setState`；若在翻拍过渡中暂停，过渡仍照常走完（计时器暂停但视标/翻拍推进不停），恢复后看到的是已经推进后的题目，且 `targetShownAtRef` 早已更新（与 W-D-06 同类的状态漂移）。
- 触发场景：孩子在 transitional 阶段点暂停；或答对/答错后立刻返回首页/切页。
- 影响：偶发多一声翻拍音、React 对已卸载组件 setState（开发模式警告）；暂停语义不一致（翻拍不被暂停），可能吞掉一次翻拍节奏。
- 建议：把 id 存入 ref，在卸载/暂停时 clear；暂停时保留剩余时间并在恢复时续跑（或暂停时直接不安排过渡）。
- 置信度：高（代码确定）
- 测试锚定：无。

#### W-D-12 跨零点日期不一致：彩蛋捕获与挑战完成信号用 `new Date()`，训练轮日期锁用 `roundDateRef`

- 位置：`src/training/TrainingPage.tsx:255-257`；`src/challenge/ChallengePage.tsx:143`
- 证据：
  ```ts
  if (s.isEgg && right) {
    const todayStr = toDateStr(new Date())   // ← 不是 roundDateRef.current
    ...
    void captureMonster('egg', todayStr, now)
  ```
  挑战结束：`recordQuestSignal(toDateStr(new Date()), { challengeDone: true })`。
- 触发场景：一轮训练在 23:59 开始、左眼跨到 00:0x 答对彩蛋；本轮 `saveSession` 与 `doCheckIn` 都锁在 `roundDateRef.current`（前一天），但彩蛋的当天计数/归属落在次日（`captureMonster('egg', todayStr)` 的每日上限与图鉴记录日期）；同一晚的挑战在 00:0x 完成会记到次日，而入口解锁看的是当天打卡。
- 影响：跨零点那天的彩蛋限额/挑战完成任务归属与训练记录不在同一天；概率低（仅跨零点窗口），数据不丢但统计语义错位。
- 建议：训练页用 `roundDateRef.current`（或至少与保存 session 同源）；挑战页若也在训练轮语义内，记录到 `recordQuestSignal` 时与入口日一致，或明确挑战按「完成时刻」记日并在注释/文档说明。
- 置信度：高（代码事实），影响面低
- 测试锚定：无。

#### W-D-13 vosk.ts 初始化失败路径不释放已建资源（模型 worker / 音频流 / AudioContext）

- 位置：`src/speech/vosk.ts:69-88`、`110-146`
- 证据：`createModel` 成功后，`getUserMedia`（78）、`new AudioContext()`（83）、`KaldiRecognizer`（85）都可能抛错（权限/设备/浏览器不支持/采样率问题），但函数没有 `try/catch/finally` 回滚：`getUserMedia` 失败时 `model.terminate()` 不会被调，worker 与 42MB 内存常驻；`KaldiRecognizer` 或 `AudioContext` 构造失败时，已打开的 `stream` 轨道未 stop、`model` 未 terminate。正常 `stop()` 才统一释放（123-146）。
- 触发场景：平板麦克风权限被拒、被其他应用占用、无麦克风设备、或 KaldiRecognizer 因词表/采样率初始化失败，且默认 `createModel`/AudioContext 已成功。
- 影响：失败一次后 worker/内存/麦克风（若 getUserMedia 成功但后续失败）不释放；叠加语音重试（重试按钮/换页）可能形成内存累积，正是该项目最怕的 iPad 内存尖峰路径。
- 建议：用 `try` 包住 `getUserMedia` 之后的初始化，失败分支调用 `model.terminate()`、stop stream tracks、close audioContext 后再抛出；或在外部 `catch` 里统一回滚。
- 置信度：中（需真实权限拒绝/异常触发）
- 测试锚定：无（`model-load.test.ts` 只锚定内存分片写法）。

#### W-D-14 挑战计时把单次间隔钳到 400ms，页签被节流时 30 秒真实时长会被拉长

- 位置：`src/challenge/ChallengePage.tsx:23-25`、`107-116`
- 证据：
  ```ts
  const TICK_MS = 100
  const MAX_TICK_DELTA_MS = 400
  ...
  const delta = Math.min(now - lastTickRef.current, MAX_TICK_DELTA_MS)
  lastTickRef.current = now
  setState((s) => (s ? tickChallenge(s, delta) : s))
  ```
  结合 `challenge-session.ts` 的 `tickChallenge` 以 `delta` 累加 `elapsedMs` 判 30s 结束。注释（103-106）说用 100ms + 真实时间差是为了补掉余量，但 `Math.min(..., 400)` 在页签被浏览器节流到 >400ms 一跳（后台、低电量、主线程长任务、唤醒后首跳）时低估真实经过时间；每跳最多补 400ms，实际跳数减少，`elapsedMs` 落后墙钟，结算时刻延后。
- 触发场景：挑战 30 秒内切后台/锁屏/接通知再回来（iOS PWA 常见），或主线程被渲染/音效阻塞超过 400ms。
- 影响：游戏实际时长超过 30 秒（与「30 秒冲分」规则和挑战节奏档位不一致，窗口按剩余时间线性递减，延后会多出答题机会）；仅影响挑战，不进训练数据。
- 建议：改用墙钟起点 `startedAtRef` 与 `Date.now() - startedAt` 直接计算 `elapsedMs`（把 `MAX_TICK_DELTA_MS` 当单跳上限只用于防异常大跳，但超限时补足真实差而非丢弃）；或监听 `visibilitychange` 暂停/结束挑战。
- 置信度：中（机制确定，触发依赖节流/阻塞）
- 测试锚定：`challenge-session.test.ts` 只测纯函数 `tickChallenge` 给定 delta，不涉及页签节流与页面层钳制。

#### W-D-15 音效 AudioContext 从未 `resume()`：0 答题挂机后的首次结算音在自动播放策略下可能全程静音

- 位置：`src/training/sfx.ts:3-9`、`30-31`、`50-55`
- 证据：
  ```ts
  let ctx: AudioContext | null = null
  function audioCtx(): AudioContext {
    if (!ctx) ctx = new AudioContext()
    return ctx
  }
  ```
  没有 `ctx.resume()`，也没有在用户手势里统一解锁。`playSfx('finish')` 在 `TrainingPage.tsx` 的计时结束 effect（非用户手势）里调用；若该节一个答对/答错都没有（孩子挂机 → 从未在点击里创建过 ctx），则 ctx 首次创建发生在定时器回调，Chrome/Safari 会以 suspended 状态创建，`osc.start()` 无声音；即使之后有人点击，代码也从不调用 `resume()`（是否自动恢复因浏览器而异）。同理挑战结束音、徽章/打卡音在无前置手势时可能静音。
- 触发场景：训练页 0 答题走完计时（`answered=0` 的合法状态）→ 结算音/打卡音；或家长直接点结算按钮前没有任何正确答案音。
- 影响：偶尔没有音效反馈（尤其「完成」庆祝音），不影响训练与数据；属体验一致性。
- 建议：`audioCtx()` 创建后若 `ctx.state === 'suspended'` 在可用的用户手势事件里 `void ctx.resume()`；对非手势路径也可在每次 `playSfx` 时 `if (ctx.state === 'suspended') void ctx.resume()`，并在首屏关键按钮点击时预热。
- 置信度：中（浏览器策略差异；常见 Chrome/Safari 下成立）
- 测试锚定：无。

#### W-D-16 训练/挑战页静音按钮缺 `aria-label` / `aria-pressed`，可访问性提示与相邻按钮不一致

- 位置：`src/training/TrainingPage.tsx:781-783`、`src/challenge/ChallengePage.tsx:280-281`
- 证据：
  ```tsx
  <button className="fq-btn" style={{ padding: '7px 10px' }} onClick={() => setMutedState((m) => !m)}>
    {muted ? '🔇' : '🔊'}
  </button>
  ```
  相邻的暂停、语音按钮都有 `aria-label`，静音按钮只有 emoji（读屏会念「扬声器」而不是「静音/取消静音」，且无状态语义）；静音状态也未做 `aria-pressed`。同类问题在挑战页静音按钮。
- 触发场景：使用 VoiceOver/键盘的无障碍家长或孩子。
- 影响：可访问性/一致性，不阻断操作。另有产品建议：训练页暂停浮层只有「继续」、无「结束本次训练」或退出确认（当前直接点导航会无确认丢弃本轮，`saveSession` 只在计时走满时落库——这是 spec 明示接受的行为，故只列为体验建议，不计缺陷）。
- 建议：补 `aria-label={muted ? t('train.unmute') : t('train.mute')}`、`aria-pressed={muted}`（i18n 已具备类似键则复用，否则补键）；暂停浮层可加「退出」与确认（产品决策）。
- 置信度：高（代码事实）
- 测试锚定：无。

---

## 测试与契约缺口

1. **语音生命周期无契约**：没有任何测试锚定 `SpeechTestPage` 卸载清理、`TrainingPage` 卸载时 `startVosk` 加载中的处理、`makeVoskStarter` 在 inflight 阶段被 stop/取消的行为（`vosk-single.test.ts` 目前只测去重/转发/正常 stop）。建议先给 `makeVoskStarter` 增加取消语义并在纯逻辑层补用例，再给两页加源文本/渲染契约。
2. **utterance-gate 缺非方向 partial 用例**：现有测试只喂方向词，建议补「partial='[unk]' → final='上' 必须产出 '上'」「partial='一' → final='左' 必须产出 '左'」（后者对应测试页词表，或先删除测试页词表中的数字）。
3. **统计页平均正确率缺纯函数测试**：`avgAcc` 应从 `StatsPage` 抽成纯函数，补「含 answered=0 节」「多节不等权」「全空」用例，并与 `aggregate` 同源断言。
4. **反应时间计时无测试**：暂停/恢复、窗口失焦对 `targetShownAtRef` 的影响没有锚点；建议抽成 `reactionElapsed(startAt, now, pausedMs)` 纯函数或给 `TrainingPage` 加源文本契约（暂停需调整基准）。
5. **结算并发无锚定**：`nextEyeOrFinish` / `doCheckIn` 的幂等性、按钮在途禁用没有测试；`checkin.test.ts` 只做串行。可先加 `finishingRef` 源文本契约或 `doCheckIn` 并发用例（fake-indexeddb）。
6. **`flipMs` 与 `flipperD` 读取/写回缺 sanitize 回归**：`goal.ts` 有 `sanitizeDurationSec` 的测试却无 `flipMs` 对应；建议补 `sanitizeFlipMs` 纯函数用例并锚定设置页写回。
7. **ICS 边界缺测试**：`ics.test.ts` 未覆盖空时间、非法时间、含逗号/换行的 summary，也未覆盖 UID 唯一性。
8. **`useCountUp` 缓存策略无测试**：注释描述「回首页直接显示终值」，但没有单元测试（需要 React 渲染环境或把缓存策略抽成纯函数）。
9. **音效策略无测试/预热**：`sfx.ts` 没有 `resume()` 路径，也没有首屏手势预热；可加最小单元测试或至少文档化浏览器前提。
10. **可访问性**：训练/挑战页静音按钮、暂停浮层缺可访问名称/退出语义；现有的 i18n 全键核对没有覆盖 `aria-label` 完整性断言。

---

## 已确认无问题的关键点（简短）

- **语音自动开麦（旧审计 DEF-02）已修**：`TrainingPage.startVoice` 在 308 行检查 `if (!voiceOnRef.current && !force)`，由 `readVoiceEnabled`/`readVoiceGate` 驱动，家长 `off` 时不自动 `startVosk`、`'off'` 态不显示「重试语音」（749-751）；`voice-guard` 使用严格白名单 `raw === null || raw === '1'`（`parseEnabled`），`main.tsx` 在启动与 `pagehide` 正确接线（`harvestVoiceCrash` / `clearVoicePending`）。唯一例外是 🎤 按钮（W-D-03）。
- **vosk 单例化**：`makeVoskStarter` 对并发/重复调用去重、对 `onResult` 做最新 handler 转发、`stop` 清 `current/handler`（`vosk-single.ts:36-62`）；`model-load.test.ts` 锚定分片 blob 拼接与 `res.arrayBuffer()`/`res.clone()` 不得回归。
- **答案映射**：`parseAnswer` 按字符取首个数字/方向；`answer-mapping.test.ts` 覆盖中文/数字/英文/无匹配。
- **训练门槛与打卡顺序**：`goal.ts` 的 `sanitizeDurationSec`/`goalForDay`/`dayFellShort` 与 `doCheckIn` 的 `already → below-goal → checked-in` 顺序、`syncBadges` 在分流前（`TrainingPage.tsx:401-405`）、`restartRound` 手工复位清单（state + ref + `roundDateRef`）均由 `goal-gate.test.ts` 等锚定；`saveSession` 只在计时结束落库符合口径。
- **挑战规则**：`challenge-pace.ts` 只钳基准 `BASELINE_MAX_MS=3000`、`FASTEST_FACTOR_FLOOR=1.3`、`challengeFlipMs` 下限 600ms、`windowMsForIndex` 共四档；`challenge-session.ts` 超时不计错不得分、翻拍不计窗口；`challenge-shell.test.ts`/`challenge-entry.test.ts` 锚定不落库、不加载 vosk、视标无 scale、入口仅当天打卡后。
- **标定与验光**：`readPxPerMm` 脏值归 `null`（与 `sanitizeSizeMm` 归 1.0 的刻意差异一致）；`CalibrationPage` 初值走 `readPxPerMm`、窄屏短边 53.98mm、`canSave` 与「够不到已存值禁保存 + 警告」逻辑正常；`ExamConfig` 用 `isValidAcuity` 拦截空/非法值。
- **视标自适应**：`optotype-auto.ts` 的 `dayStats` 过滤 `avgReactionMs > 0`、冷却按日期比较（`d.date > last.atDate && <= todayStr`）、`observed.length === 2`、双日 `&&` 才回退、`atAutoFloor` 带 epsilon、`readAutoEnabled` 严格白名单、`readLastAdjust` 校验；`goal-gate.test.ts`/`optotype-auto.test.ts` 覆盖。
- **皮肤与医学铁律**：`TumblingE` 仅按 `heightPx` 设宽高并旋转（无祖先/自身 scale），`PlainStage` 直接 `heightPx`，四个 Stage 均无压视标的祖先 `transform: scale`；sprite 的 `background-size/position` 用 `cqmin`；`skins` 解锁由累计分派生、`SettingsPage` 的 `tp` 用累计 `totalPoints`。
- **设置与折叠**：`SettingsPage` 只把时长/视标放进 `Collapsible` 且无 `defaultOpen`，`settings-fold.test.ts` 锚定；云同步 `CloudSyncCard` 在 `refresh()` 后回调 `onAccountChange`（71 行），`SettingsPage` 用 `accountRev` 触发刷新，积分/皮肤同步后联动正常。
- **统计/周报其他口径**：`aggregate.ts` 正确率加权、`weekly-report.ts` 忽略 `avgReactionMs <= 0` 的 0 哨兵并用 `suggestionKey`、`VisionTrendCard` 与手续费无冲突。
- **i18n**：zh/en 各 770 键逐字一致，静态 `t('...')` 引用的键在字典中均存在。
- **`useCountUp` 动画机制本身**：`requestAnimationFrame` + `prefers-reduced-motion` 直出 + `ms+120` 兜底 + cleanup 取消均正确（缓存语义问题见 W-D-10）。

---

## 需要主代理用实库/浏览器复验的怀疑点

1. **麦克失常开**：设置 → 调试 → 语音测试 → 加载模型 → 返回，观察浏览器/平板麦克风指示与 `MediaStreamTrack.readyState`；训练页在「语音加载中」立刻切回首页，等模型加载完再观察麦克风是否被打开、worker 是否常驻（W-D-04/W-D-05）。
2. **暂停后反应时间**：训练中点暂停 60 秒后恢复并答对一题 → 完成这一节，在 Dexie `sessions` 看 `avgReactionMs` 是否出现 +60000 级污染（W-D-06）。
3. **统计平均正确率**：造一节 `answered:0` 的 session + 一节 10/10，打开统计页看顶部卡是否为 50%（应为 100%）（W-D-01）。
4. **连点结算**：在完成页快速双击「完成这一轮 →」，在 Dexie 看 `monsters` 是否多出 daily 行、搭档 XP 是否 +60（W-D-07）。
5. **🎤 绕过家长开关**：设置关掉语音 → 进训练页点顶部 🎤 → 返回设置看开关是否被打开、模型是否开始加载（W-D-03）。
6. **useCountUp**：首页稳定后切去统计/勋章再切回，看积分/天数是否从 0 重新滚动（W-D-10）。
7. **挑战计时**：开始 30 秒挑战后立刻切后台 5 秒再回来，看总时长是否明显 >30 秒；以及 `visibilitychange` 后是否还能继续（W-D-14）。
8. **ICS**：清空提醒时间生成 .ics，在 Apple 日历/Outlook 导入是否报错；summary 带逗号时字段是否被截断（W-D-09）。
9. **音效静音**：在无任何答题的挂机一轮结算时（Chrome/Safari 自动播放策略）是否能听到 finish/checkin 音（W-D-15）。
10. **utterance-gate 吞答案**：真机说「上」多次，观察是否偶发 partial 先出 `[unk]`/数字导致 final 不触发（W-D-02）；可在 vosk `on('partialresult')` 临时打日志（不改仓库业务代码）确认。
