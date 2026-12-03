// 全局 WebSocket 实时通道：自动重连 + 心跳。
// 业务 store 通过 onRealtime 订阅事件，按类型增量更新各自的本地数据。
export interface RealtimeEvent {
  // sync 是本地合成的伪事件：每次连接建立后触发，用于补齐断线期间的数据
  type: 'wish' | 'album' | 'chat' | 'friend' | 'notification' | 'sync'
  // typing / nudge 只做即时广播，不落库
  action: 'created' | 'updated' | 'deleted' | 'revoked' | 'read' | 'typing' | 'nudge'
  actor?: number | null
  data?: unknown
}

type Listener = (event: RealtimeEvent) => void

const listeners = new Set<Listener>()

let socket: WebSocket | null = null
let started = false
let retry = 0
let reconnectTimer: number | undefined
let pingTimer: number | undefined

const endpoint = () =>
  `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/v1/realtime`

const stopPing = () => {
  if (pingTimer !== undefined) {
    window.clearInterval(pingTimer)
    pingTimer = undefined
  }
}

// 心跳：服务端回 pong，顺便探测断线
const startPing = () => {
  stopPing()
  pingTimer = window.setInterval(() => {
    if (socket?.readyState === WebSocket.OPEN) socket.send('ping')
  }, 45_000)
}

const dispatch = (event: RealtimeEvent) => {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch (error) {
      console.error('[realtime] 监听器执行失败', error)
    }
  }
}

const scheduleReconnect = () => {
  if (!started) return
  const delay = Math.min(1000 * 2 ** retry, 30_000)
  retry += 1
  // 加 30% 抖动：网络恢复时避免大量客户端同时重连造成二次拥塞
  const jittered = Math.round(delay * (0.85 + Math.random() * 0.3))
  window.clearTimeout(reconnectTimer)
  reconnectTimer = window.setTimeout(connect, jittered)
}

function connect() {
  if (!started) return
  if (socket && socket.readyState !== WebSocket.CLOSED) return

  let ws: WebSocket
  try {
    ws = new WebSocket(endpoint())
  } catch {
    scheduleReconnect()
    return
  }
  socket = ws

  ws.onopen = () => {
    retry = 0
    startPing()
    dispatch({ type: 'sync', action: 'updated' })
  }
  ws.onmessage = (message) => {
    if (typeof message.data !== 'string' || message.data === 'pong') return
    try {
      dispatch(JSON.parse(message.data) as RealtimeEvent)
    } catch {
      // 非 JSON 消息直接忽略
    }
  }
  ws.onclose = () => {
    stopPing()
    if (socket === ws) socket = null
    scheduleReconnect()
  }
  ws.onerror = () => ws.close()
}

// 应用启动时调用；游客也连接，用于接收祝福墙/相册的公开更新
export const startRealtime = () => {
  if (started) return
  started = true
  connect()
  window.addEventListener('online', connect)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) connect()
  })
}

// 登录态变化后重连：聊天等定向事件依赖握手时的身份
export const restartRealtime = () => {
  if (!started) return
  retry = 0
  window.clearTimeout(reconnectTimer)
  const old = socket
  socket = null
  if (old) {
    old.onclose = null
    old.close()
  }
  connect()
}

// 订阅实时事件，返回取消订阅函数
export const onRealtime = (listener: Listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
