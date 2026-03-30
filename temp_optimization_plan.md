# 项目优化计划 - MuMuAINovel 视频与小说功能整合

> **文档状态**: 临时规划文档  
> **创建时间**: 2026-03-30  
> **版本**: v1.0  

---

## 任务概述

### 任务一：Video 移动端适配
**目标**: 使 `video/` 目录下的 AI 漫剧工场支持移动端访问

**现状分析**:
- 当前 `App.tsx` 中存在 `MobileWarning` 组件，直接阻止移动端访问
- 界面布局采用桌面端横向分栏设计（Sidebar + Workspace）
- 依赖的拖拽、复杂表格、九宫格等交互组件对移动端不友好
- 使用了 `lucide-react` 图标库，但未考虑移动端触摸交互优化

**核心挑战**:
1. **屏幕尺寸限制**: 分镜表格、九宫格预览、多栏布局在小屏设备上无法正常显示
2. **交互方式差异**: 桌面端的悬停提示、右键菜单、拖拽排序在移动端需重新设计
3. **性能考虑**: 视频预览、图片生成等高负载功能在移动设备上的性能限制
4. **输入方式**: 大量文本输入（剧本编辑、提示词编辑）在移动端的体验问题

---

### 任务二：纯浏览器本地化 AI 小说生成
**目标**: 将根目录 `backend/` 和 `frontend/` 的核心功能接入 `video/`，实现无需后端的纯浏览器端 AI 小说创作

**现状分析**:

**Backend 核心功能** (`backend/app/`):
```
api/                        # 24个 API 模块
├── projects.py            # 项目 CRUD
├── chapters.py            # 章节生成（核心）
├── outlines.py            # 大纲管理
├── characters.py          # 角色管理
├── wizard_stream.py       # AI 向导流式输出
└── ai_service.py          # AI 服务统一接口

services/                   # 业务服务层
├── ai_service.py          # AI 调用封装
├── prompt_service.py      # 提示词模板
├── chapter_context_service.py  # 章节上下文构建
├── memory_service.py      # 长期记忆系统
├── plot_analyzer.py       # 情节分析
└── ai_clients/            # OpenAI/Claude/Gemini 客户端

models/                     # 数据模型（SQLAlchemy）
├── project.py
├── chapter.py
├── character.py
└── memory.py
```

**Frontend 核心功能** (`frontend/src/`):
```
pages/                      # 27个页面
├── ProjectList.tsx        # 项目列表
├── Outline.tsx            # 大纲编辑
├── Chapters.tsx           # 章节管理
├── Characters.tsx         # 角色管理
└── ChapterReader.tsx      # 章节阅读

services/                   # API 服务层
store/                      # Zustand 状态管理
components/                 # 23个可复用组件
```

**Video 核心功能** (`video/`):
```
components/
├── StageScript/           # 剧本阶段（拆解、编辑）
├── StageAssets/           # 资产阶段（角色、场景）
├── StageDirector/         # 导演阶段（分镜、九宫格）
├── StageExport/           # 导出阶段
└── Dashboard.tsx          # 项目管理

services/
├── ai/                    # AI 服务适配器
├── storageService.ts      # localStorage 存储
└── promptTemplateService.ts  # 提示词模板
```

**技术架构差异**:

| 维度 | Backend/Frontend | Video |
|------|------------------|-------|
| 架构 | 前后端分离，需服务端 | 纯前端，浏览器本地运行 |
| 存储 | PostgreSQL/SQLite 数据库 | localStorage/IndexedDB |
| AI 调用 | 后端代理，保护 API Key | 用户直接配置 API Key |
| 状态管理 | 服务端 + Zustand | React Context + localStorage |
| 部署方式 | Docker/服务器部署 | 静态文件托管 |

---

## 需求理解

### 需求一：Video 移动端适配

**用户场景**:
- 创作者在移动设备上查看项目进度
- 在平板设备上进行轻量级剧本编辑
- 随时随地预览生成的视频内容

