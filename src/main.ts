import { createApp } from 'vue'
// 只引入项目实际用到的图标，避免把整套图标打进包里
import { EditPen, Menu, Message, Upload } from '@element-plus/icons-vue'
// Element Plus 组件改为按需引入，消息与弹框是函数式调用，需手动引入样式
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import './style.css'
import App from './App.vue'
import router from './router'
import pinia from './stores'

const app = createApp(App)

// 模板中直接使用 <Menu /> 等图标，需要注册为全局组件
const icons = { EditPen, Menu, Message, Upload }
for (const [name, component] of Object.entries(icons)) {
  app.component(name, component)
}

app.use(pinia).use(router)

app.mount('#app')
