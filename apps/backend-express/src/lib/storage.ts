// 图片二进制统一存本地文件（data/uploads），SQLite 只保留键与 MIME。
// 键格式：img:<kind>:<uuid>，每次写入生成新键，天然不可变，便于长缓存。
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type ImageKind =
  | 'photo'
  | 'photo-thumb'
  | 'avatar'
  | 'wish'
  | 'wish-avatar'
  | 'reply'
  | 'chat'

// 键里的冒号不进文件名，映射到扁平文件
function keyToPath(dir: string, key: string): string {
  if (!/^img:[a-z-]+:[0-9a-f-]+$/u.test(key)) throw new Error(`非法图片键：${key}`)
  return join(dir, key.replace(/:/gu, '_'))
}

export class ImageStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  put(kind: ImageKind, bytes: ArrayBuffer | Buffer): string {
    const key = `img:${kind}:${crypto.randomUUID()}`
    writeFileSync(keyToPath(this.dir, key), Buffer.from(bytes as Uint8Array))
    return key
  }

  get(key: string | null): Buffer | null {
    if (!key) return null
    try {
      return readFileSync(keyToPath(this.dir, key))
    } catch {
      return null
    }
  }

  delete(keys: Array<string | null | undefined>): void {
    for (const key of keys) {
      if (!key) continue
      try {
        unlinkSync(keyToPath(this.dir, key))
      } catch {
        // 键不存在时无需处理，与原 KV.delete 行为一致
      }
    }
  }
}

export async function putImage(
  env: { images: ImageStore },
  kind: ImageKind,
  bytes: ArrayBuffer | Buffer,
): Promise<string> {
  return env.images.put(kind, bytes)
}

export async function getImage(
  env: { images: ImageStore },
  key: string | null,
): Promise<Buffer | null> {
  return env.images.get(key)
}

// 删除旧图，避免目录里堆积孤儿对象
export async function deleteImages(
  env: { images: ImageStore },
  keys: Array<string | null | undefined>,
): Promise<void> {
  env.images.delete(keys)
}