**功能分级**:

| 优先级 | 功能模块 | 移动端适配策略 |
|--------|----------|----------------|
| P0 | 项目列表/仪表盘 | 响应式布局，卡片式展示 |
| P0 | 视频预览/成片查看 | 全屏播放，竖屏适配 |
| P1 | 剧本查看/简单编辑 | 简化编辑器，大纲视图 |
| P1 | 角色库浏览 | 网格/列表切换，图片懒加载 |
| P2 | 分镜表查看 | 简化表格，时间线视图 |
| P3 | 导演工作台/九宫格 | 桌面端优先，可选适配 |
| P3 | 提示词复杂编辑 | 建议跳转桌面端 |

**技术方案**:
1. **响应式布局改造**:
   - Sidebar 改为底部 Tab Bar 或侧边抽屉
   - 工作区采用单列垂直布局
   - 断点设计: `sm: 640px`, `md: 768px`, `lg: 1024px`

2. **移动端专用组件**:
   ```
   components/mobile/
   ├── MobileSidebar.tsx
   ├── MobileShotList.tsx      # 简化分镜列表
   ├── MobileScriptEditor.tsx  # 移动端剧本编辑
   └── MobilePlayer.tsx        # 移动端播放器
   ```

3. **交互适配**:
   - 悬停提示 → 长按菜单或底部 Sheet
   - 拖拽排序 → 长按拖动或上下按钮
   - 右键菜单 → 更多操作按钮 + Sheet

---

### 需求二：浏览器本地化 AI 小说生成

**用户场景**:
- 用户不想部署后端服务，希望开箱即用
- 保护隐私，数据完全存储在本地浏览器
- 将小说创作与视频生成功能无缝衔接

**功能整合规划**:

**第一阶段：数据层适配 (Data Layer)**

将后端数据库模型转换为浏览器存储方案:

```typescript
// video/services/localStorage/
├── db.ts                    # IndexedDB 封装 (Dexie.js)
├── models/
│   ├── project.ts           # 项目模型
│   ├── chapter.ts           # 章节模型
│   ├── character.ts         # 角色模型
│   └── outline.ts           # 大纲模型
└── migrations.ts            # 数据迁移脚本
```

**数据映射关系**:

| Backend Model | Browser Storage | 关系 |
|---------------|-----------------|------|
| Project | IndexedDB: projects | 1:N → chapters |
| Chapter | IndexedDB: chapters | 关联 project_id |
| Character | IndexedDB: characters | 关联 project_id |
| Outline | IndexedDB: outlines | 关联 project_id |
| Memory | IndexedDB: memories | 长期记忆存储 |

**第二阶段：服务层迁移 (Service Layer)**

将后端 AI 服务迁移到浏览器端:

```typescript
// video/services/novelAI/
├── aiClient.ts              # 浏览器端 AI 客户端
├── promptService.ts         # 提示词服务（从 backend 移植）
├── chapterService.ts        # 章节生成服务
├── contextBuilder.ts        # 上下文构建器
├── memoryService.ts         # 本地记忆管理
└── types.ts                 # 类型定义
```

**关键移植点**:
1. **AI 调用方式**: 后端 `ai_service.py` → 浏览器端直接调用 OpenAI API
2. **提示词模板**: 复用 `backend/app/services/prompt_service.py` 逻辑
3. **上下文构建**: 移植 `chapter_context_service.py` 的上下文算法
4. **长期记忆**: 简化为 IndexedDB 本地存储

**第三阶段：UI 层整合 (UI Layer)**

在 video 中新增小说创作模块:

```
video/components/
├── NovelWorkspace/          # 小说工作区
│   ├── ProjectList.tsx      # 小说项目列表
│   ├── NovelEditor.tsx      # 章节编辑器
│   ├── CharacterManager.tsx # 角色管理
│   ├── OutlineEditor.tsx    # 大纲编辑
│   └── AIAssistant.tsx      # AI 助手面板
│
└── VideoWorkspace/          # 现有视频工作区
    ├── StageScript/
    ├── StageAssets/
    └── StageDirector/
```

