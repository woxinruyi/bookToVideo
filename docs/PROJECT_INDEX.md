# MuMuAINovel 项目文件索引

## 项目概述

**MuMuAINovel** 是一个基于 AI 的智能小说创作助手，采用前后端分离架构。

- **技术栈**: FastAPI (后端) + React + TypeScript + Vite (前端)
- **数据库**: PostgreSQL (生产环境) / SQLite (开发环境)
- **AI 服务**: OpenAI / Gemini / Claude

---

## 项目结构图

```
yiweiMuMuAINovel-main/
│
├── .github/                    # GitHub 工作流配置
│
├── backend/                    # 后端服务 (Python FastAPI)
│   ├── alembic/               # 数据库迁移工具
│   │   ├── postgres/          # PostgreSQL 迁移脚本
│   │   └── sqlite/            # SQLite 迁移脚本
│   │
│   ├── app/                   # 应用主代码
│   │   ├── api/               # API 路由端点
│   │   ├── constants/         # 常量定义
│   │   ├── middleware/        # 中间件
│   │   ├── models/            # 数据库模型 (ORM)
│   │   ├── mcp/               # MCP (Model Context Protocol) 模块
│   │   ├── schemas/           # Pydantic 数据验证模式
│   │   ├── services/          # 业务逻辑服务
│   │   ├── utils/             # 工具函数
│   │   ├── config.py          # 应用配置管理
│   │   ├── database.py        # 数据库连接管理
│   │   ├── logger.py          # 日志配置
│   │   ├── main.py            # FastAPI 应用入口
│   │   ├── init_relationship_types.py  # 关系类型初始化
│   │   ├── user_manager.py    # 用户管理
│   │   └── user_password.py   # 密码管理
│   │
│   ├── scripts/               # 工具脚本
│   ├── libs/                  # Python 依赖包 (本地安装)
│   ├── requirements.txt       # Python 依赖列表
│   ├── .env.example           # 环境变量示例
│   └── Dockerfile             # 后端 Docker 构建
│
├── frontend/                  # 前端应用 (React + TypeScript)
│   ├── src/                   # 源代码
│   │   ├── components/        # React 组件
│   │   ├── config/            # 配置文件
│   │   ├── pages/             # 页面组件
│   │   ├── services/          # API 服务
│   │   ├── store/             # Zustand 状态管理
│   │   ├── theme/             # 主题配置
│   │   ├── types/             # TypeScript 类型定义
│   │   ├── utils/             # 工具函数
│   │   ├── assets/            # 静态资源
│   │   ├── App.tsx            # 应用根组件
│   │   ├── main.tsx           # 应用入口
│   │   └── index.css          # 全局样式
│   │
│   ├── public/                # 公共静态资源
│   ├── node_modules/          # Node.js 依赖
│   ├── package.json           # 前端依赖配置
│   ├── vite.config.ts         # Vite 构建配置
│   ├── tsconfig.json          # TypeScript 配置
│   └── index.html             # 入口 HTML
│
├── docs/                      # 文档文件夹
├── video/                     # 视频处理模块
├── images/                    # 图片资源
├── docker-compose.yml         # Docker Compose 配置
├── .env                       # 环境变量
├── .gitignore                 # Git 忽略规则
├── README.md                  # 项目说明文档
└── LICENSE                    # 开源许可证
```

---

## 根目录文件详解

| 文件/文件夹 | 作用 | 重要性 |
|------------|------|--------|
| `.dockerignore` | Docker 构建时忽略的文件列表 | 中 |
| `.env` | 环境变量配置 (API密钥、数据库等) | 高 |
| `.gitignore` | Git 版本控制忽略规则 | 高 |
| `docker-compose.yml` | Docker 多容器编排配置 | 高 |
| `Dockerfile` | Docker 镜像构建配置 | 高 |
| `LICENSE` | GPL v3 开源许可证 | 中 |
| `README.md` | 项目说明和使用指南 | 高 |
| `temp_run_documentation.md` | 临时运行文档 | 低 |

---

## 后端文件详解 (backend/)

