# 视频合成需求分析与实现方案

## 文档信息
- **创建日期**: 2025-02-14
- **版本**: v1.0
- **状态**: 待实施

---

## 一、需求背景

### 问题描述
1. **视频片段第一帧问题**：生成的视频片段第一帧是九宫格参考图（角色造型图），在最终合成时需要去除
2. **缺少自动合成功能**：当前只支持打包 ZIP 下载，不支持将多个视频片段自动合成为一个完整视频

### 当前架构分析
- 视频生成使用 Veo 首尾帧模式，第一帧是参考图（九宫格造型图）
- 视频存储为 base64 格式在 IndexedDB 中
- `exportService.ts` 只支持打包 ZIP 下载
- 浏览器端无法直接进行视频编辑

---

## 二、需求拆解

### 需求1：去除视频片段第一帧
| 项目 | 说明 |
|------|------|
| 功能 | 在合成前对每个视频片段进行帧裁剪，去除第一帧（九宫格图） |
| 触发方式 | 用户勾选"去除第一帧"选项 |
| 粒度 | 支持单个视频片段独立控制 |

### 需求2：自动合成所有视频
| 项目 | 说明 |
|------|------|
| 功能 | 将多个视频片段按顺序合成为一个完整视频 |
| 输入 | 用户选择的视频片段列表 |
| 输出 | 单个 MP4/WebM 视频文件 |
| 配置项 | 输出分辨率、格式、是否去除第一帧 |

---

## 三、技术方案

### 方案A：浏览器端 FFmpeg.wasm（推荐）

#### 优点
- 无需额外安装，纯前端实现
- 用户体验好，无需配置本地环境
- 跨平台兼容

#### 缺点
- 首次加载较慢（~25MB WASM 文件）
- 内存占用较大
- 需要 SharedArrayBuffer 支持

#### 技术栈
- `@ffmpeg/ffmpeg` - FFmpeg WebAssembly 版本
- `@ffmpeg/util` - 辅助工具函数

#### 核心 API 设计

```typescript
// services/videoMergeService.ts

import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

/**
 * 合成选项
 */
interface MergeOptions {
  removeFirstFrame: boolean;      // 是否去除第一帧
  framesToRemove: number;         // 去除帧数（默认1帧，约0.04秒@25fps）
  outputFormat: 'mp4' | 'webm';   // 输出格式
  resolution: '720p' | '1080p';   // 输出分辨率
}

/**
 * 视频片段
 */
interface VideoSegment {
  id: string;                     // 片段ID
  shotIndex: number;              // 镜头序号
  videoBase64: string;            // base64 视频数据
  duration: number;               // 时长（秒）
  selected: boolean;              // 是否选中参与合成
  removeFirstFrame: boolean;      // 单独控制是否去除第一帧
}

/**
 * 初始化 FFmpeg
 */
export const initFFmpeg = async (): Promise<FFmpeg>;

/**
 * 去除视频前N帧
 * @param videoBase64 - 输入视频 base64
 * @param frames - 要去除的帧数
 * @returns 处理后的视频 base64
 */
export const trimVideoFirstFrames = async (
  videoBase64: string, 
  frames: number
): Promise<string>;

/**
 * 合成多个视频片段
 * @param segments - 视频片段列表
 * @param options - 合成选项
 * @param onProgress - 进度回调
 * @returns 合成后的视频 Blob
 */
export const mergeVideoSegments = async (
  segments: VideoSegment[], 
  options: MergeOptions,
  onProgress?: (progress: number, phase: string) => void
): Promise<Blob>;
```

### 方案B：Node.js 本地服务（备选）

#### 优点
- 性能更好
- 支持更复杂的视频处理
- 无浏览器内存限制

#### 缺点
- 需要用户安装 Node.js 和 FFmpeg
- 配置复杂度高

#### 技术栈
- Express.js - HTTP 服务
- fluent-ffmpeg - FFmpeg Node.js 封装
- multer - 文件上传处理

---

## 四、UI 设计

### 新增组件：VideoMergePanel

#### 位置
Phase 03 分镜制作页面底部，或作为导出菜单的子选项

#### 功能模块