**工作流整合**:

```
┌─────────────────────────────────────────────────────────────┐
│                      项目创建                                │
│                    (Novel + Video)                          │
└─────────────────────────────────────────────────────────────┘
                              │
          ┌───────────────────┴───────────────────┐
          ▼                                       ▼
┌───────────────────────┐           ┌───────────────────────────┐
│    小说创作流程        │           │      视频生成流程          │
│                       │           │                           │
│ 1. 创建大纲           │           │ 1. 剧本拆解（基于小说）    │
│ 2. 生成章节           │ ────────► │ 2. 角色定妆               │
│ 3. 角色设计           │           │ 3. 分镜设计               │
│ 4. AI 续写/润色       │           │ 4. 视频生成               │
│ 5. 导出剧本           │           │ 5. 成片导出               │
└───────────────────────┘           └───────────────────────────┘
```

---

## 下一步方案

### 阶段规划

#### Phase 1: 基础准备 (1-2 周)

**Video 移动端 - 基础工作**:
```bash
# 1. 添加响应式样式系统
cd video
npm install tailwindcss @tailwindcss/postcss

# 2. 创建移动端组件目录
mkdir -p components/mobile

# 3. 添加移动端检测 Hook
# hooks/useMobileDetect.ts
```

**浏览器本地化 - 基础工作**:
```bash
# 1. 添加 IndexedDB 封装库
npm install dexie

# 2. 创建本地存储服务目录
mkdir -p services/localStorage
mkdir -p services/novelAI

# 3. 迁移后端类型定义
# 将 backend/app/schemas/ 转换为 TypeScript 类型
```

#### Phase 2: Video 移动端适配 (2-3 周)

**Week 1: 布局响应式改造**
- [ ] 分析现有布局，确定断点策略
- [ ] 改造 `App.tsx` 路由，添加移动端检测
- [ ] 创建 `MobileSidebar` 组件（底部 Tab Bar）
- [ ] 改造 `Dashboard.tsx` 为响应式布局

**Week 2: 核心功能移动端化**
- [ ] 创建 `MobileProjectList` 组件
- [ ] 创建 `MobileScriptViewer` 组件（剧本查看）
- [ ] 创建 `MobileShotList` 组件（简化分镜表）
- [ ] 添加移动端播放器优化

**Week 3: 交互适配**
- [ ] 添加触摸手势支持（左滑返回、下拉刷新）
- [ ] 改造拖拽组件为移动端友好版本
- [ ] 添加长按菜单替代右键菜单
- [ ] 测试并修复移动端兼容性问题

#### Phase 3: 小说功能浏览器本地化 (3-4 周)

**Week 1: 数据层迁移**
- [ ] 设计 IndexedDB Schema（基于后端模型）
- [ ] 创建 `services/localStorage/db.ts` 封装
- [ ] 迁移 Project、Chapter、Character 模型
- [ ] 实现数据导入/导出功能（JSON/Zip）

**Week 2: AI 服务迁移**
- [ ] 创建 `services/novelAI/aiClient.ts`（浏览器直接调用 API）
- [ ] 移植后端提示词模板逻辑
- [ ] 实现基础章节生成功能
- [ ] 添加 API Key 本地存储加密

**Week 3: 上下文与记忆系统**
- [ ] 移植 `chapter_context_service.py` 上下文算法
- [ ] 实现本地长期记忆存储
- [ ] 创建简化版情节分析功能
- [ ] 集成 AI 向导流式输出

**Week 4: UI 层开发**
- [ ] 创建 `NovelWorkspace` 工作区
- [ ] 开发 `NovelProjectList` 页面
- [ ] 开发 `ChapterEditor` 编辑器
- [ ] 开发 `CharacterManager` 角色管理
- [ ] 添加工作区切换（小说 ⇄ 视频）

