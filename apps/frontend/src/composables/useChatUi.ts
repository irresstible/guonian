// 移动端聊天会话态：会话展开时隐藏底部 TabBar，让输入区贴住屏幕底部。
// 模块级单例：ChatView 监听会话开关写入，AppTabBar 读取后决定是否让位。
// 离开聊天页由 ChatView 在卸载时复位，避免其他页面 TabBar 仍被隐藏。
import { ref } from 'vue'

export const chatConversationOpen = ref(false)
