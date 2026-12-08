import { describe, it, expect } from 'vitest'
import { purgeVoskIdbfs, VOSK_IDBFS_DB } from './vosk-idbfs'

function openAndSeed(
  name: string,
  version: number,
  storeName: string,
  records: Array<{ key: string; value: unknown }>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName)
      }
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      for (const r of records) store.put(r.value, r.key)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

function readStoreNames(name: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const names = Array.from(db.objectStoreNames)
      db.close()
      resolve(names)
    }
  })
}

function readRecord(name: string, storeName: string, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction(storeName, 'readonly')
      const getReq = tx.objectStore(storeName).get(key)
      getReq.onsuccess = () => {
        const val = getReq.result
        db.close()
        resolve(val)
      }
      getReq.onerror = () => {
        db.close()
        reject(getReq.error)
      }
    }
  })
}

describe('purgeVoskIdbfs', () => {
  it('删除 /vosk 库中的残留模型目录，同时完好保留 focalquest 业务库', async () => {
    await openAndSeed(VOSK_IDBFS_DB, 21, 'FILE_DATA', [
      { key: '/vosk/blob_https___fq_myacelw_top_uuid_1/extracted.ok', value: { ok: true } },
      { key: '/vosk/blob_https___fq_myacelw_top_uuid_2/extracted.ok', value: { ok: true } },
    ])
    await openAndSeed('focalquest', 1, 'sessions', [
      { key: 's1', value: { date: '2026-12-07', correct: 32 } },
    ])

    const res = await purgeVoskIdbfs()
    expect(res).toBe('deleted')

    expect(await readStoreNames(VOSK_IDBFS_DB)).toEqual([])
    expect(await readStoreNames('focalquest')).toEqual(['sessions'])
    expect(await readRecord('focalquest', 'sessions', 's1')).toEqual({
      date: '2026-12-07',
      correct: 32,
    })

    // 清理测试创建的临时数据库，避免污染同进程其余测试
    await new Promise<void>((resolve) => {
      const r1 = indexedDB.deleteDatabase(VOSK_IDBFS_DB)
      r1.onsuccess = r1.onerror = () => {
        const r2 = indexedDB.deleteDatabase('focalquest')
        r2.onsuccess = r2.onerror = () => resolve()
      }
    })
  })

  it('indexedDB 不可用时返回 skipped（不抛异常）', async () => {
    expect(await purgeVoskIdbfs(null)).toBe('skipped')
    expect(await purgeVoskIdbfs({} as IDBFactory)).toBe('skipped')
  })

  it('先触发 onblocked 再触发 onsuccess 时不会提前退出，等待并正常返回 deleted', async () => {
    const fakeIdb = {
      deleteDatabase: () => {
        const req = {} as IDBOpenDBRequest
        setTimeout(() => {
          req.onblocked?.call(req, new Event('blocked') as IDBVersionChangeEvent)
        }, 0)
        setTimeout(() => {
          req.onsuccess?.call(req, new Event('success'))
        }, 20)
        return req
      },
    } as unknown as IDBFactory

    expect(await purgeVoskIdbfs(fakeIdb, 500)).toBe('deleted')
  })

  it('一直卡住不响应时按 timeoutMs 超时返回 timeout', async () => {
    const fakeIdb = {
      deleteDatabase: () => ({}) as IDBOpenDBRequest,
    } as unknown as IDBFactory

    expect(await purgeVoskIdbfs(fakeIdb, 30)).toBe('timeout')
  })

  it('deleteDatabase 触发 onerror 或同步抛错时返回 error 且不 reject', async () => {
    const onErrorIdb = {
      deleteDatabase: () => {
        const req = {} as IDBOpenDBRequest
        setTimeout(() => req.onerror?.call(req, new Event('error')), 0)
        return req
      },
    } as unknown as IDBFactory

    const throwingIdb = {
      deleteDatabase: () => {
        throw new Error('SecurityError')
      },
    } as unknown as IDBFactory

    expect(await purgeVoskIdbfs(onErrorIdb)).toBe('error')
    expect(await purgeVoskIdbfs(throwingIdb)).toBe('error')
  })
})