```
┌─────────────────────────────────────────────────────────────┐
│ 📹 视频合成                                        [收起 ▲] │
├─────────────────────────────────────────────────────────────┤
│ 全局设置                                                    │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ ☑ 全选    ☑ 批量去除第一帧    输出: [1080p ▼]          │ │
│ └─────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────┤
│ 视频片段列表                                                │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ ☑ Shot 001  [🎬预览]  ☑去除第一帧  时长: 8s  ✅已生成   │ │
│ │ ☑ Shot 002  [🎬预览]  ☑去除第一帧  时长: 8s  ✅已生成   │ │
│ │ ☑ Shot 003  [🎬预览]  ☐去除第一帧  时长: 8s  ✅已生成   │ │
│ │ ☐ Shot 004  [🎬预览]  ☑去除第一帧  时长: 8s  ⏳生成中   │ │
│ │ ☐ Shot 005  [🎬预览]  ☑去除第一帧  时长: --  ❌未生成   │ │
│ └─────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────┤
│ 合成信息                                                    │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ 已选择: 3/5 个片段    预估时长: 24s    格式: MP4        │ │
│ └─────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│   [🎬 开始合成]              [📥 下载 ZIP（原始片段）]      │
│                                                             │
│   ████████████████░░░░░░░░░░░░░░░░░░░░  45% 正在处理...     │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

#### 交互流程

1. **加载阶段**
   - 自动扫描所有已生成视频的镜头
   - 默认全选所有已完成的视频片段
   - 默认勾选"去除第一帧"

2. **配置阶段**
   - 用户可单独取消选择某些片段
   - 用户可单独控制每个片段是否去除第一帧
   - 选择输出分辨率和格式

3. **合成阶段**
   - 点击"开始合成"
   - 显示进度条和当前处理阶段
   - 支持取消操作

4. **完成阶段**
   - 自动触发浏览器下载
   - 显示合成结果信息

---

## 五、文件修改清单

| 文件路径 | 操作 | 说明 |
|----------|------|------|
| `package.json` | 修改 | 添加 `@ffmpeg/ffmpeg`, `@ffmpeg/util` 依赖 |
| `services/videoMergeService.ts` | 新建 | FFmpeg.wasm 封装服务 |
| `components/VideoMergePanel.tsx` | 新建 | 视频合成 UI 组件 |
| `components/VideoMergePanel.css` | 新建 | 组件样式（可选，使用 Tailwind） |
| `services/exportService.ts` | 修改 | 集成视频合成功能入口 |
| `types.ts` | 修改 | 添加 `VideoMergeOptions`, `VideoSegment` 类型 |
| `vite.config.ts` | 修改 | 配置 SharedArrayBuffer 支持的 HTTP 头 |

---

## 六、技术风险与注意事项

### 1. SharedArrayBuffer 兼容性
FFmpeg.wasm 需要 SharedArrayBuffer 支持，需要配置以下 HTTP 头：
```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

**Vite 配置示例**：
```typescript
// vite.config.ts
export default defineConfig({
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
});
```

### 2. 内存限制
- 单个视频片段约 10-50MB
- 合成 10 个片段可能需要 500MB+ 内存
- 建议限制单次合成片段数量（如最多 20 个）

### 3. 首帧定义
- 视频帧率通常为 24/25/30 fps
- 去除 1 帧约等于去除 0.03-0.04 秒
- 如果九宫格图显示时间较长，可能需要去除更多帧（如 0.5 秒 = 12-15 帧）

### 4. 跨域资源
- FFmpeg.wasm 核心文件需要从 CDN 加载
- 可能需要配置 CORS 或使用本地托管

---

## 七、实施计划

### 阶段一：基础设施（1天）
- [ ] 安装 FFmpeg.wasm 依赖
- [ ] 配置 Vite HTTP 头
- [ ] 创建 `videoMergeService.ts` 基础框架
- [ ] 测试 FFmpeg 初始化

### 阶段二：核心功能（2天）
- [ ] 实现 `trimVideoFirstFrames` 函数
- [ ] 实现 `mergeVideoSegments` 函数
- [ ] 添加进度回调支持
- [ ] 错误处理和重试机制

### 阶段三：UI 组件（1天）
- [ ] 创建 `VideoMergePanel` 组件
- [ ] 实现视频片段列表
- [ ] 实现全局设置
- [ ] 实现进度显示

### 阶段四：集成测试（1天）
- [ ] 端到端测试
- [ ] 性能优化
- [ ] 边界情况处理
- [ ] 文档更新

---

## 八、参考资料

- [FFmpeg.wasm 官方文档](https://ffmpegwasm.netlify.app/)
- [FFmpeg 命令参考](https://ffmpeg.org/ffmpeg.html)
- [SharedArrayBuffer 兼容性](https://caniuse.com/sharedarraybuffer)
