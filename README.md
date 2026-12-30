# Nebula Player · 桌面音频播放器

> 桌面音频播放器课程实验项目 —— Electron + Web Audio API，MVC 分层架构，含自动化测试与免安装打包。

**仓库地址**：https://github.com/wfmomota/nebula-player ｜ 版本标签 `v1.0.0`

![主界面](docs/screenshot-main.png)

## 功能特性

- 打开本地音频文件（MP3 / WAV / OGG / FLAC / M4A），支持菜单、按钮、拖拽、`Ctrl+O`
- 播放 / 暂停 / 停止 显式状态机（空闲 · 播放中 · 暂停 · 停止）
- 内置 4 首原创合成演示曲目（Web Audio 实时合成，带逐句同步歌词），零素材即可试听
- 播放列表：添加 / 删除 / 清空 / 搜索 / 收藏 / 高亮当前曲目 / 自动下一首 / 随机与循环
- 进度条拖动跳转（悬停预览时间），音量滑块与静音恢复
- 5 段均衡器（60Hz–12kHz，5 种预设）
- 实时频谱可视化、4 套主题色、迷你模式、全局媒体键
- 运行日志面板（`时间 级别 事件 详情` 格式）
- 音频引擎双通道：Web Audio 实时合成 + WAV 离线渲染兼容通道

## 技术栈

| 组件 | 版本 |
| --- | --- |
| Electron | 33.4.11 |
| Node.js | 22.22.2 |
| Web Audio API | Chromium 内置（AudioContext / OfflineAudioContext / AnalyserNode / BiquadFilterNode） |
| electron-builder | 25.1.8（portable 单文件打包） |
| 操作系统 | Windows 11 (10.0.26200) |

## 架构（MVC）

```
music-player/
├── index.html                  # View 骨架：布局、样式、模块加载
├── src/
│   ├── model/                  # Model：状态、数据、音频引擎（不碰 DOM）
│   │   ├── player-state.js     #   播放器状态机与转换表
│   │   ├── playlist.js         #   播放列表数据结构
│   │   ├── audio-engine.js     #   音频引擎封装（Web Audio / <audio>）
│   │   ├── demo-songs.js       #   内置演示曲目 + WAV 离线渲染
│   │   └── logger.js           #   日志器
│   ├── view/
│   │   └── view.js             # View：DOM 渲染、频谱、Toast（不含业务逻辑）
│   └── controller/
│       └── controller.js       # Controller：事件绑定、状态机驱动、协调 Model/View
├── desktop/                    # Electron 桌面封装与打包配置
│   ├── main.js                 #   主进程：无边框窗口、全局媒体键
│   ├── preload.js              #   contextBridge 窗口控制
│   ├── package.json            #   electron-builder 配置
│   └── 启动播放器.vbs           #   Windows 静默启动器
├── assets/                     # 原创音频素材（WAV + MP3）
├── tests/smoke.mjs             # 自动化冒烟测试（CDP 驱动真实 Electron 窗口，T01–T09）
├── tools/                      # 素材生成与截图脚本
└── docs/                       # 实验报告、架构决策记录、截图
```

事件流：`用户操作 → 事件回调(Controller) → 状态机校验 → Model 更新 → View 刷新`

## 快速开始

```bash
# 1) 直接运行桌面开发版
cd desktop
npm install
npm start            # 或双击 desktop/启动播放器.vbs

# 2) 浏览器直接打开
#    双击根目录 index.html

# 3) 运行自动化测试（需已安装 desktop 依赖）
node tests/smoke.mjs

# 4) 打包免安装单文件 exe
cd desktop
npx electron-builder --win portable   # 产物：desktop/dist/NebulaPlayer-Portable.exe
```

> 注意：若终端环境中存在 `ELECTRON_RUN_AS_NODE=1` 变量，启动前请先 `unset ELECTRON_RUN_AS_NODE`（启动脚本与测试脚本已自动处理）。

## 文档

- [实验报告](docs/实验报告.md)
- [架构决策记录](docs/架构决策记录.md)
- [测试输出](docs/test-output.txt)

## 音频素材版权

`assets/` 下所有音频均由 `tools/generate-assets.mjs` 使用代码合成，为原创内容，无版权风险。
