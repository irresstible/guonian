// 旧版本相册数据迁移：把 localStorage 里的照片一次性上传到服务端
// 旧数据结构见历史版本 AlbumPhoto：id / url（DataURL 或打包资源地址）/ description / createdAt
import { readJSON, removeKey, writeJSON } from './storage'
import { uploadPhotoWithProgress } from '@/api/album'

const LEGACY_KEY = 'newyears-album'
const MIGRATED_KEY = 'newyears-album-migrated'
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

interface LegacyPhoto {
  id?: number
  url?: string
  description?: string
  createdAt?: string
  owner?: string
}

export interface MigrationResult {
  migrated: number
  failed: number
}

// 同一时间只允许一次迁移，避免相册页和用户中心同时触发导致重复上传
let running: Promise<MigrationResult> | null = null

// 是否还有待迁移的本地照片
export const hasLegacyAlbum = (): boolean => {
  if (localStorage.getItem(MIGRATED_KEY)) return false
  const list = readJSON<LegacyPhoto[]>(LEGACY_KEY, [])
  return Array.isArray(list) && list.length > 0
}

// 执行迁移：成功的从本地移除，失败的保留以便下次重试
export const migrateLegacyAlbum = (): Promise<MigrationResult> => {
  if (running) return running
  running = run().finally(() => {
    running = null
  })
  return running
}

const run = async (): Promise<MigrationResult> => {
  if (localStorage.getItem(MIGRATED_KEY)) return { migrated: 0, failed: 0 }

  const list = readJSON<LegacyPhoto[]>(LEGACY_KEY, [])
  if (!Array.isArray(list) || list.length === 0) {
    localStorage.setItem(MIGRATED_KEY, new Date().toISOString())
    return { migrated: 0, failed: 0 }
  }

  const remaining: LegacyPhoto[] = []
  let migrated = 0

  for (const item of list) {
    if (!item || typeof item.url !== 'string' || item.url.length === 0) continue
    try {
      const blob = await toUploadBlob(item.url)
      await uploadPhotoWithProgress(
        blob,
        (item.description ?? '').slice(0, 60),
        `legacy.${extensionOf(blob.type)}`,
      )
      migrated += 1
    } catch {
      remaining.push(item)
    }
  }

  if (remaining.length > 0) {
    // 还有失败项：保留数据，但只保留图片条目，避免脏数据下次再触发
    writeJSON(LEGACY_KEY, remaining)
  } else {
    removeKey(LEGACY_KEY)
    localStorage.setItem(MIGRATED_KEY, new Date().toISOString())
  }

  return { migrated, failed: remaining.length }
}

// 把旧地址转成可上传的图片 Blob：支持 DataURL 与打包后的静态资源地址
const toUploadBlob = async (url: string): Promise<Blob> => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const raw = await response.blob()
  const type = normalizeType(raw.type, url)
  if (!type) throw new Error('不支持的图片格式')
  return raw.type === type ? raw : new Blob([await raw.arrayBuffer()], { type })
}

// 旧数据里部分图片的 MIME 可能为空，按扩展名兜底
const normalizeType = (mime: string, url: string): string | null => {
  if (ACCEPTED_TYPES.has(mime)) return mime
  if (mime === 'image/jpg') return 'image/jpeg'

  const path = (url.split('?')[0] ?? '').toLowerCase()
  if (path.endsWith('.png')) return 'image/png'
  if (path.endsWith('.webp')) return 'image/webp'
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
  return null
}

const extensionOf = (type: string): string => {
  if (type === 'image/png') return 'png'
  if (type === 'image/webp') return 'webp'
  return 'jpg'
}