### 配置文件

| 文件 | 路径 | 作用 |
|------|------|------|
| `requirements.txt` | `backend/` | Python 依赖包列表 |
| `.env.example` | `backend/` | 环境变量示例模板 |
| `Dockerfile` | `backend/` | 后端服务 Docker 构建 |

### 应用入口与配置

| 文件 | 路径 | 作用 |
|------|------|------|
| `main.py` | `backend/app/` | FastAPI 应用主入口，生命周期管理 |
| `config.py` | `backend/app/` | 应用配置管理，环境变量读取 |
| `database.py` | `backend/app/` | 数据库连接和会话管理 |
| `logger.py` | `backend/app/` | Uvicorn 风格日志配置 |

### API 路由端点 (backend/app/api/)

| 文件 | 作用 | 端点前缀 |
|------|------|----------|
| `auth.py` | 认证相关 (登录、注册、OAuth) | `/api/auth` |
| `projects.py` | 项目管理 CRUD | `/api/projects` |
| `outlines.py` | 大纲管理 | `/api/outlines` |
| `chapters.py` | 章节管理 | `/api/chapters` |
| `characters.py` | 角色管理 | `/api/characters` |
| `organizations.py` | 组织管理 | `/api/organizations` |
| `relationships.py` | 角色关系管理 | `/api/relationships` |
| `careers.py` | 职业等级体系 | `/api/careers` |
| `foreshadows.py` | 伏笔管理 | `/api/foreshadows` |
| `memories.py` | 记忆系统 | `/api/memories` |
| `settings.py` | 系统设置 | `/api/settings` |
| `users.py` | 用户管理 | `/api/users` |
| `admin.py` | 管理员功能 | `/api/admin` |
| `wizard_stream.py` | AI 向导流式输出 | `/api/wizard` |
| `book_import.py` | 书籍导入 | `/api/book-import` |
| `prompt_templates.py` | 提示词模板 | `/api/prompt-templates` |
| `prompt_workshop.py` | 提示词工坊 | `/api/prompt-workshop` |
| `mcp_plugins.py` | MCP 插件管理 | `/api/mcp-plugins` |
| `project_covers.py` | 项目封面 | `/api/project-covers` |
| `writing_styles.py` | 写作风格 | `/api/writing-styles` |
| `inspiration.py` | 灵感模式 | `/api/inspiration` |
| `polish.py` | 文本润色 | `/api/polish` |
| `changelog.py` | 更新日志 | `/api/changelog` |
| `common.py` | 通用工具 | `/api/common` |

### 数据模型 (backend/app/models/)

| 文件 | 作用 |
|------|------|
| `__init__.py` | 模型导出集合 |
| `user.py` | 用户模型 |
| `project.py` | 项目模型 |
| `outline.py` | 大纲模型 |
| `chapter.py` | 章节模型 |
| `character.py` | 角色模型 |
| `relationship.py` | 关系模型 |
| `career.py` | 职业模型 |
| `organization.py` | 组织模型 |
| `foreshadow.py` | 伏笔模型 |
| `memory.py` | 记忆模型 |
| `writing_style.py` | 写作风格模型 |
| `settings.py` | 系统设置模型 |
| `prompt_template.py` | 提示词模板模型 |
| `prompt_workshop.py` | 提示词工坊模型 |
| `mcp_plugin.py` | MCP 插件模型 |
| `generation_history.py` | 生成历史模型 |
| `batch_generation_task.py` | 批量生成任务模型 |
| `regeneration_task.py` | 重写任务模型 |
| `analysis_task.py` | 分析任务模型 |
| `project_default_style.py` | 项目默认风格模型 |

### 数据验证模式 (backend/app/schemas/)

