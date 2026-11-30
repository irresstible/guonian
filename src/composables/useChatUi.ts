// 移动端聊天会话态：会话展开时隐藏底部 TabBar，让输入区贴住屏幕底部
// 模块级单例：ChatView 写入，AppTabBar 读取
import { ref } from 'vue'

export const chatConversationOpen = ref(false)
