/**
 * 清理 vosk-browser 内部自建的 Emscripten IDBFS（IndexedDB 库名恒为 `'/vosk'`）。
 *
 * 根因：vosk.ts 为绕过静态托管 25MiB 单文件上限，每次加载把 3 个模型分片拼成全新的
 * `blob:` URL（UUID 每次都不同）。vosk-browser 的 RecognizerWorker 会以该 URL 派生
 * 目录 `/vosk/<uuid>`，在挂载 IDBFS 后先 `syncFilesystem(true)` 把库里历史所有目录全量
 * 读入 Worker 内存，再因缓存未命中解压一份 65.1MB 并永久写回。几十次训练下来 `/vosk`
 * 会膨胀到数 GB，把 Safari WebContent 进程撑爆（白屏重载 + 触发崩溃自愈闸门）。
 *
 * 本模块在每次启动加载模型前删除 `'/vosk'`，绝不碰业务库 `'focalquest'`；由于模型分片
 * 已缓存在 SW 的 `fq-runtime` 中，`resolveModelUrl` 是纯本地读取，无需 IDBFS 二次缓存。
 */
export const VOSK_IDBFS_DB = '/vosk'

export type PurgeResult = 'deleted' | 'skipped' | 'timeout' | 'error'

/**
 * 删除 Emscripten IDBFS 的 `'/vosk'` IndexedDB 数据库。
 *
 * 注意：**绝不在 `onblocked` 上提前结算**。上一次 `model.terminate()` 若刚发给 Worker，
 * 其持有的 IDB 连接可能正异步关闭；`indexedDB.deleteDatabase` 会先触发一次 `onblocked`，
 * 连接关掉后紧接着正常走到 `onsuccess`。只有超时仍未完成才返回 `'timeout'`。
 */
export function purgeVoskIdbfs(
  idb: IDBFactory | null = typeof indexedDB !== 'undefined' ? indexedDB : null,
  timeoutMs = 10_000,
): Promise<PurgeResult> {
  if (!idb || typeof idb.deleteDatabase !== 'function') {
    return Promise.resolve('skipped')
  }

  let req: IDBOpenDBRequest
  try {
    req = idb.deleteDatabase(VOSK_IDBFS_DB)
  } catch {
    return Promise.resolve('error')
  }

  return new Promise<PurgeResult>((resolve) => {
    let settled = false
    const timer = setTimeout(() => finish('timeout'), timeoutMs)

    function finish(result: PurgeResult) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    req.onsuccess = () => finish('deleted')
    req.onerror = () => finish('error')
  })
}
