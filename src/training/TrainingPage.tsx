import { useEffect, useRef, useState } from 'react'
import { acuityFromHeightMm } from './optotype-size'
import {
  createSession, pickDirection, start, answer, advance, tick, accuracy,
  type SessionState,
} from './session'
import { playSfx, setMuted } from './sfx'
import { dirForKey } from './key-map'
import { readDurationSec, shortfall } from './goal'
import { tickDeltaSec, TICK_MS } from './timer'
import { startVosk, type VoskController } from '../speech/vosk'
import {
  readVoiceEnabled, writeVoiceEnabled, readVoiceGate, noteLoadStart, noteLoadSettled, resetVoiceGuard,
} from '../speech/voice-guard'
import { parseAnswer, type Direction } from '../speech/answer-mapping'
import { saveSession, doCheckIn, getHomeStats, type CheckinResult } from '../data/checkin'
import { toDateStr } from '../data/date-utils'
import { lsGet, lsSet } from '../data/storage'
import { db } from '../data/db'
import {
  decideOptotypeAdjust, readSizeMm, readAutoEnabled, readLastAdjust, writeLastAdjust, LS_SIZE,
  type AdjustDecision,
} from './optotype-auto'
import { asset } from '../data/asset'
import { useT } from '../i18n'
import { syncBadges } from '../badges/badge-service'
import type { BadgeDef } from '../badges/badge-defs'
import { getSkin, getSkinId, isSkinUnlocked, newlyUnlockedSkins, pickRandomSkin, RANDOM_SKIN_ID } from '../skins/registry'
import type { Skin } from '../skins/types'
import { captureMonster, captureDailyOnCheckin, getOwnedReserveIdsByWorld } from '../dex/dex-service'
import type { MonsterDef, World, Rarity } from '../dex/monster-defs'
import { emptyByWorld, isWorld } from '../dex/monster-defs'
import type { CaptureResult } from '../dex/capture'
import { MonsterImage } from '../dex/MonsterImage'
import { readPxPerMm } from '../calibration/px-per-mm'
import { getBossSnapshot, type BossSnapshot } from '../boss/boss-service'
import { COMPANION_PETS, getCompanionPet, type CompanionPetDef } from '../companion/companion-defs'
import {
  getActiveCompanion, grantCompanionXp, readEquip, resolveActiveCompanionId,
  type ActiveCompanionState, type GrantXpResult,
} from '../companion/companion-service'
import { XP_ON_CHECKIN, xpProgress } from '../companion/companion-math'
import { CompanionAvatar } from '../companion/CompanionAvatar'
import { TrainingCompanionBuddy, type PetReaction } from '../companion/TrainingCompanionBuddy'
import { recordQuestSignal } from '../quests/quest-engine'

/** 语音状态。'guarded' = 上次加载途中进程被杀，本次不自动加载；'off' = 家长在设置里关了 */
type VoiceStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'guarded' | 'off'

const TRANSITION_MS = 900
const VOSK_MODEL_URL = asset('/models/vosk-model-small-cn-0.22.tar.gz')
const VOSK_GRAMMAR = ['上 下 左 右']
const ARROW: Record<Direction, string> = { up: '↑', down: '↓', left: '←', right: '→' }
/** 十字方向盘：每个方向按钮在 3×3 网格里的位置（列/行），与真实方位对应 */
const DPAD: { dir: Direction; col: number; row: number }[] = [
  { dir: 'up', col: 2, row: 1 },
  { dir: 'left', col: 1, row: 2 },
  { dir: 'right', col: 3, row: 2 },
  { dir: 'down', col: 2, row: 3 },
]


// 翻拍过渡时长（ms）：给孩子留出物理翻拍的时间，设置页可调（快/适中/慢）
function readFlipMs(): number {
  const v = lsGet('fzp.flipMs')
  return v ? Number(v) : TRANSITION_MS
}