| 文件 | 作用 |
|------|------|
| `project.py` | 项目数据验证 |
| `chapter.py` | 章节数据验证 |
| `character.py` | 角色数据验证 |
| `outline.py` | 大纲数据验证 |
| `relationship.py` | 关系数据验证 |
| `career.py` | 职业数据验证 |
| `foreshadow.py` | 伏笔数据验证 |
| `settings.py` | 设置数据验证 |
| `writing_style.py` | 写作风格验证 |
| `prompt_template.py` | 提示词模板验证 |
| `prompt_workshop.py` | 提示词工坊验证 |
| `book_import.py` | 书籍导入验证 |
| `import_export.py` | 导入导出验证 |
| `mcp_plugin.py` | MCP 插件验证 |
| `regeneration.py` | 重写任务验证 |
| `polish.py` | 润色验证 |

### 业务服务 (backend/app/services/)

| 文件/目录 | 作用 |
|-----------|------|
| `ai_service.py` | AI 服务核心 |
| `ai_clients/` | AI 客户端实现 |
| `ai_providers/` | AI 提供商适配 |
| `prompt_service.py` | 提示词服务 |
| `chapter_context_service.py` | 章节上下文服务 |
| `memory_service.py` | 记忆系统服务 |
| `plot_analyzer.py` | 情节分析服务 |
| `foreshadow_service.py` | 伏笔管理服务 |
| `career_service.py` | 职业等级服务 |
| `book_import_service.py` | 书籍导入服务 |
| `import_export_service.py` | 数据导入导出 |
| `cover_generation_service.py` | 封面生成 |
| `cover_providers/` | 封面提供商 |
| `character_state_update_service.py` | 角色状态更新 |
| `auto_character_service.py` | 自动生成角色 |
| `auto_organization_service.py` | 自动生成组织 |
| `plot_expansion_service.py` | 情节扩展 |
| `chapter_regenerator.py` | 章节重写 |
| `txt_parser_service.py` | TXT 解析 |
| `json_helper.py` | JSON 辅助 |
| `oauth_service.py` | OAuth 服务 |
| `email_service.py` | 邮件服务 |
| `workshop_client.py` | 工坊客户端 |
| `mcp_tools_loader.py` | MCP 工具加载 |
| `mcp_test_service.py` | MCP 测试服务 |
| `ai_config.py` | AI 配置 |
| `ai_metrics.py` | AI 指标监控 |

### MCP 模块 (backend/app/mcp/)

| 文件 | 作用 |
|------|------|
| `__init__.py` | MCP 模块入口 |
| `config.py` | MCP 配置 |
| `facade.py` | MCP 外观模式实现 |
| `status_sync.py` | MCP 状态同步 |

### 中间件 (backend/app/middleware/)

| 文件 | 作用 |
|------|------|
| `auth_middleware.py` | 认证中间件 |
| `request_id.py` | 请求 ID 追踪 |

### 数据库迁移 (backend/alembic/)

| 目录 | 作用 |
|------|------|
| `postgres/` | PostgreSQL 迁移版本 |
| `sqlite/` | SQLite 迁移版本 |
| `README` | 迁移说明文档 |

### 脚本工具 (backend/scripts/)

| 文件 | 作用 |
|------|------|
| `entrypoint.sh` | Docker 容器入口脚本 |
| `init_postgres.sql` | PostgreSQL 初始化 SQL |
| `migrate.py` | 数据库迁移脚本 |
| `setup_postgres.py` | PostgreSQL 设置脚本 |

---

## 前端文件详解 (frontend/)

### 配置与入口文件

| 文件 | 路径 | 作用 |
|------|------|------|
| `package.json` | `frontend/` | 依赖配置 |
| `vite.config.ts` | `frontend/` | Vite 构建配置 |
| `tsconfig.json` | `frontend/` | TypeScript 配置 |
| `index.html` | `frontend/` | 入口 HTML |
| `eslint.config.js` | `frontend/` | ESLint 配置 |

### 应用入口 (frontend/src/)

| 文件 | 作用 |
|------|------|
| `main.tsx` | React 应用入口 |
| `App.tsx` | 应用根组件，路由配置 |
| `App.css` | 应用样式 |
| `index.css` | 全局 CSS 样式 |

### 页面组件 (frontend/src/pages/)

