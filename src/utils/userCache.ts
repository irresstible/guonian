// 用户资料的本地兼容层
// 服务端是登录态与资料基线；这里只保留旧版本资料的迁移，
// 以及登录后维护的本地账号目录，供好友与历史祝福按昵称匹配。
import type { UserProfile } from '@/types'
import { readJSON, removeKey, writeJSON } from './storage'

// 当前登录账号
const ACCOUNT_KEY = 'newyears-account'
const PROFILE_KEY = 'newyears-profile'
const USERS_KEY = 'newyears-users'

// 已登录过的账号：仅本地缓存，密码字段为兼容旧结构保留
interface RegisteredUser {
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

  // 新账号用登录时拿到的昵称初始化，保证用户中心展示一致
  return { ...emptyProfile(), nickname: findUser(account)?.nickname ?? '' }
}

// 单条账号的结构校验：过滤损坏数据，避免一条脏数据让整张表不可用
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

// 读取全部本地账号
const readUsers = (): RegisteredUser[] => {
  const raw = readJSON<unknown>(USERS_KEY, [])
  return Array.isArray(raw) ? raw.filter(isRegisteredUser) : []
}

// 按账号查找，找不到返回 null
const findUser = (account: string): RegisteredUser | null =>
  readUsers().find((item) => item.account === account) ?? null

// 登录成功后把服务端账号记入本地账号目录：
// 添加好友、历史祝福按昵称匹配等功能仍依赖这份目录
export const rememberKnownUser = (account: string, nickname: string) => {
  if (!account) return
  const users = readUsers()
  const existing = users.find((item) => item.account === account)
  if (existing) {
    if (existing.nickname === nickname) return
    writeJSON(
      USERS_KEY,
      users.map((item) => (item.account === account ? { ...item, nickname } : item)),
    )
    return
  }
  writeJSON(USERS_KEY, [...users, { account, nickname, password: '' }])
}
