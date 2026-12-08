import { makeVoskStarter, type VoskController } from './vosk-single'
import { makeUtteranceGate } from './utterance-gate'
import { purgeVoskIdbfs } from './vosk-idbfs'

export type { VoskController }

export interface StartVoskOpts {
  modelUrl: string
  grammar: string[]
  onResult: (text: string) => void
  onError?: (err: Error) => void
  /** 分片下载进度（done/total）。让"加载中"能报到第几片，而不是一句没有尽头的"加载中…" */
  onProgress?: (done: number, total: number) => void
}

/**
 * 解析模型 URL。模型完整包 44MB 超静态托管的单文件 25MiB 上限（EdgeOne 当年如此，
 * Cloudflare Pages 同样是 25MiB），故切成分片部署；若同目录存在 `<model>.parts.json`
 * （{count}），就把各分片拼回一个完整包的 blob URL 喂给 createModel（vosk worker 用
 * fetch 读取，blob: URL 同源可读）。没有分片清单则用原始 URL。
 *
 * ⚠️ **分片一律用 `res.blob()` 收，绝不能用 `res.arrayBuffer()`**——这是白屏的直接诱因。
 * arrayBuffer 会把 44MB 整个拉进页面的 JS 堆，`new Blob([ab, ab, ab])` 再复制一份，
 * 峰值 88MB 全压在页面进程上；而 blob 拿到的是**引用底层存储的句柄**（大 blob 由浏览器
 * 的存储层持有、不占 JS 堆），`new Blob([blobA, blobB, blobC])` 只是按引用拼接、不复制
 * 数据。叠上 worker 解压模型本身的峰值，省下的这 88MB 正是 iPad 扛不扛得住的那一档。
 * 对照 sw.ts 里同一个理由的 `cache.put` 改写（那里消掉的是 `res.clone()` 的 tee 缓冲）。
 */
async function resolveModelUrl(
  modelUrl: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ url: string; revoke: () => void }> {
  const noop = { url: modelUrl, revoke: () => {} }
  let count = 0
  try {
    const r = await fetch(`${modelUrl}.parts.json`)
    // 注意：静态托管的 SPA 回退会把不存在的路径返回 index.html（text/html），故须校验是 JSON
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
      count = Number((await r.json())?.count) || 0
    }
  } catch {
    /* 无分片清单：直接用原始 URL */
  }
  if (count < 1) return noop

  const parts: Blob[] = []
  for (let i = 0; i < count; i++) {
    const partUrl = `${modelUrl}.part${String(i).padStart(2, '0')}`
    const res = await fetch(partUrl)
    if (!res.ok) throw new Error(`模型分片加载失败：${partUrl} (${res.status})`)
    parts.push(await res.blob())
    onProgress?.(i + 1, count)
  }
  const url = URL.createObjectURL(new Blob(parts, { type: 'application/gzip' }))
  return { url, revoke: () => URL.revokeObjectURL(url) }
}

type ModelLike = {
  on(event: 'load' | 'error', listener: (message: any) => void): void
  terminate(): void
}

/**
 * 绕开 vosk-browser 自带的 `createModel`：它只监听 `'load'` 不监听 `'error'`，
 * Worker 内部若报错（如存储配额满、解压失败）Promise 会永久挂起、界面一直卡在「语音加载中…」。
 * 这里同时监听 `'load'` 和 `'error'`，失败时立即 `terminate()` 释放 Worker。
 */
function loadVoskModel<M extends ModelLike>(
  ModelCtor: new (modelUrl: string, logLevel?: number) => M,
  modelUrl: string,
): Promise<M> {
  return new Promise<M>((resolve, reject) => {
    const model = new ModelCtor(modelUrl)
    let settled = false
    model.on('load', (message) => {
      if (settled) return
      settled = true
      if (message?.event === 'load' && message.result) {
        resolve(model)
      } else {
        try {
          model.terminate()
        } catch {
          /* noop */
        }
        reject(new Error('vosk 模型加载失败'))
      }
    })
    model.on('error', (message) => {
      if (settled) return
      settled = true
      try {
        model.terminate()
      } catch {
        /* noop */
      }
      reject(new Error(message?.error || 'vosk 模型加载异常'))
    })
  })
}