export function TrainingPage({ onHome }: { onHome: () => void }) {
  const [muted, setMutedState] = useState(false)
  const [voiceOn, setVoiceOn] = useState(readVoiceEnabled)
  const [session, setSession] = useState<SessionState>(() => createSession('left', readDurationSec()))
  const [checkin, setCheckin] = useState<CheckinResult | null>(null)
  const [newBadges, setNewBadges] = useState<BadgeDef[]>([])
  const [newSkins, setNewSkins] = useState<Skin[]>([])
  const [lastAnswer, setLastAnswer] = useState<{ dir: Direction; correct: boolean; seq: number } | null>(null)
  const [totalPoints, setTotalPoints] = useState<number | null>(null)
  const [voskStatus, setVoskStatus] = useState<VoiceStatus>('idle')
  /** 模型分片下载进度；只在 loading 态显示，让"加载中"有个尽头 */
  const [voiceProgress, setVoiceProgress] = useState<{ n: number; total: number } | null>(null)
  const [paused, setPaused] = useState(false)
  const [comboFx, setComboFx] = useState<{ n: number; key: number } | null>(null)
  // 怪兽图鉴：训练中彩蛋答对触发捕获，结算页保底捕获；本节捕获列表用于开箱
  const [eggCaptureFx, setEggCaptureFx] = useState<{ key: number } | null>(null)
  const [capturedThisSession, setCapturedThisSession] = useState<CaptureResult[]>([])
  // 皮肤池联动：按世界分组的已捕获储备怪 id，传给 Stage 扩展轮换池
  const [capturedByWorld, setCapturedByWorld] = useState<Record<World, string[]>>(() => emptyByWorld<string[]>(() => []))
  // 选“随机皮肤”时，本节临时挑定的皮肤（每节只解析一次，避免每次渲染重掷）
  const [randomSkinId, setRandomSkinId] = useState<string | null>(null)
  // 视标自适应：一轮结束时判一次，结算页两个分支都据此渲染告知卡
  const [optoDecision, setOptoDecision] = useState<AdjustDecision>({ action: 'none' })
  const [bossReport, setBossReport] = useState<BossSnapshot | null>(null)
  const [companionReport, setCompanionReport] = useState<{
    pet: CompanionPetDef; xp: GrantXpResult; hatId?: string; faceId?: string; bodyId?: string; auraId?: string
  } | null>(null)
  const [activeComp, setActiveComp] = useState<ActiveCompanionState | null>(null)
  const [petReaction, setPetReaction] = useState<PetReaction>({ kind: 'idle', key: 0 })

  const t = useT()
  const pxPerMm = readPxPerMm()
  const flipMs = readFlipMs()
  // 计时器只认「这一节是否在跑」：preparing→showing 翻一次、到点 finished 翻一次。
  // 中间 showing↔transitioning 来回切多少次都不影响它，interval 因此不被重建。
  const running = session.phase === 'showing' || session.phase === 'transitioning'
  const eyeLabel = session.eye === 'left' ? t('train.eyeLeft') : t('train.eyeRight')
  const sessionRef = useRef(session)
  const voskRef = useRef<VoskController | null>(null)
  const savedRef = useRef(false)
  /**
   * 本轮训练的日期，在**左眼节开始时**算一次，左右两节与打卡全都用它。
   *
   * 原实现 saveSession / doCheckIn 各自现算 toDateStr(new Date())，一轮跨零点时左眼节
   * 落到昨天、右眼节落到今天，correctToday 只剩右眼那一节（3 分钟档大概率 20-40 个，
   * 而门槛是整次的 30）。加门槛后这会让整轮判 below-goal，而昨天同样没写打卡行
   * （doCheckIn 从未在零点前被调用）→ **两天都没打卡、连续天数直接断**，孩子却真练满了 6 分钟。
   * 代价（可接受）：23:50 开始的一轮整体记到前一天。
   */
  const roundDateRef = useRef(toDateStr(new Date()))
  const sizeMmRef = useRef(1)
  /** 上一跳的墙钟时刻（ms）；计时按它与 Date.now() 的差推进，见 ./timer */
  const lastTickRef = useRef(0)
  const seqRef = useRef(0)
  const targetShownAtRef = useRef(0)
  const sumReactionRef = useRef(0)
  const reactionCountRef = useRef(0)
  const maxComboRef = useRef(0)
  const effectiveSkinIdRef = useRef('plain')
  const pausedRef = useRef(false)
  const voiceOnRef = useRef(voiceOn)
  // beginSession 是普通函数，闭包里的 voskStatus 可能是旧值，用 ref 读当下真值
  const voskStatusRef = useRef<VoiceStatus>('idle')
  const mountedRef = useRef(true)
  const handleAnswerRef = useRef<(d: Direction) => void>(() => {})
  const petTimerRef = useRef<number | null>(null)

  useEffect(() => { sessionRef.current = session }, [session])
  useEffect(() => { setMuted(muted) }, [muted])
  useEffect(() => {
    voiceOnRef.current = voiceOn
  }, [voiceOn])

  useEffect(() => { pausedRef.current = paused }, [paused])
  useEffect(() => { voskStatusRef.current = voskStatus }, [voskStatus])

  // “随机皮肤”：本节只解析一次（挑一个已解锁的游戏皮肤），需等累计分加载完
  useEffect(() => {
    if (getSkinId() === RANDOM_SKIN_ID && totalPoints !== null && randomSkinId === null) {
      setRandomSkinId(pickRandomSkin(totalPoints, Math.random()))
    }
  }, [totalPoints, randomSkinId])

  // 彩蛋捕获角标 1.2s 自动消失（不阻断翻拍节奏）
  useEffect(() => {
    if (!eggCaptureFx) return
    const id = window.setTimeout(() => setEggCaptureFx(null), 1200)
    return () => window.clearTimeout(id)
  }, [eggCaptureFx])

  // 读已捕获储备怪（用于皮肤池联动）；进训练页一次即可
  useEffect(() => {
    void getOwnedReserveIdsByWorld().then(setCapturedByWorld)
  }, [])

  // 计时：细步长 + **真实墙钟差**推进。
  // ⚠️ deps 里只能有 running（一节里只翻两次），**绝不能放 session.phase**——每答一题
  // phase 都在 showing↔transitioning 之间切两次，effect 跟着重建 interval，攒着的余量
  // 全丢。而翻拍过渡 600/900ms、答得快时答题也不到 1s，两段各自都凑不满一格 →
  // 倒计时直接冻住。lastTickRef 在 effect 挂载时设一次，之后只被 interval 自己推进。
  useEffect(() => {
    if (paused || !running) return
    lastTickRef.current = Date.now()
    const id = window.setInterval(() => {
      const now = Date.now()
      const deltaSec = tickDeltaSec(now, lastTickRef.current)
      lastTickRef.current = now
      setSession((s) => tick(s, deltaSec))
    }, TICK_MS)
    return () => window.clearInterval(id)
  }, [running, paused])

  // 节结束：落库一次（savedRef 防重复），并播结算音
  useEffect(() => {
    if (session.phase !== 'finished' || savedRef.current) return
    savedRef.current = true
    playSfx('finish')
    recordQuestSignal(roundDateRef.current, {
      maxCombo: maxComboRef.current,
      skinUsed: effectiveSkinIdRef.current,
    })
    void saveSession({
      date: roundDateRef.current,
      startedAtMs: Date.now() - session.elapsedSec * 1000,
      eye: session.eye,
      answered: session.answered,
      correct: session.correct,
      flips: session.flips,
      elapsedSec: session.elapsedSec,
      acuity: acuityFromHeightMm(sizeMmRef.current),
      avgReactionMs: reactionCountRef.current ? Math.round(sumReactionRef.current / reactionCountRef.current) : 0,
    })
  }, [session.phase, session.eye, session.answered, session.correct, session.flips, session.elapsedSec])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      voskRef.current?.stop()
      voskRef.current = null
      if (petTimerRef.current !== null) window.clearTimeout(petTimerRef.current)
    }
  }, [])

  // 记录每个视标出现的时刻，用于算"看清→答对"的反应时间（调节速度的直接指标）
  useEffect(() => {
    if (session.phase === 'showing') targetShownAtRef.current = Date.now()
  }, [session.phase, session.target, session.flips])

  // 读累计积分用于皮肤解锁判定 + 当前出战搭档（伴随动画）
  useEffect(() => {
    const today = toDateStr(new Date())
    void getHomeStats(today).then((s) => setTotalPoints(s.totalPoints))
    void getActiveCompanion(today).then(setActiveComp)
  }, [])

  // 进入准备阶段后自动开始（留 1.5s 遮眼时间），免去再点一次"开始"
  useEffect(() => {
    if (session.phase !== 'preparing') return
    const t = window.setTimeout(() => beginSession(), 1500)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.phase])

  function handleAnswer(dir: Direction) {
    const s = sessionRef.current
    if (pausedRef.current) return
    if (s.phase !== 'showing' || s.target === null) return
    const right = dir === s.target
    if (right && targetShownAtRef.current) {
      sumReactionRef.current += Date.now() - targetShownAtRef.current
      reactionCountRef.current += 1
    }
    playSfx(s.isEgg && right ? 'egg' : right ? 'correct' : 'wrong')
    seqRef.current += 1
    let reactKind: PetReaction['kind'] = 'wrong'
    if (right) {
      const nextStreak = s.correctStreak + 1
      if (nextStreak > maxComboRef.current) maxComboRef.current = nextStreak
      if (nextStreak >= 3) setComboFx({ n: nextStreak, key: seqRef.current })
      reactKind = (s.isEgg || nextStreak >= 3) ? 'combo' : 'correct'
    }
    setPetReaction({ kind: reactKind, key: seqRef.current })
    if (petTimerRef.current !== null) window.clearTimeout(petTimerRef.current)
    petTimerRef.current = window.setTimeout(() => {
      setPetReaction((cur) => ({ kind: 'idle', key: cur.key }))
    }, 950)
    setLastAnswer({ dir, correct: right, seq: seqRef.current })
    setSession(answer(s, dir))
    // 彩蛋答对触发捕获：触发瞬间抽定并落库，正式揭晓在结算页开箱区。
    // 不阻断翻拍节奏——只飘一个不阻断的小角标。
    if (s.isEgg && right) {
      const todayStr = toDateStr(new Date())
      const now = Date.now()
      void captureMonster('egg', todayStr, now).then((r) => {
        if (!r) return
        setCapturedThisSession((arr) => [...arr, r])
        setEggCaptureFx({ key: seqRef.current })
        // 储备怪（rarity !== common）加入对应世界的轮换池。
        // ⚠️ 闪光不进轮换池：这里用的是本体 def.id，闪光那一行只存在于图鉴。
        if (!r.shiny && r.def.rarity !== 'common') {
          setCapturedByWorld((prev) => ({ ...prev, [r.def.world]: [...prev[r.def.world], r.def.id] }))
        }
      })
    }
    window.setTimeout(() => {
      playSfx('flip')
      setSession((cur) =>
        cur.phase === 'transitioning'
          ? advance(cur, pickDirection(cur.target, Math.random()))
          : cur,
      )
    }, flipMs)
  }
  handleAnswerRef.current = handleAnswer

  // 键盘作答：方向键最直观；1-4 / asdf / jkl; 按屏幕按钮顺序(上下左右)映射，方便单手/无语音时用。
  // 若将来出现数字视标，同样把 1-9 对到对应选项即可。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && /^(input|textarea|select)$/i.test(t.tagName)) return
      const dir = dirForKey(e.key)
      if (!dir) return
      e.preventDefault()
      handleAnswerRef.current(dir)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /**
   * 起语音。**训练本身从不等它**——视标立刻出、触控/键盘随时能答，语音只是加成。
   *
   * @param force 用户点了「重试语音」：清掉崩溃降级状态，这一次照常加载。
   */
  function startVoice(force: boolean) {
    if (voskRef.current) {
      setVoskStatus('ready')
      return
    }
    // 加载中就别再发起了：voskRef 只在加载**成功后**才有值，光看它挡不住"模型还在下
    // 就换眼"这个窗口。startVosk 本身已单例化（见 speech/vosk-single.ts，那才是根治），
    // 这里是第二道：避免把 voskStatus 又打回 'loading' 让提示文案来回跳。
    if (voskStatusRef.current === 'loading') return
    if (!voiceOnRef.current && !force) {
      setVoskStatus('off')
      return
    }
    if (force) resetVoiceGuard()
    // 崩溃自愈闸门：上次若是在加载模型途中被系统杀掉（白屏），这次不自动加载，
    // 只在提示旁留一个「重试语音」。孩子照样能练，不会卡在"进去就白屏"的死循环里。
    const gate = readVoiceGate()
    if (gate !== 'start') {
      setVoskStatus(gate === 'off' ? 'off' : 'guarded')
      return
    }
    noteLoadStart() // 面包屑：进程若在下面这段里被杀，下次启动就能认出来
    setVoiceProgress(null)
    setVoskStatus('loading')
    startVosk({
      modelUrl: VOSK_MODEL_URL,
      grammar: VOSK_GRAMMAR,
      onResult: (text) => {
        if (!voiceOnRef.current) return
        const parsed = parseAnswer(text)
        if (parsed?.kind === 'direction') handleAnswer(parsed.value)
      },
      onProgress: (n, total) => setVoiceProgress({ n, total }),
    })
      .then((c) => {
        noteLoadSettled(true)
        if (!mountedRef.current) {
          c.stop()
          return
        }
        if (!voiceOnRef.current) {
          c.stop()
          setVoskStatus('off')
          return
        }
        voskRef.current = c
        setVoskStatus('ready')
      })
      .catch(() => {
        noteLoadSettled(false)
        if (!mountedRef.current) return
        setVoskStatus('failed') // 语音起不来不阻塞，触控兜底仍可用
      })
  }

  function toggleVoice() {
    if (voiceOn) {
      setVoiceOn(false)
      voiceOnRef.current = false
      writeVoiceEnabled(false)
      voskRef.current?.stop()
      voskRef.current = null
      setVoskStatus('off')
    } else {
      setVoiceOn(true)
      voiceOnRef.current = true
      writeVoiceEnabled(true)
      if (running) startVoice(false)
    }
  }

  function triggerPetReset() {
    if (petTimerRef.current !== null) {
      window.clearTimeout(petTimerRef.current)
      petTimerRef.current = null
    }
    setPetReaction({ kind: 'idle', key: 0 })
  }

  function beginSession() {
    // 立即出视标（触控就能玩），vosk 后台异步加载——不让用户干等 42MB 模型
    savedRef.current = false
    setComboFx(null)
    triggerPetReset()
    // 左眼节 = 一轮的开始：此刻定下本轮日期（换右眼时不刷新，否则又会跨零点裂成两天）
    if (sessionRef.current.eye === 'left') roundDateRef.current = toDateStr(new Date())
    sumReactionRef.current = 0
    reactionCountRef.current = 0
    setPaused(false)
    setSession((s) => start(s, pickDirection(null, Math.random())))
    startVoice(false)
  }

  async function nextEyeOrFinish() {
    if (session.eye === 'left') {
      savedRef.current = false
      setComboFx(null)
      triggerPetReset()
      setSession(createSession('right', readDurationSec()))
      return
    }
    const result = await doCheckIn(roundDateRef.current, session.durationSec)

    // 周 Boss 战报在 syncBadges 之前结算，以便刚击败 Boss 时顺便解锁第二季 Boss 勋章
    const bossSnap = await getBossSnapshot(roundDateRef.current, Date.now())
    setBossReport(bossSnap)

    // 勋章必须在分流**之前**判定：它衡量的是 sessions 的跨天累计成果，
    // 与"今天算不算完成"无关。挪到分流之后 = 不达标日的勋章被推迟到下次打卡，
    // unlockedAt 从此失真（CLAUDE.md：勋章/怪兽取最早，首次达成时刻才是正确语义）。
    const unlocked = await syncBadges(Date.now())
    setNewBadges(unlocked)

    // 视标自适应：一轮结束后判一次。⚠️ 放在这里而不是 checked-in 分支里——
    // 不达标的日子照样有有效训练数据，判据不看打卡（spec §4.1）。
    const rows = await db.sessions.toArray()
    const decision = decideOptotypeAdjust(rows, readSizeMm(), readLastAdjust(), roundDateRef.current)
    if (decision.action !== 'none' && readAutoEnabled()) {
      applyOptotypeDecision(decision, roundDateRef.current)
    }
    setOptoDecision(decision)

    if (result.outcome === 'below-goal') {
      // 今天答对太少 = 今天不算完成：不打卡、不加分、不发保底怪、不算皮肤解锁、
      // 不放完成音（'finish' 在节结束时已经响过了）。只有勋章/Boss击败可响。
      setNewSkins([])
      if (bossSnap.justDefeated) playSfx('shiny')
      else if (unlocked.length > 0) playSfx('badge')
      setCheckin(result)
      return
    }

    // 保底捕获：当天首次完成训练打卡时必得 1 只新怪兽；同时喂当前搭档 +30 XP
    let dailyCaptured: CaptureResult | null = null
    let compCrowned = false
    if (result.outcome === 'checked-in') {
      dailyCaptured = await captureDailyOnCheckin(false, roundDateRef.current, Date.now())
      if (dailyCaptured) {
        const d = dailyCaptured
        setCapturedThisSession((arr) => [...arr, d])
        if (!d.shiny && d.def.rarity !== 'common') {
          setCapturedByWorld((prev) => ({ ...prev, [d.def.world]: [...prev[d.def.world], d.def.id] }))
        }
      }
      const compId = await resolveActiveCompanionId()
      const xpRes = await grantCompanionXp(compId, XP_ON_CHECKIN, Date.now())
      if (xpRes) {
        const eq = readEquip()
        setCompanionReport({
          pet: getCompanionPet(compId) ?? COMPANION_PETS[0],
          xp: xpRes,
          hatId: eq.hat,
          faceId: eq.face,
          bodyId: eq.body,
          auraId: eq.aura,
        })
        compCrowned = xpRes.justCrowned
        if (compCrowned) {
          const extra = await syncBadges(Date.now())
          if (extra.length > 0) setNewBadges((prev) => [...prev, ...extra])
        }
        // 本轮刚喂了 XP：同步刷新当前搭档快照，避免同屏等级/进化阶段落后一轮
        setActiveComp(await getActiveCompanion(roundDateRef.current))
      }
    }
    const prevPoints = result.outcome === 'already' ? result.totalPoints : result.totalPoints - result.dailyPoints
    const skins = newlyUnlockedSkins(prevPoints, result.totalPoints)
    // 任何"额外收获"都用 badge/shiny 音效，纯打卡用 checkin
    playSfx(bossSnap.justDefeated || compCrowned ? 'shiny' : unlocked.length > 0 || skins.length > 0 || dailyCaptured ? 'badge' : 'checkin')
    setNewSkins(skins)
    setCheckin(result)
  }

  /**
   * 「再练一轮」：不达标后就地重来。
   *
   * 刻意**不用** `key` 让组件重挂载——卸载会跑 `voskRef.current?.stop()`，
   * 而 vosk-single 的 stop() 清空单例，重挂载就要重拉 3 个模型分片、拼 60MB Blob、
   * 让 worker 重新解压模型。那正是 commit 89743b6「iPad 换眼时白屏退出——vosk 模型
   * 并发加载把内存打爆」修过的路径。组件不卸载还顺带让语音一直在线，点完立刻能练。
   *
   * 代价是所有跨轮次状态都得手工复位，漏一个的后果都很隐蔽：
   *  - savedRef 不复位 → 新一轮的 session 根本不落库（finished effect 直接 return）
   *  - sumReactionRef/reactionCountRef 不复位 → 上一轮的反应样本混进 avgReactionMs，污染周报趋势
   *  - checkin 不复位 → 一进 finished 就被结算页抢先渲染成旧结果
   *  - capturedThisSession 不复位 → 上一轮的怪兽会在新一轮结算页再开箱一次
   * 这份清单由 src/training/goal-gate.test.ts 逐条锚定。
   *
   * 刻意**不**复位的：capturedByWorld（已拥有的储备怪，跨轮有效）、randomSkinId
   * （本次进页已挑定的皮肤，重掷会与 totalPoints 加载竞态）、totalPoints（只读缓存）、
   * muted / voskStatus / voskRef（语音与静音跨轮保持）。
   */
  function restartRound() {
    savedRef.current = false
    seqRef.current = 0
    targetShownAtRef.current = 0
    sumReactionRef.current = 0
    reactionCountRef.current = 0
    maxComboRef.current = 0
    setCheckin(null)
    setNewBadges([])
    setNewSkins([])
    setCapturedThisSession([])
    setLastAnswer(null)
    setComboFx(null)
    setEggCaptureFx(null)
    setPaused(false)
    setOptoDecision({ action: 'none' })
    setBossReport(null)
    setCompanionReport(null)
    // 新一轮重新定日期（上一轮可能是零点前开始的）
    roundDateRef.current = toDateStr(new Date())
    setSession(createSession('left', readDurationSec()))
  }

  if (pxPerMm === null) {
    return (
      <div style={{ maxWidth: 420, margin: '0 auto', padding: '48px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 46 }}>📐</div>
        <h2 style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>{t('train.calibFirst')}</h2>
        <p style={{ color: 'var(--muted)', marginTop: 8, lineHeight: 1.6 }}>
          {t('train.calibFirstBody')}
        </p>
      </div>
    )
  }

  // 不达标结算页。插在 if (checkin) 之前，靠 outcome 分流（同一个 state，天然互斥）。
  if (checkin && checkin.outcome === 'below-goal') {
    const need = shortfall(checkin.correctToday, checkin.goal)
    const pct = checkin.goal > 0 ? Math.min(1, checkin.correctToday / checkin.goal) : 1
    return (
      <div style={{ maxWidth: 420, margin: '0 auto', padding: '40px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 54 }}>😅</div>
        <h2 style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{t('goal.title')}</h2>
        <div className="fq-card" style={{ marginTop: 18 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--violet)', fontVariantNumeric: 'tabular-nums' }}>
            {t('goal.progress', { n: checkin.correctToday, goal: checkin.goal })}
          </div>
          <div className="fq-bar" style={{ marginTop: 10 }}><i style={{ width: `${pct * 100}%` }} /></div>
          <p style={{ fontSize: 14, fontWeight: 700, marginTop: 12 }}>{t('goal.short', { n: need })}</p>
        </div>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 12, lineHeight: 1.6 }}>{t('goal.why')}</p>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6 }}>{t('goal.noCheckin')}</p>
        {checkin.streak > 0 && (
          <p style={{ fontSize: 13, color: 'var(--coral)', fontWeight: 700, marginTop: 8 }}>
            {t('goal.streakWarn', { n: checkin.streak })}
          </p>
        )}
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>{t('goal.kept')}</p>
        {newBadges.length > 0 && (
          <div className="fq-card" style={{ marginTop: 14 }}>
            <p style={{ fontSize: 13, fontWeight: 700 }}>{t('goal.badgeStill')}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
              {newBadges.map((b) => (
                <span key={b.id} className="fq-chip">{b.emoji} {t(`badge.${b.id}`)}</span>
              ))}
            </div>
          </div>
        )}
        {/* 彩蛋怪在答对 5 连的瞬间就已落库（与打卡无关），是真实收获，藏起来反而奇怪 */}
        {capturedThisSession.length > 0 && (
          <div className="fq-card" style={{ marginTop: 14 }}>
            <p style={{ fontWeight: 700, marginBottom: 12 }}>{t('dex.openBox')}</p>
            <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
              {capturedThisSession.map((r, i) => (
                <CapturedMonsterReveal key={`${r.def.id}-${r.shiny}-${i}`} def={r.def} shiny={r.shiny} delayMs={i * 500} />
              ))}
            </div>
          </div>
        )}
        <BossReportCard snap={bossReport} />
        <OptotypeAdjustCard decision={optoDecision} dateStr={roundDateRef.current} />
        <button className="fq-cta coral" style={{ width: '100%', marginTop: 16 }} onClick={restartRound}>
          {t('goal.retry')}
        </button>
        <button className="fq-btn" style={{ width: '100%', marginTop: 10 }} onClick={onHome}>
          {t('goal.later')}
        </button>
      </div>
    )
  }

  if (checkin) {
    return (
      <div style={{ maxWidth: 420, margin: '0 auto', padding: '40px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 54 }}>{checkin.outcome === 'already' ? '✓' : '🎉'}</div>
        <h2 style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
          {checkin.outcome === 'already' ? t('train.checkedAlready') : t('train.checkedSuccess')}
        </h2>
        <div
          className="fq-card"
          style={{ marginTop: 18, background: 'linear-gradient(135deg,#ff8a5b,#ff5c86)', border: 'none', color: '#fff', boxShadow: 'var(--shadow-coral)' }}
        >
          <div style={{ fontSize: 22, fontWeight: 800 }}>{t('train.streakDays', { n: checkin.streak })}</div>
          {checkin.outcome !== 'already' && <div style={{ fontSize: 14, marginTop: 8, opacity: 0.95 }}>{t('train.todayPoints', { n: checkin.dailyPoints })}</div>}
          <div style={{ fontSize: 14, marginTop: 6, opacity: 0.95 }}>{t('train.totalPoints', { n: checkin.totalPoints })}</div>
        </div>
        {newBadges.length > 0 && (
          <div className="fq-card" style={{ marginTop: 14 }}>
            <p style={{ fontWeight: 700, marginBottom: 12 }}>{t('train.newBadge')}</p>
            <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
              {newBadges.map((b) => (
                <div key={b.id} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 34 }}>{b.emoji}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{t(`badge.${b.id}`)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {newSkins.length > 0 && (
          <div className="fq-card" style={{ marginTop: 14 }}>
            <p style={{ fontWeight: 700, marginBottom: 12 }}>{t('train.newSkin')}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              {newSkins.map((s) => (
                <span key={s.id} className="fq-chip" style={{ background: '#fff9e6', color: '#b8860b', border: '1.5px solid var(--lemon)' }}>
                  {t(`skin.${s.id}`)}
                </span>
              ))}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>{t('train.trySkinHint')}</p>
          </div>
        )}
        {/* 怪兽图鉴开箱区：本节捕获（彩蛋 + 保底）逐只翻牌揭晓，配音效 */}
        {capturedThisSession.length > 0 && (
          <div className="fq-card" style={{ marginTop: 14 }}>
            <p style={{ fontWeight: 700, marginBottom: 12 }}>{t('dex.openBox')}</p>
            <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
              {capturedThisSession.map((r, i) => (
                <CapturedMonsterReveal key={`${r.def.id}-${r.shiny}-${i}`} def={r.def} shiny={r.shiny} delayMs={i * 500} />
              ))}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 12 }}>{t('dex.empty')}</p>
          </div>
        )}
        <BossReportCard snap={bossReport} />
        <CompanionReportCard report={companionReport} />
        <OptotypeAdjustCard decision={optoDecision} dateStr={roundDateRef.current} />
        <button className="fq-cta" style={{ width: '100%', marginTop: 18 }} onClick={onHome}>
          {t('challenge.back')}
        </button>
      </div>
    )
  }

  const sizeMm = readSizeMm()
  sizeMmRef.current = sizeMm
  // “随机”存储值先解析成本节挑定的皮肤（未解析完时暂用 plain，加载极快）
  const storedSkinId = getSkinId()
  const skinId = storedSkinId === RANDOM_SKIN_ID ? (randomSkinId ?? 'plain') : storedSkinId
  const heightPx = sizeMm * pxPerMm
  const progress = Math.min(1, session.elapsedSec / session.durationSec)
  // 生效皮肤：选中的若未解锁（如手改存储）则回退朴素；加载中(null)信任存储值避免闪烁
  const effectiveSkinId =
    totalPoints === null || isSkinUnlocked(skinId, totalPoints) ? skinId : 'plain'
  effectiveSkinIdRef.current = effectiveSkinId
  const CurrentSkin = getSkin(effectiveSkinId)

  if (session.phase === 'preparing') {
    return (
      <div
        style={{
          maxWidth: 420,
          margin: '0 auto',
          padding: '40px 20px',
          textAlign: 'center',
          minHeight: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        {activeComp ? (
          <div style={{ margin: '0 auto 6px' }}>
            <CompanionAvatar
              pet={activeComp.pet}
              hatId={activeComp.equip.hat}
              faceId={activeComp.equip.face}
              bodyId={activeComp.equip.body}
              auraId={activeComp.equip.aura}
              level={activeComp.progress.level}
              size={92}
            />
          </div>
        ) : (
          <div style={{ fontSize: 56 }}>👁️</div>
        )}
        <h2 style={{ fontSize: 24, fontWeight: 800, marginTop: 10 }}>{t('train.ready')}</h2>
        <div
          className="fq-card"
          style={{ marginTop: 18, background: 'linear-gradient(135deg, #7c6cf0, #8b6cff)', border: 'none', color: '#fff', boxShadow: 'var(--shadow)' }}
        >
          <div style={{ fontSize: 19, fontWeight: 800 }}>{eyeLabel}</div>
          <p style={{ fontSize: 13, opacity: 0.92, marginTop: 8, lineHeight: 1.6 }}>{t('train.prepHint')}</p>
        </div>
        <p style={{ fontSize: 15, color: 'var(--violet)', fontWeight: 800, marginTop: 22 }}>{t('train.getReady')}</p>
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>{t('train.configHint')}</p>
      </div>
    )
  }

  if (session.phase === 'finished') {
    return (
      <div style={{ maxWidth: 420, margin: '0 auto', padding: '40px 20px', textAlign: 'center' }}>
        {activeComp ? (
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
            <TrainingCompanionBuddy
              pet={activeComp.pet}
              equip={activeComp.equip}
              reaction={{ kind: 'combo', key: 1 }}
              level={activeComp.progress.level}
              size={90}
            />
          </div>
        ) : (
          <div style={{ fontSize: 50 }}>🎊</div>
        )}
        <h2 style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
          {t('train.sessionDone', { eye: session.eye === 'left' ? t('train.eyeLeftShort') : t('train.eyeRightShort') })}
        </h2>
        <div className="fq-card" style={{ marginTop: 18, display: 'flex', justifyContent: 'space-around' }}>
          <div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--violet)' }}>{session.correct}/{session.answered}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{t('train.correctLabel')}</div>
          </div>
          <div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--violet)' }}>{Math.round(accuracy(session) * 100)}%</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{t('stats.accuracy')}</div>
          </div>
          <div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--violet)' }}>
              {reactionCountRef.current ? (sumReactionRef.current / reactionCountRef.current / 1000).toFixed(1) : '—'}
              <span style={{ fontSize: 14 }}>s</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{t('stats.avgReaction')}</div>
          </div>
        </div>
        <button className="fq-cta coral" style={{ width: '100%', marginTop: 16 }} onClick={nextEyeOrFinish}>
          {session.eye === 'left' ? t('train.nextEye') : t('train.finishRound')}
        </button>
      </div>
    )
  }

  const voskHint =
    voskStatus === 'loading'
      ? (voiceProgress
          ? t('train.voiceLoadingPart', { n: voiceProgress.n, total: voiceProgress.total })
          : t('train.voiceLoading'))
    : voskStatus === 'ready' ? t('train.voiceReady')
    : voskStatus === 'failed' ? t('train.voiceFailed')
    : voskStatus === 'guarded' ? t('train.voiceCrashGuard')
    : voskStatus === 'off' ? t('train.voiceDisabled')
    : t('train.voiceButtons')
  // 「重试语音」只在起不来时出现。**'off' 态刻意不给按钮**：那是家长在设置里关的，
  // 在孩子面前摆一个一键打开等于把家长的决定架空（与结算页不给"撤回视标"同一条理由）。
  const canRetryVoice = voskStatus === 'failed' || voskStatus === 'guarded'

  // elapsedSec 现在是按墙钟差累加的小数秒，显示前向上取整：开局满打满算显示总时长，
  // 走完才归 0:00（用 floor 会开局就少 1 秒）
  const remainSec = Math.ceil(Math.max(0, session.durationSec - session.elapsedSec))
  const mmss = `${Math.floor(remainSec / 60)}:${String(remainSec % 60).padStart(2, '0')}`

  return (
    <div className="fzp-train">
      {/* 手机横屏才显示（纯 CSS 媒体查询控制）：竖屏方向盘更大、单手可达 */}
      <div className="fzp-rotate-hint">{t('train.rotateHint')}</div>
      {/* 屏幕矮到布局预算兜不住时明确提示——视标绝不缩小（那等于偷偷改训练强度） */}
      <div className="fzp-tiny-warn">{t('train.screenTooSmall')}</div>
      <div className="fzp-train-top">
        <span className="fq-chip">{eyeLabel}</span>
        <div className="fq-bar" style={{ flex: 1 }}>
          <i style={{ width: `${progress * 100}%` }} />
        </div>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: 'var(--violet)', fontSize: 15, minWidth: 40, textAlign: 'right' }}>{mmss}</span>
        <button className="fq-btn" style={{ padding: '7px 10px' }} onClick={() => setPaused(true)} aria-label={t('train.pause')}>⏸️</button>
        <button
          className="fq-btn"
          style={{ padding: '7px 10px', opacity: voiceOn ? 1 : 0.45, textDecoration: voiceOn ? 'none' : 'line-through' }}
          onClick={toggleVoice}
          aria-label={voiceOn ? t('train.voiceOff') : t('train.voiceOn')}
          aria-pressed={voiceOn}
          title={voiceOn ? t('train.voiceOff') : t('train.voiceOn')}
        >
          🎤
        </button>
        <button className="fq-btn" style={{ padding: '7px 10px' }} onClick={() => setMutedState((m) => !m)}>
          {muted ? '🔇' : '🔊'}
        </button>
      </div>

      <div className="fzp-stage">
        <CurrentSkin.Stage
          target={session.target}
          heightPx={heightPx}
          phase={session.phase === 'transitioning' ? 'transitioning' : 'showing'}
          lastAnswer={lastAnswer}
          isEgg={session.isEgg}
          capturedReserveIds={isWorld(effectiveSkinId) ? capturedByWorld[effectiveSkinId] : []}
        />
        {comboFx && (
          <div
            key={comboFx.key}
            style={{ position: 'absolute', top: '12%', left: '50%', fontSize: 28, fontWeight: 800, color: '#ff5c7a', textShadow: '0 2px 8px rgba(0,0,0,0.3)', animation: 'fzpCombo 0.9s ease-out forwards', pointerEvents: 'none', zIndex: 6, whiteSpace: 'nowrap' }}
          >
            {t('train.combo', { n: comboFx.n })}
          </div>
        )}
        {/* 彩蛋捕获角标：不阻断翻拍节奏，仅飘一个「📖 新怪兽！」提示 */}
        {eggCaptureFx && (
          <div
            key={`egg-${eggCaptureFx.key}`}
            className="fzp-dex-toast"
            style={{
              position: 'absolute',
              top: 16,
              right: 16,
              fontSize: 14,
              fontWeight: 800,
              color: '#fff',
              background: 'linear-gradient(135deg, var(--violet), var(--coral))',
              padding: '8px 14px',
              borderRadius: 99,
              boxShadow: 'var(--shadow)',
              animation: 'fzpDexToast 1.2s ease-out forwards',
              pointerEvents: 'none',
              zIndex: 6,
              whiteSpace: 'nowrap',
            }}
          >
            {t('dex.newCapture')}
          </div>
        )}
        {session.phase === 'transitioning' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              // 柔和的糖果渐变光晕，融进画面、轻推背景，而非不透明糊屏
              background: 'radial-gradient(circle at 50% 46%, rgba(108,75,240,0.13), rgba(255,138,138,0.05) 46%, transparent 72%)',
              backdropFilter: 'blur(2.5px)',
            }}
          >
            <div style={{ textAlign: 'center', animation: 'fzpGuideIn 0.35s cubic-bezier(0.2,0.8,0.2,1) both' }}>
              <div
                className="fzp-flip-icon"
                style={{ fontSize: 68, animation: `fzpFlip3d ${flipMs}ms ease-in-out infinite`, filter: 'drop-shadow(0 4px 10px rgba(108,75,240,0.28))' }}
              >
                🔄
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--violet)', marginTop: 8, letterSpacing: 1, textShadow: '0 1px 6px rgba(255,255,255,0.85)' }}>
                {t('train.flip')}
              </div>
              <div style={{ width: 168, height: 7, background: 'rgba(108,75,240,0.15)', borderRadius: 99, margin: '16px auto 0', overflow: 'hidden' }}>
                <div style={{ height: '100%', background: 'linear-gradient(90deg, var(--violet), var(--coral))', borderRadius: 99, animation: `fzpFlipBar ${flipMs}ms linear forwards` }} />
              </div>
            </div>
          </div>
        )}
        {activeComp && (
          <div className="fzp-train-buddy-compact" aria-hidden>
            <TrainingCompanionBuddy
              pet={activeComp.pet}
              equip={activeComp.equip}
              reaction={petReaction}
              level={activeComp.progress.level}
              size={62}
              compact
            />
          </div>
        )}
      </div>

      {/* 宽屏：语音提示在方向盘左侧，右列放动态陪练伙伴。手机窄屏：CSS 把提示移到上方并隐藏右列 */}
      <div className="fzp-answer">
        <span className="fzp-voice-hint">
          {/* 提示文字单独成块，重试按钮才稳稳落在下一行；两者都吃 .fzp-voice-hint 的
              text-align（宽屏靠右、窄屏居中），不用为两种布局各写一套 */}
          <span style={{ display: 'block' }}>{voskHint}</span>
          {canRetryVoice && (
            <button
              onClick={() => startVoice(true)}
              style={{
                display: 'inline-block', marginTop: 4, padding: '3px 10px', borderRadius: 99,
                border: '1px solid var(--line)', background: 'transparent',
                color: 'var(--violet)', fontSize: 12, fontWeight: 700, cursor: 'pointer',
              }}
            >
              {t('train.voiceRetry')}
            </button>
          )}
        </span>
        {/* 上下左右按方位摆，与视标 E 朝向一一对应，"朝哪开点哪" */}
        <div className="fq-dpad">
          {DPAD.map(({ dir, col, row }) => (
            <button
              key={dir}
              className="fq-dpad-btn"
              aria-label={t(`direction.${dir}`)}
              onClick={() => handleAnswer(dir)}
              style={{ gridColumn: col, gridRow: row }}
            >
              {ARROW[dir]}
            </button>
          ))}
          <div className="fq-dpad-hub" style={{ gridColumn: 2, gridRow: 2 }}><i /></div>
        </div>
        {activeComp ? (
          <div className="fzp-train-buddy-wide" aria-hidden>
            <TrainingCompanionBuddy
              pet={activeComp.pet}
              equip={activeComp.equip}
              reaction={petReaction}
              level={activeComp.progress.level}
              size={98}
            />
          </div>
        ) : (
          <span className="fzp-answer-spacer" aria-hidden />
        )}
      </div>

      {paused && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 10, background: 'rgba(51,40,90,0.72)', backdropFilter: 'blur(6px)', display: 'grid', placeItems: 'center', padding: 20 }}>
          <div className="fq-card fq-rise" style={{ textAlign: 'center', maxWidth: 300 }}>
            <div style={{ fontSize: 52 }}>⏸️</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 6 }}>{t('train.paused')}</div>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 6 }}>{t('train.pausedRemain', { t: mmss })}</p>
            <button className="fq-cta" style={{ width: '100%', marginTop: 14 }} onClick={() => setPaused(false)}>{t('train.resume')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** 稀有度 → 边框色（普通银灰、稀有紫、史诗金） */
const RARITY_BORDER: Record<Rarity, string> = {
  common: '#c7c0db',
  rare: '#7c6cf0',
  epic: '#ffb400',
}

/** 把决策写进 localStorage：视标值 + 一条审计记录。开关关闭时由「应用」按钮调同一个函数 */
function applyOptotypeDecision(d: Exclude<AdjustDecision, { action: 'none' }>, dateStr: string): void {
  lsSet(LS_SIZE, String(d.to))
  writeLastAdjust({
    from: d.from, to: d.to, atDate: dateStr, kind: d.action,
    baselineReactionMs: d.action === 'tighten' ? d.baselineReactionMs : 0,
  })
}

/**
 * 视标自适应的结算页告知。
 *
 * ⚠️ 这里**只告知或提供「应用」，绝不提供「撤回」**。结算页主要是孩子在看，撤回按钮
 * 摆在这儿等于给她一条每天一按、把训练调回容易的通道。方向不对称是安全的关键：
 * 「应用」只会让训练变难，孩子不会去按；撤回只会让训练变容易，所以只在设置页家长区。
 */
function OptotypeAdjustCard({ decision, dateStr }: { decision: AdjustDecision; dateStr: string }) {
  const t = useT()
  const [applied, setApplied] = useState(false)
  if (decision.action === 'none') return null

  const auto = readAutoEnabled()
  const isRevert = decision.action === 'revert'
  const done = auto || applied
  // ⚠️ 回退也有两种呈现，别只按 isRevert 选文案：开关关闭时回退**没有被执行**（下面
  // 那个 if 里 readAutoEnabled() 为假就不写 localStorage），此时若标题用过去式的
  // 「视标已退回」，就会和同一张卡上的「应用」按钮自相矛盾——文案说已经发生、按钮说还没。
  const titleKey = isRevert
    ? (done ? 'optoAuto.reverted' : 'optoAuto.suggestRevert')
    : (done ? 'optoAuto.tightened' : 'optoAuto.suggest')
  const hintKey = isRevert
    ? (done ? 'optoAuto.revertedHint' : 'optoAuto.suggestRevertHint')
    : (done ? 'optoAuto.tightenedHint' : 'optoAuto.suggestHint')

  return (
    <div className="fq-card fq-rise" style={{ marginTop: 14, textAlign: 'left', borderLeft: '4px solid var(--violet)' }}>
      <div style={{ fontSize: 15, fontWeight: 800 }}>
        {t(titleKey)}
        <span style={{ marginLeft: 8, color: 'var(--violet)' }}>
          {decision.from.toFixed(1)} → {decision.to.toFixed(1)}mm
        </span>
      </div>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6, lineHeight: 1.6 }}>{t(hintKey)}</p>
      {!done && (
        <button
          className="fq-btn"
          style={{ marginTop: 10 }}
          onClick={() => { applyOptotypeDecision(decision, dateStr); setApplied(true) }}
        >
          {t('optoAuto.apply')}
        </button>
      )}
    </div>
  )
}