#### Phase 4: 功能整合 (2 周)

**Week 1: 工作流衔接**
- [ ] 实现小说到视频的剧本自动转换
- [ ] 角色数据共享（小说角色 → 视频角色库）
- [ ] 剧本数据同步

**Week 2: 测试与优化**
- [ ] 端到端测试
- [ ] 性能优化（大数据量 IndexedDB 优化）
- [ ] 添加离线支持（Service Worker）

---

### 技术选型建议

| 模块 | 推荐方案 | 理由 |
|------|----------|------|
| 移动端响应式 | Tailwind CSS | 与现有样式系统兼容 |
| 浏览器存储 | Dexie.js (IndexedDB) | API 友好，支持 Promise |
| 移动端手势 | @use-gesture/react | React 生态兼容 |
| 移动端 UI | Ant Design Mobile | 与现有 Ant Design 风格统一 |
| 状态管理 | 继续使用 Context | 避免引入复杂状态管理 |
| AI 调用 | 直接 fetch API | 无需后端代理，简单直接 |

### 文件结构规划

```
video/
├── components/
│   ├── mobile/                 # 移动端专用组件
│   │   ├── MobileSidebar.tsx
│   │   ├── MobileProjectList.tsx
│   │   └── MobileScriptViewer.tsx
│   │
│   ├── NovelWorkspace/         # 小说工作区
│   │   ├── ProjectList.tsx
│   │   ├── ChapterEditor.tsx
│   │   ├── CharacterManager.tsx
│   │   ├── OutlineEditor.tsx
│   │   └── AIAssistant.tsx
│   │
│   └── VideoWorkspace/         # 视频工作区（现有）
│       ├── StageScript/
│       ├── StageAssets/
│       └── StageDirector/
│
├── services/
│   ├── localStorage/           # 本地存储层
│   │   ├── db.ts              # Dexie 实例
│   │   ├── models/
│   │   │   ├── project.ts
│   │   │   ├── chapter.ts
│   │   │   └── character.ts
│   │   └── migrations.ts
│   │
│   ├── novelAI/                # 小说 AI 服务
│   │   ├── aiClient.ts
│   │   ├── promptService.ts
│   │   ├── chapterService.ts
│   │   ├── contextBuilder.ts
│   │   └── memoryService.ts
│   │
│   └── videoAI/                # 现有视频 AI 服务
│
├── hooks/
│   ├── useMobileDetect.ts      # 移动端检测
│   ├── useLocalStorage.ts      # 本地存储 Hook
│   └── useNovelAI.ts           # 小说 AI Hook
│
├── utils/
│   ├── responsive.ts           # 响应式工具
│   ├── mobileGestures.ts       # 手势处理
│   └── dataMigration.ts        # 数据迁移工具
│
└── types/
    ├── novel.ts                # 小说相关类型
    └── video.ts                # 视频相关类型
```

### 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| IndexedDB 存储限制 | 高 | 定期导出、数据压缩、分片存储 |
| 移动端性能瓶颈 | 中 | 懒加载、虚拟列表、Web Worker |
| AI API Key 安全 | 高 | 本地加密存储、短期有效 Token |
| 数据迁移丢失 | 中 | 备份机制、导入导出功能 |
| 功能开发周期 | 中 | 分阶段交付，MVP 先行 |

---

## 优先级建议

### 短期（1-2 周）
1. ✅ 完成移动端基础适配（项目列表、播放器）
2. ✅ 完成本地存储层设计（IndexedDB Schema）
3. ✅ 创建临时文档索引

### 中期（3-6 周）
4. 完成小说创作核心功能（项目、章节、角色）
5. 完成 AI 服务浏览器本地化
6. 完成移动端核心功能适配

### 长期（6-8 周）
7. 小说与视频工作流整合
8. 离线支持与性能优化
9. 端到端测试与发布

---

*文档结束*
