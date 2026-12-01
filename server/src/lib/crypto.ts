// 基于 Web Crypto 的通用加密/编码工具，全部无状态，可在 Worker 内直接调用。
// JWT、验证码、刷新令牌等处只保存哈希；密码用 PBKDF2 + 随机盐派生，不存明文。

const encoder = new TextEncoder()

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error('invalid hex string')
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

// JWT 需要无填充的 URL-safe Base64，避免 + / = 破坏 URL 与分段
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '')
}

// 解码前补回 padding，atob 要求输入长度是 4 的倍数
export function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length))
}

// 默认 32 字节约 256 bit 熵，用于刷新令牌等不可猜测的凭据
export function randomToken(byteLength = 32): string {
  return bytesToBase64Url(randomBytes(byteLength))
}

// 验证码、刷新令牌只存 SHA-256 哈希，即使 KV/D1 泄露也无法还原明文
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return bytesToHex(new Uint8Array(digest))
}

export interface PasswordHash {
  hash: string
  salt: string
  iterations: number
}

// Workers 运行时对 PBKDF2 迭代次数上限为 100000，超过会抛 NotSupportedError
export async function hashPassword(password: string, iterations = 100000): Promise<PasswordHash> {
  const salt = randomBytes(16)
  const derived = await deriveKey(password, salt, iterations)
  return {
    hash: bytesToHex(derived),
    salt: bytesToHex(salt),
    iterations,
  }
}

// 用存储的 salt 与迭代次数重算，再常量时间比较，避免时序侧信道
export async function verifyPassword(
  password: string,
  storedHash: string,
  saltHex: string,
  iterations: number,
): Promise<boolean> {
  const derived = await deriveKey(password, hexToBytes(saltHex), iterations)
  return timingSafeEqual(bytesToHex(derived), storedHash)
}

// PBKDF2-SHA256 派生 256 bit 密钥；迭代次数随记录保存，便于日后升级参数
async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return new Uint8Array(bits)
}

// 常量时间比较，避免通过响应时间推断哈希前缀
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