/** 结算页开箱：本节捕获的怪兽逐只翻牌揭晓，配音效 */
function CapturedMonsterReveal({ def, shiny, delayMs }: { def: MonsterDef; shiny: boolean; delayMs: number }) {
  const t = useT()
  const [revealed, setRevealed] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => {
      setRevealed(true)
      // 闪光复用卡册那轮加的 'shiny' 音效——耳朵能立刻分出这次不一样；
      // 否则界面刚用金边分出的稀有度，在听觉上等于没分（与"超时音不能沿用答错音"同理）
      playSfx(shiny ? 'shiny' : def.rarity === 'common' ? 'egg' : 'badge')
    }, delayMs)
    return () => window.clearTimeout(id)
  }, [delayMs, def.rarity, shiny])

  return (
    <div style={{ textAlign: 'center' }}>
      <div
        className="fzp-dex-reveal"
        style={{
          width: 96,
          height: 96,
          margin: '0 auto',
          borderRadius: 14,
          border: `2px solid ${revealed && shiny ? '#ffc83c' : RARITY_BORDER[def.rarity]}`,
          boxShadow: revealed && shiny ? '0 0 14px -2px rgba(255,200,60,0.9)' : undefined,
          background: revealed ? '#fff' : 'linear-gradient(135deg, var(--violet), var(--coral))',
          overflow: 'hidden',
          transition: 'transform 0.4s cubic-bezier(0.2,0.8,0.2,1)',
          transform: revealed ? 'scale(1)' : 'scale(0.85)',
          animation: revealed ? 'none' : 'fzpRevealFloat 2.6s ease-in-out infinite',
        }}
      >
        {revealed ? (
          <MonsterImage def={def} shiny={shiny} />
        ) : (
          <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%', fontSize: 36, color: '#fff' }}>❓</div>
        )}
      </div>
      <div style={{ fontSize: 13, marginTop: 6, fontWeight: 700, color: 'var(--ink)' }}>
        {revealed ? t(def.nameKey) : '？？？'}
        {revealed && shiny && <span style={{ color: '#e0a400', fontWeight: 800 }}> ✨</span>}
      </div>
      <div style={{ fontSize: 11, marginTop: 2, color: RARITY_BORDER[def.rarity] }}>
        {revealed ? t(`dex.rarity.${def.rarity}`) : ''}
      </div>
    </div>
  )
}