| 文件 | 作用 | 路由 |
|------|------|------|
| `Login.tsx` | 登录页面 | `/login` |
| `AuthCallback.tsx` | OAuth 回调 | `/auth/callback` |
| `ProjectList.tsx` | 项目列表 | `/projects` |
| `ProjectDetail.tsx` | 项目详情 | `/projects/:id` |
| `ProjectWizardNew.tsx` | AI 创建向导 | `/wizard` |
| `BookshelfPage.tsx` | 书架页面 | `/bookshelf` |
| `Outline.tsx` | 大纲编辑 | `/outline/:id` |
| `Chapters.tsx` | 章节管理 | `/chapters/:id` |
| `ChapterReader.tsx` | 章节阅读器 | `/read/:id` |
| `ChapterAnalysis.tsx` | 章节分析 | `/analysis/:id` |
| `Characters.tsx` | 角色管理 | `/characters/:id` |
| `Relationships.tsx` | 关系管理 | `/relationships/:id` |
| `RelationshipGraph.tsx` | 关系图谱 | `/graph/:id` |
| `Organizations.tsx` | 组织管理 | `/organizations/:id` |
| `Careers.tsx` | 职业体系 | `/careers/:id` |
| `Foreshadows.tsx` | 伏笔管理 | `/foreshadows/:id` |
| `WorldSetting.tsx` | 世界观设定 | `/world/:id` |
| `WritingStyles.tsx` | 写作风格 | `/styles/:id` |
| `PromptTemplates.tsx` | 提示词模板 | `/templates/:id` |
| `PromptWorkshop.tsx` | 提示词工坊 | `/workshop` |
| `MCPPlugins.tsx` | MCP 插件 | `/mcp/:id` |
| `Inspiration.tsx` | 灵感模式 | `/inspiration/:id` |
| `BookImport.tsx` | 书籍导入 | `/import/:id` |
| `Settings.tsx` | 个人设置 | `/settings` |
| `SystemSettings.tsx` | 系统设置 | `/admin/settings` |
| `UserManagement.tsx` | 用户管理 | `/admin/users` |
| `Sponsor.tsx` | 赞助页面 | `/sponsor` |

### 公共组件 (frontend/src/components/)

| 文件 | 作用 |
|------|------|
| `AIProjectGenerator.tsx` | AI 项目生成器 |
| `AnnotatedText.tsx` | 带注释的文本 |
| `AnnouncementModal.tsx` | 公告弹窗 |
| `AppFooter.tsx` | 应用页脚 |
| `CardStyles.tsx` | 卡片样式 |
| `ChangelogFloatingButton.tsx` | 更新日志悬浮按钮 |
| `ChangelogModal.tsx` | 更新日志弹窗 |
| `ChapterAnalysis.tsx` | 章节分析组件 |
| `ChapterContentComparison.tsx` | 内容对比 |
| `ChapterReader.tsx` | 章节阅读组件 |
| `ChapterRegenerationModal.tsx` | 章节重写弹窗 |
| `CharacterCard.tsx` | 角色卡片 |
| `CharacterCareerCard.tsx` | 角色职业卡片 |
| `ExpansionPlanEditor.tsx` | 扩展计划编辑器 |
| `FloatingIndexPanel.tsx` | 悬浮索引面板 |
| `MemorySidebar.tsx` | 记忆侧边栏 |
| `PartialRegenerateModal.tsx` | 局部重写弹窗 |
| `PartialRegenerateToolbar.tsx` | 局部重写工具栏 |
| `ProtectedRoute.tsx` | 受保护路由 |
| `SSELoadingOverlay.tsx` | SSE 加载遮罩 |
| `SSEProgressBar.tsx` | SSE 进度条 |
| `SSEProgressModal.tsx` | SSE 进度弹窗 |
| `SpringFestival.tsx` | 春节主题组件 |
| `ThemeSwitch.tsx` | 主题切换 |
| `UserMenu.tsx` | 用户菜单 |

### 服务与状态 (frontend/src/)

| 目录 | 作用 |
|------|------|
| `services/` | API 服务封装 |
| `store/` | Zustand 状态管理 |
| `types/` | TypeScript 类型定义 |
| `utils/` | 工具函数 |
| `config/` | 应用配置 |
| `theme/` | 主题配置 |
| `assets/` | 静态资源 |

