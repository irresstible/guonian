// 本地存储轻封装：统一 JSON 序列化、解析容错与写入失败处理
// 后续接入后端时只替换 api 下各模块，stores 与页面无需改动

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

// 读取字符串，不存在时返回空串
export const readString = (key: string): string => localStorage.getItem(key) ?? ''

// 写入字符串；成功与否返回布尔值，调用方据此决定是否提示
export const writeString = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

// 删除某个键，用于退出登录
export const removeKey = (key: string) => localStorage.removeItem(key)

// 监听其他标签页对本地存储的改动：storage 事件只在「其它」标签页触发，不会形成回写循环
export const onStorageChange = (handler: (key: string | null) => void) => {
  if (typeof window === 'undefined') return
  window.addEventListener('storage', (event) => handler(event.key))
}