function BossReportCard({ snap }: { snap: BossSnapshot | null }) {
  const t = useT()
  if (!snap) return null
  const pct = Math.min(100, Math.round((snap.damage.totalDamage / snap.row.hpTarget) * 100))
  const name = snap.specialTitleKey
    ? `${t(snap.specialTitleKey)} · ${t(snap.monster.nameKey)}`
    : t(snap.monster.nameKey)
  return (
    <div
      className="fq-card"
      style={{
        marginTop: 14,
        textAlign: 'left',
        border: snap.damage.defeated ? '1.5px solid #ffb400' : '1.5px solid #d5c8ff',
        background: snap.damage.defeated ? 'linear-gradient(155deg, #fff9e6, #fff)' : 'linear-gradient(155deg, #f3efff, #fff)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 46, height: 46, borderRadius: 12, padding: 3, background: snap.damage.defeated ? '#fff4cc' : '#2a214a', flexShrink: 0 }}>
          <MonsterImage def={snap.monster} shiny={snap.damage.defeated} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: snap.justDefeated ? '#c97a00' : 'var(--violet)' }}>
            {snap.justDefeated ? t('boss.justDefeated') : t('boss.reportTitle')}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink)', fontWeight: 700, marginTop: 2 }}>{name}</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginTop: 8 }}>
        <span>{snap.damage.defeated ? t('boss.defeatedBadge') : t('boss.hpRemain', { remain: snap.damage.remainHp, total: snap.row.hpTarget })}</span>
        <span>{t('boss.pctDealt', { pct })}</span>
      </div>
      <div className="fq-bar" style={{ marginTop: 4, height: 7 }}>
        <i style={{ width: `${pct}%`, background: snap.damage.defeated ? 'linear-gradient(90deg, #ffd93d, #ff9f1c)' : 'linear-gradient(90deg, #8b6cff, #ff6b6b)' }} />
      </div>
      {snap.damage.hitDailyCap && (
        <div style={{ fontSize: 11, color: 'var(--coral)', fontWeight: 700, marginTop: 6 }}>{t('boss.dailyCapReached')}</div>
      )}
    </div>
  )
}

