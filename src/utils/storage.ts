// 本地存储轻封装：统一 JSON 序列化、解析容错与写入失败处理
// 目前仅服务旧资料迁移与少量本地缓存，登录态与业务数据以服务端为准

// 读取并解析 JSON；不存在或解析失败时返回兜底值
export const readJSON = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

// 写入 JSON；返回 false 表示写入失败（如 localStorage 配额不足）
export const writeJSON = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

// 删除某个键，用于退出登录
export const removeKey = (key: string) => localStorage.removeItem(key)
