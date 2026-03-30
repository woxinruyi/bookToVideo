# MuMuAINovel 项目运行文档

## 项目概述
- 项目名称: MuMuAINovel
- 项目类型: AI 智能小说创作助手
- 技术栈:
  - 后端: Python FastAPI + PostgreSQL
  - 前端: React + TypeScript + Vite

## 依赖安装情况

### 后端依赖
- 依赖安装位置: `backend/libs/`
- Python 版本: 3.13.2
- 已安装的主要包:
  - fastapi (0.135.2)
  - uvicorn (0.42.0)
  - sqlalchemy (2.0.48)
  - asyncpg (0.31.0)
  - psycopg2-binary (2.9.11)
  - pydantic (2.12.5)
  - openai (2.30.0)
  - anthropic (0.86.0)
  - transformers (5.4.0)
  - sentence-transformers (5.3.0)
  - torch (2.11.0)
  - chromadb (1.5.5)
  - 以及其他 240+ 个依赖包

### 前端依赖
- 依赖安装位置: `frontend/node_modules/`
- 包管理器: npm
- 已安装包数量: 334 个
- 主要依赖:
  - react (18.3.1)
  - antd (5.27.6)
  - @ant-design/icons (5.6.1)
  - axios (1.12.2)
  - zustand (5.0.8)
  - @xyflow/react (12.10.1)
  - react-router-dom (6.28.0)
  - vite (7.1.7)

## 配置说明

### 环境变量配置
需要创建 `.env` 文件（参考 `backend/.env.example`）：

必需配置：
```bash
# PostgreSQL 数据库
POSTGRES_DB=mumuai_novel
POSTGRES_USER=mumuai
POSTGRES_PASSWORD=123456
POSTGRES_PORT=5432

# AI 服务配置
OPENAI_API_KEY=your_openai_api_key_here
OPENAI_BASE_URL=https://api.openai.com/v1
DEFAULT_AI_PROVIDER=openai
DEFAULT_MODEL=gpt-4o-mini

# 本地账户登录
LOCAL_AUTH_ENABLED=true
LOCAL_AUTH_USERNAME=admin
LOCAL_AUTH_PASSWORD=admin123
```

可选配置：
```bash
# LinuxDO OAuth
LINUXDO_CLIENT_ID=your_client_id
LINUXDO_CLIENT_SECRET=your_client_secret

# 代理配置
HTTP_PROXY=http://your-proxy:port
HTTPS_PROXY=http://your-proxy:port
```

## 运行步骤

### 方法一：使用 Docker Compose（推荐）

1. 配置环境变量
```bash
cp backend/.env.example .env
# 编辑 .env 文件，填入必要配置
```

2. 启动服务
```bash
docker-compose up -d
```

3. 访问应用
- 前端: http://localhost:8000
- API 文档: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc

### 方法二：本地开发运行

#### 后端运行

1. 设置 Python 路径以使用本地依赖
```bash
# Windows PowerShell
$env:PYTHONPATH="i:/xiaoshuoVideo/yiweiMuMuAINovel/yiweiMuMuAINovel-main/backend/libs"

# 或在代码中设置
import sys
sys.path.insert(0, 'i:/xiaoshuoVideo/yiweiMuMuAINovel/yiweiMuMuAINovel-main/backend/libs')
```

2. 启动 PostgreSQL（可使用 Docker）
```bash
docker run -d --name postgres \
  -e POSTGRES_PASSWORD=123456 \
  -e POSTGRES_DB=mumuai_novel \
  -p 5432:5432 \
  postgres:18-alpine
```

3. 运行数据库迁移
```bash
cd backend
alembic upgrade head
```

4. 启动后端服务
```bash
cd backend
python -m uvicorn app.main:app --host localhost --port 8000 --reload
```

#### 前端运行

1. 启动开发服务器
```bash
cd frontend
npm run dev
```

2. 访问前端
- 开发服务器: http://localhost:5173

### 方法三：使用 Docker Hub 镜像

```bash
# 拉取镜像
docker pull mumujie/mumuainovel:latest

# 启动服务
docker-compose up -d
```

## 项目结构

```
yiweiMuMuAINovel-main/
├── backend/                 # 后端服务
│   ├── app/                 # 应用代码
│   │   ├── api/            # API 路由
│   │   ├── models/         # 数据模型
│   │   ├── services/       # 业务逻辑
│   │   └── main.py         # 应用入口
│   ├── libs/               # Python 依赖包（本地安装）
│   ├── scripts/            # 工具脚本
│   ├── requirements.txt    # Python 依赖列表
│   └── .env.example        # 环境变量示例
├── frontend/               # 前端应用
│   ├── src/               # 源代码
│   │   ├── pages/         # 页面组件
│   │   ├── components/    # 通用组件
│   │   └── services/      # API 服务
│   ├── node_modules/      # Node.js 依赖（本地安装）
│   └── package.json       # Node.js 依赖列表
├── docker-compose.yml     # Docker Compose 配置
└── README.md             # 项目说明文档
```

## 常用命令

### 后端
```bash
# 启动后端
python -m uvicorn app.main:app --host localhost --port 8000 --reload

# 运行数据库迁移
alembic upgrade head

# 创建新迁移
alembic revision --autogenerate -m "描述"
```

### 前端
```bash
# 开发模式
npm run dev

# 生产构建
npm run build

# 预览构建
npm run preview

# 代码检查
npm run lint
```

### Docker
```bash
# 启动服务
docker-compose up -d

# 查看日志
docker-compose logs -f

# 停止服务
docker-compose down

# 重启服务
docker-compose restart
```

## 注意事项

1. **Python 依赖**: 所有 Python 依赖已安装到 `backend/libs/` 目录，运行时需要设置 PYTHONPATH 指向该目录
2. **Node.js 依赖**: 所有前端依赖已安装到 `frontend/node_modules/` 目录
3. **数据库**: 首次运行需要初始化数据库，建议使用 Docker Compose 自动处理
4. **AI API**: 需要配置至少一个 AI 服务的 API Key（OpenAI/Gemini/Claude）
5. **模型文件**: 如果从源码构建，需要下载 embedding 模型文件（约 400MB）

## 故障排查

### 后端启动失败
- 检查 PostgreSQL 是否正常运行
- 检查 .env 配置是否正确
- 检查 PYTHONPATH 是否指向 libs 目录

### 前端启动失败
- 检查 node_modules 是否存在
- 运行 `npm install` 重新安装依赖

### 数据库连接失败
- 检查 PostgreSQL 服务状态
- 检查数据库配置（用户名、密码、数据库名）
- 检查网络连接

## API 端点

- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc
- Health Check: http://localhost:8000/health

## 联系方式

- GitHub Issues: https://github.com/xiamuceer-j/MuMuAINovel/issues
- Linux DO 讨论: https://linux.do/t/topic/1106333
- QQ 群: 见项目主页

---
文档生成时间: 2026-03-29
项目版本: 1.4.4