function CompanionReportCard({
  report,
}: {
  report: { pet: CompanionPetDef; xp: GrantXpResult; hatId?: string; faceId?: string; bodyId?: string; auraId?: string } | null
}) {
  const t = useT()
  if (!report) return null
  const prog = xpProgress(report.xp.row.xp)
  return (
    <div
      className="fq-card"
      style={{
        marginTop: 14,
        textAlign: 'left',
        border: report.xp.justCrowned ? '1.5px solid #ffb400' : '1.5px solid #ffd1e1',
        background: 'linear-gradient(155deg, #fff2f6, #fff)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <div style={{ flexShrink: 0 }}>
        <CompanionAvatar
          pet={report.pet}
          hatId={report.hatId}
          faceId={report.faceId}
          bodyId={report.bodyId}
          auraId={report.auraId}
          level={prog.level}
          size={56}
        />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: report.xp.justCrowned ? '#c97a00' : 'var(--ink)' }}>
          {report.xp.justCrowned
            ? t('comp.crownedToast')
            : report.xp.justLeveledUp
              ? t('comp.levelUpToast', { lv: report.xp.newLevel })
              : t('comp.checkinXp', { name: t(report.pet.nameKey), xp: XP_ON_CHECKIN })}
        </div>
        <div className="fq-bar" style={{ marginTop: 6, height: 7 }}>
          <i style={{ width: `${prog.pct}%` }} />
        </div>
      </div>
    </div>
  )
}
