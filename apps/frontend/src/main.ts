// 应用入口：创建 Vue 实例，注册全局图标、Pinia 与路由，并在挂载前启动实时通道。
// 图标按需注册，避免整包引入；函数式调用的 Message/MessageBox 需单独引样式。
import { createApp } from 'vue'
// 只引入项目实际用到的图标，避免把整套图标打进包里
import { EditPen, Message, Upload } from '@element-plus/icons-vue'
// Element Plus 组件改为按需引入，消息与弹框是函数式调用，需手动引入样式
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import './style.css'
import App from './App.vue'
import router from './router'
import pinia from './stores'
import { startRealtime } from './realtime'

const app = createApp(App)

// 模板中直接使用 <EditPen /> 等图标，需要注册为全局组件
const icons = { EditPen, Message, Upload }
for (const [name, component] of Object.entries(icons)) {
  app.component(name, component)
}

app.use(pinia).use(router)

// 实时通道尽早建立，页面数据更新不依赖手动刷新
startRealtime()

app.mount('#app')