---

## Docker 配置详解

### docker-compose.yml 服务

| 服务 | 作用 | 端口 |
|------|------|------|
| `postgres` | PostgreSQL 数据库 | 5432 |
| `mumuainovel` | 主应用服务 | 8000 |

### Dockerfile 构建阶段

- 基于 Python 3.11 镜像
- 安装系统依赖
- 复制 requirements.txt
- 安装 Python 包
- 复制应用代码
- 配置入口点

---

## 环境变量配置 (.env)

### 应用配置

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `APP_NAME` | 应用名称 | MuMuAINovel |
| `APP_VERSION` | 应用版本 | 1.4.4 |
| `APP_HOST` | 监听地址 | 0.0.0.0 |
| `APP_PORT` | 监听端口 | 8000 |
| `DEBUG` | 调试模式 | false |

### 数据库配置

| 变量 | 说明 | 示例 |
|------|------|------|
| `DATABASE_URL` | 数据库连接 URL | `postgresql+asyncpg://user:pass@host:5432/db` |
| `POSTGRES_DB` | 数据库名 | mumuai_novel |
| `POSTGRES_USER` | 用户名 | mumuai |
| `POSTGRES_PASSWORD` | 密码 | 123456 |

### AI 服务配置

| 变量 | 说明 | 示例 |
|------|------|------|
| `OPENAI_API_KEY` | OpenAI API 密钥 | sk-xxx |
| `OPENAI_BASE_URL` | OpenAI 基础 URL | https://api.openai.com/v1 |
| `GEMINI_API_KEY` | Gemini API 密钥 | - |
| `ANTHROPIC_API_KEY` | Claude API 密钥 | - |
| `DEFAULT_AI_PROVIDER` | 默认 AI 提供商 | openai |
| `DEFAULT_MODEL` | 默认模型 | gpt-4o-mini |

### 认证配置

| 变量 | 说明 | 示例 |
|------|------|------|
| `LOCAL_AUTH_ENABLED` | 启用本地登录 | true |
| `LOCAL_AUTH_USERNAME` | 本地用户名 | admin |
| `LOCAL_AUTH_PASSWORD` | 本地密码 | admin123 |
| `LINUXDO_CLIENT_ID` | LinuxDO OAuth ID | - |
| `LINUXDO_CLIENT_SECRET` | LinuxDO OAuth 密钥 | - |

---

## 关键文件依赖关系

```
入口流程:
main.tsx → App.tsx → pages/*
         ↓
    services/api.ts → backend/api/*
         ↓
    store/* (Zustand)

后端流程:
main.py → api/* → services/* → models/* → database.py
   ↓         ↓         ↓
config.py  schemas.py  ai_clients/*
```

---

## 开发指南

### 后端开发

1. **添加 API 端点**: 在 `backend/app/api/` 创建新的路由文件
2. **添加模型**: 在 `backend/app/models/` 创建新的数据模型
3. **添加模式**: 在 `backend/app/schemas/` 创建 Pydantic 模式
4. **添加服务**: 在 `backend/app/services/` 创建业务逻辑

### 前端开发

1. **添加页面**: 在 `frontend/src/pages/` 创建新页面组件
2. **添加组件**: 在 `frontend/src/components/` 创建可复用组件
3. **添加 API 服务**: 在 `frontend/src/services/` 添加 API 调用
4. **添加路由**: 在 `App.tsx` 注册新页面路由

---

## 部署说明

### Docker 部署 (推荐)

```bash
# 1. 配置环境变量
cp backend/.env.example .env
# 编辑 .env 填入必要配置

# 2. 启动服务
docker-compose up -d

# 3. 访问应用
# http://localhost:8000
```

### 本地开发

```bash
# 后端
cd backend
$env:PYTHONPATH="./libs"
python -m uvicorn app.main:app --reload

# 前端
cd frontend
npm run dev
```

---

*文档生成时间: 2026-03-30*
*项目版本: 1.4.4*
