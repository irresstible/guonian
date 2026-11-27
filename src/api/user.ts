// 用户登录态与资料接口
// 登录态用同步读取，保证路由守卫在首次导航时就能拿到准确结果
import type { UserProfile } from '@/types'
import { readJSON, readString, removeKey, writeJSON, writeString } from './storage'

const ACCOUNT_KEY = 'newyears-account'
const PROFILE_KEY = 'newyears-profile'
const USERS_KEY = 'newyears-users'
// 密码错误计数：按账号记录，达到上限后临时锁定
const ATTEMPT_KEY = 'newyears-login-attempts'

// 连续输错 5 次锁定 60 秒
const MAX_FAILURES = 5
const LOCK_MS = 60 * 1000

// 已注册账号（演示用，只存本地）
export interface RegisteredUser {
  account: string
  nickname: string
  password: string
}

const emptyProfile = (): UserProfile => ({ nickname: '', signature: '', avatar: '' })

// 每个账号一份资料：避免 A 的昵称、头像出现在 B 的用户中心
const profileKey = (account: string) => `${PROFILE_KEY}:${account}`

// 把存储内容还原成资料对象，结构异常时返回 null
const normalizeProfile = (raw: unknown): UserProfile | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const data = raw as Record<string, unknown>
  return {
    nickname: typeof data.nickname === 'string' ? data.nickname : '',
    signature: typeof data.signature === 'string' ? data.signature : '',
    avatar: typeof data.avatar === 'string' ? data.avatar : '',
  }
}

// 当前登录账号，空串表示未登录
export const readAccount = (): string => readString(ACCOUNT_KEY)

// 持久化登录账号
export const persistAccount = (account: string): boolean => writeString(ACCOUNT_KEY, account)

// 退出登录时清掉账号
export const clearAccount = () => removeKey(ACCOUNT_KEY)

// 读取资料：优先取该账号自己的资料；旧版本只有一份公共资料，首次读取时迁移过来
export const readProfile = (account: string): UserProfile => {
  if (!account) return emptyProfile()

  const saved = normalizeProfile(readJSON<unknown>(profileKey(account), null))
  if (saved) return saved

  // 兼容旧版本的单份资料：迁移到当前账号后删除旧键
  const legacy = normalizeProfile(readJSON<unknown>(PROFILE_KEY, null))
  if (legacy) {
    writeJSON(profileKey(account), legacy)
    removeKey(PROFILE_KEY)
    return legacy
  }

  // 新账号用注册时填写的昵称初始化，保证用户中心与注册信息一致
  return { ...emptyProfile(), nickname: findUser(account)?.nickname ?? '' }
}

// 单条注册账号的结构校验：过滤损坏数据，避免一条脏数据让整张表不可用
const isRegisteredUser = (value: unknown): value is RegisteredUser => {
  if (!value || typeof value !== 'object') return false
  const user = value as Record<string, unknown>
  return (
    typeof user.account === 'string' &&
    user.account !== '' &&
    typeof user.nickname === 'string' &&
    typeof user.password === 'string'
  )
}

// 读取全部已注册账号
export const readUsers = (): RegisteredUser[] => {
  const raw = readJSON<unknown>(USERS_KEY, [])
  return Array.isArray(raw) ? raw.filter(isRegisteredUser) : []
}

// 按账号查找注册用户，找不到返回 null
export const findUser = (account: string): RegisteredUser | null =>
  readUsers().find((item) => item.account === account) ?? null

// 按昵称反查注册用户，用于历史祝福（没有账号时用昵称匹配）
export const findUserByNickname = (nickname: string): RegisteredUser | null =>
  readUsers().find((item) => item.nickname === nickname) ?? null

// 登录成功后把服务端账号记入本地注册表：
// 添加好友、历史祝福按昵称匹配等功能仍依赖这份本地账号目录
export const rememberKnownUser = (account: string, nickname: string) => {
  if (!account) return
  const users = readUsers()
  const existing = users.find((item) => item.account === account)
  if (existing) {
    if (existing.nickname === nickname) return
    writeJSON(
      USERS_KEY,
      users.map((item) =>
        item.account === account ? { ...item, nickname } : item,
      ),
    )
    return
  }
  writeJSON(USERS_KEY, [...users, { account, nickname, password: '' }])
}

// 重置密码：账号不存在时返回 false，存在则只替换密码字段
export const updatePassword = (account: string, password: string): boolean => {
  const users = readUsers()
  const index = users.findIndex((item) => item.account === account)
  if (index === -1) return false
  const next = users.map((item, i) => (i === index ? { ...item, password } : item))
  return writeJSON(USERS_KEY, next)
}

// ---------- 登录失败锁定 ----------
// 只记录密码登录的失败次数：短信验证码本身有独立校验，不参与这套计数

interface LoginAttempt {
  failures: number
  lockedUntil: number
}

// 读取全部账号的失败记录，结构异常时视为空表
const readAttemptMap = (): Record<string, LoginAttempt> => {
  const raw = readJSON<unknown>(ATTEMPT_KEY, {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const map: Record<string, LoginAttempt> = {}
  for (const [account, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const item = value as Record<string, unknown>
    map[account] = {
      failures: typeof item.failures === 'number' && item.failures > 0 ? item.failures : 0,
      lockedUntil:
        typeof item.lockedUntil === 'number' && item.lockedUntil > 0 ? item.lockedUntil : 0,
    }
  }
  return map
}

// 账号仍在锁定期时返回剩余毫秒数，0 表示可以继续尝试
export const readLoginLock = (account: string): number => {
  if (!account) return 0
  const attempt = readAttemptMap()[account]
  return attempt ? Math.max(0, attempt.lockedUntil - Date.now()) : 0
}

// 记录一次密码错误：累计到上限后锁定，并重置计数
export const recordLoginFailure = (account: string): { lockedMs: number; remaining: number } => {
  const map = readAttemptMap()
  const failures = (map[account]?.failures ?? 0) + 1
  if (failures >= MAX_FAILURES) {
    map[account] = { failures: 0, lockedUntil: Date.now() + LOCK_MS }
    writeJSON(ATTEMPT_KEY, map)
    return { lockedMs: LOCK_MS, remaining: 0 }
  }
  map[account] = { failures, lockedUntil: 0 }
  writeJSON(ATTEMPT_KEY, map)
  return { lockedMs: 0, remaining: MAX_FAILURES - failures }
}

// 登录成功后清零该账号的失败记录
export const clearLoginFailures = (account: string) => {
  const map = readAttemptMap()
  if (!(account in map)) return
  delete map[account]
  writeJSON(ATTEMPT_KEY, map)
}
