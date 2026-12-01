import type { Env } from './env'

// 图片二进制统一存 KV，D1 只保留键与 MIME。
// 键格式：img:<kind>:<uuid>，每次写入生成新键，天然不可变，便于长缓存。
export type ImageKind =
  | 'photo'
  | 'photo-thumb'
  | 'avatar'
  | 'wish'
  | 'wish-avatar'
  | 'reply'
  | 'chat'

export async function putImage(env: Env, kind: ImageKind, bytes: ArrayBuffer): Promise<string> {
  const key = `img:${kind}:${crypto.randomUUID()}`
  await env.KV.put(key, bytes)
  return key
}

export async function getImage(env: Env, key: string | null): Promise<ArrayBuffer | null> {
  if (!key) return null
  return env.KV.get(key, 'arrayBuffer')
}

// 删除旧图，避免 KV 里堆积孤儿对象；键不存在时 KV 也会正常返回，无需先判断
export async function deleteImages(
  env: Env,
  keys: Array<string | null | undefined>,
): Promise<void> {
  const valid = keys.filter((key): key is string => Boolean(key))
  await Promise.all(valid.map((key) => env.KV.delete(key)))
}
