import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import { registerOfflineShell } from './offline/register'

const app = createApp(App)
app.use(router)
app.mount('#app')

// 已访问过的页面留在本机，断网后同一浏览器的空白标签页仍可冷开。
registerOfflineShell()