/**
 * 加载 vosk 模型、打开麦克风、流式识别。
 * grammar 限定识别词表（大幅提升受限词准确率）；每出一个最终结果回调 onResult。
 * 返回的 stop() 释放麦克风与音频资源。
 *
 * ⚠️ 不要直接导出这个函数——它必须经 `makeVoskStarter` 单例化后才能对外用。
 * 并发调用会同时加载两份 42MB 模型（各需 fetch 3×20MB 分片 + 60MB Blob + worker 解压），
 * iPad 上的 PWA 会被 Safari 因内存压力直接终止（表现为纯白屏退回主屏，无任何报错页）。
 * 详见 vosk-single.ts 的注释与 vosk-single.test.ts 的锚定用例。
 */
async function startVoskUncached(opts: StartVoskOpts): Promise<VoskController> {
  // 在加载新模型之前先清掉 vosk-browser 遗留的 IDBFS 历史副本（'/vosk'），
  // 防止每次 blob: UUID 变化都在 IndexedDB 永久叠存 65MB 导致启动时 MEMFS 撑爆进程。
  await purgeVoskIdbfs()

  // 动态 import：vosk-browser（含 wasm）只在真正开始训练时才加载，不拖累首屏
  const { Model } = await import('vosk-browser')
  const { url: resolvedModelUrl, revoke } = await resolveModelUrl(opts.modelUrl, opts.onProgress)
  let model: InstanceType<typeof Model>
  try {
    model = await loadVoskModel(Model, resolvedModelUrl)
  } finally {
    revoke() // 模型已加载完（worker 已 fetch），释放 blob URL
  }

  let stream: MediaStream | undefined
  let audioContext: AudioContext | undefined
  let recognizer: any
  let source: MediaStreamAudioSourceNode | undefined
  let processor: ScriptProcessorNode | undefined

  const cleanup = () => {
    try {
      processor?.disconnect()
    } catch {
      /* noop */
    }
    try {
      source?.disconnect()
    } catch {
      /* noop */
    }
    stream?.getTracks().forEach((t) => t.stop())
    if (audioContext) void audioContext.close()
    try {
      recognizer?.remove?.()
    } catch {
      /* noop */
    }
    try {
      model.terminate()
    } catch {
      /* noop */
    }
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      video: false,
    })

    audioContext = new AudioContext()
    // grammar 传空格分词的词串数组，加 "[unk]" 允许未知兜底
    recognizer = new (model as any).KaldiRecognizer(
      audioContext.sampleRate,
      JSON.stringify([...opts.grammar, '[unk]']),
    )

    // 听 partial 而不只听 final，是这里最要紧的一处提速：
    // final（'result'）要等 vosk 检测到说完后的静音（endpointing）才吐，实测约 1 秒；
    // partial 在说话过程中就持续吐。本项目词表只有「上下左右」四个词，partial 里一旦出现
    // 方向词答案就已确定，不存在"说完变成另一个词"，所以可以当场接受。
    // 去重交给 utterance-gate（partial 会连吐同一句，不挡会一次发声连答好几题）。
    const gate = makeUtteranceGate()

    recognizer.on('partialresult', (message: any) => {
      const partial: string = message?.result?.partial ?? ''
      const accepted = gate.onPartial(partial)
      if (accepted !== null) opts.onResult(accepted)
    })

    recognizer.on('result', (message: any) => {
      const text: string = message?.result?.text ?? ''
      // partial 已放行则返回 null（不重复答题）；partial 没识别出来时由 final 兜底
      const accepted = gate.onFinal(text)
      if (accepted !== null) opts.onResult(accepted)
    })

    source = audioContext.createMediaStreamSource(stream)
    processor = audioContext.createScriptProcessor(4096, 1, 1)
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      try {
        recognizer.acceptWaveform(event.inputBuffer)
      } catch (e) {
        opts.onError?.(e as Error)
      }
    }
    source.connect(processor)
    processor.connect(audioContext.destination)
  } catch (err) {
    cleanup()
    throw err
  }

  return { stop: cleanup }
}

/**
 * 对外的启动入口：**已单例化**。并发或重复调用只会加载一份模型，最后一次传入的
 * onResult 生效（换眼后 handleAnswer 闭包会变，必须转发到最新的那个）。
 * 加载失败允许重试；stop() 后可重新启动。
 */
export const startVosk = makeVoskStarter<StartVoskOpts>(startVoskUncached)
