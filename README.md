# 资源拆包站

登记模块拆包记录，核对分片前后的加载体积与下载耗时变化。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   ├── src/domain/handover.ts     离线工作位交接：交班号、签发权、两处访问范围
│   ├── src/offline/register.ts    注册离线外壳（Service Worker）
│   ├── public/sw.js          已访问页面的本机缓存，断网后同浏览器可冷开
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 模块登记 | `module` | 模块登记 | 模块路径、导出符号、依赖数量 |
| 拆分策略 | `split` | 拆分策略 | 策略名称、分割依据、产出数量 |
| 导入图谱 | `imports` | 导入图谱 | 源模块、目标模块、导入方式 |
| 公共抽离 | `shared` | 公共抽离 | 抽离模块、复用次数、抽离体积 |
| 供应商库 | `vendor` | 供应商库 | 库名、版号、按需状态 |
| 入口清单 | `entry` | 入口清单 | 入口路径、挂载路由、首次加载 |
| 动态导入 | `dynamic` | 动态导入 | 目标模块、导入条件、触发方式 |
| 体积统计 | `size` | 体积统计 | 分片编号、压缩前、压缩后 |
| 死码检测 | `dead` | 死码检测 | 文件路径、函数名、引用链 |
| 循环依赖 | `cycled` | 循环依赖 | 起始模块、循环路径、依赖长度 |
| CSS抽离 | `extract` | CSS抽离 | 样式文件、提取规则、生成路径 |
| 文件名哈希 | `hashes` | 文件名哈希 | 原始路径、哈希算法、指纹字符 |
| 运行时块 | `runtime` | 运行时块 | 块标识、包含清单、更新标记 |
| 异步分块 | `async_chunk` | 异步分块 | 分块名称、触发路由、预加载标记 |
| 源码映射 | `sourcemap` | 源码映射 | 源映射文件、映射类型、覆盖模块 |
| 拆包报告 | `report2` | 拆包报告 | 报告标题、分析版本、改善建议 |
| 版本对比 | `compare2` | 版本对比 | 基准版本、对比版本、体积差异 |
| 压缩实验 | `brotli` | 压缩实验 | 算法名称、原体积、压缩体积 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `chunk-station:entries` 这一项，或调用 `resetModule(模块)`。

## 离线与交接

- 图册 `/desk.html` 和工作台访问过的资源会留在本机缓存里。断网后**同一浏览器**（同一份配置、
  同一浏览会话）里的空白标签页仍能冷开图册并看到三段；换无痕窗口或另一份浏览器配置时没有
  缓存，仍然显示无法访问。
- 入口清单页面带「离线工作位交接」面板：一个交班号关联原工作位与接班工作位，一次巡查只允许
  一个工作位继续签发新的访问结果。
- 正常网络下原工作位可签发、可续期。接手确认一旦受理，签发权移交接班工作位；如果对方还没
  真正冷开图册，本次受理只进入等待状态，回执会写明没有把第二台判成已可访问，原工作位仍可读
  历史但不能再用旧资格续期或签发新结果。
- 接班工作位恢复网络后真正打开图册（访问记录按标签页工作位落盘），再按同一交班号继续确认，
  才获得签发权；两个工作位实际签发的范围分别留在办件里。
- 交接办件存于 `chunk-station:handover-v1`，图册访问记录存于 `chunk-station:atlas-visits`。
