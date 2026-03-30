/**
 * @fileoverview 全局类型定义 - 项目核心数据模型和配置类型
 * @module types
 * @author AI Director Team
 * 
 * @description
 * 定义项目的所有 TypeScript 类型和接口，包括：
 * 1. 视觉资产类型 - Character/Scene/Prop/Keyframe
 * 2. 剧本数据结构 - ScriptData/StoryParagraph
 * 3. 分镜类型 - Shot/NineGrid/VideoInterval
 * 4. 提示词模板配置 - PromptTemplateConfig
 * 5. 质量评估类型 - QualityCheck/ShotQualityAssessment
 * 6. 项目层级类型 - SeriesProject/Series/Episode
 * 7. 模型配置类型 - ModelConfig/ModelProvider
 * 
 * @flow
 * 
 * 核心数据模型关系:
 * ```
 * SeriesProject
 *     ├── Series[]
 *     │   └── Episode[]
 *     │       └── ScriptData
 *     │           ├── Character[]
 *     │           ├── Scene[]
 *     │           ├── Prop[]
 *     │           └── StoryParagraph[]
 *     └── Shot[]
 *         ├── Keyframe[]
 *         ├── NineGridData
 *         └── VideoInterval
 * ```
 * 
 * @dependencies
 * 无外部依赖，纯类型定义文件
 */

/**
 * 角色变体 - 同一角色的不同造型
 * 
 * @interface CharacterVariation
 * @property {string} id - 变体唯一标识
 * @property {string} name - 变体名称，如 "Casual", "Tactical Gear", "Injured"
 * @property {string} visualPrompt - 视觉提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {string} [negativePrompt] - 负面提示词
 * @property {string} [referenceImage] - 参考图(base64)
 * @property {'pending'|'generating'|'completed'|'failed'} [status] - 生成状态
 */
export interface CharacterVariation {
  id: string;
  name: string; // e.g., "Casual", "Tactical Gear", "Injured"
  visualPrompt: string;
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  negativePrompt?: string; // 负面提示词，用于排除不想要的元素
  referenceImage?: string; // 角色变体参考图，存储为base64格式（data:image/png;base64,...）
  status?: 'pending' | 'generating' | 'completed' | 'failed'; // 生成状态，用于loading状态持久化
}

/**
 * 提示词版本来源类型
 * 
 * @typedef {'ai-generated'|'manual-edit'|'rollback'|'imported'|'system'} PromptVersionSource
 */
export type PromptVersionSource = 'ai-generated' | 'manual-edit' | 'rollback' | 'imported' | 'system';

/**
 * 提示词版本记录 - 支持回滚的版本历史
 * 
 * @interface PromptVersion
 * @property {string} id - 版本唯一标识
 * @property {string} prompt - 提示词内容
 * @property {number} createdAt - 创建时间戳
 * @property {PromptVersionSource} source - 版本来源
 * @property {string} [note] - 版本备注
 */
export interface PromptVersion {
  id: string;
  prompt: string;
  createdAt: number;
  source: PromptVersionSource;
  note?: string;
}

/**
 * 分镜阶段提示词模板配置
 * 
 * 定义剧本→分镜生成各环节的AI提示词模板。
 * 
 * @interface StoryboardPromptTemplateConfig
 * @property {string} shotGeneration - 分镜生成提示词
 * @property {string} shotRepair - 分镜修复提示词
 * @property {string} actionSuggestion - 动作建议提示词
 * @property {string} shotSplit - 分镜拆分提示词
 */
export interface StoryboardPromptTemplateConfig {
  shotGeneration: string;
  shotRepair: string;
  actionSuggestion: string;
  shotSplit: string;
}

/**
 * 首尾帧提示词模板配置
 * 
 * 定义关键帧提示词生成和优化模板。
 * 
 * @interface KeyframePromptTemplateConfig
 * @property {string} startFrameGuide - 起始帧引导
 * @property {string} endFrameGuide - 结束帧引导
 * @property {string} characterConsistencyGuide - 角色一致性引导
 * @property {string} propWithImageGuide - 带图道具引导
 * @property {string} propWithoutImageGuide - 无图道具引导
 * @property {string} nineGridSourceMeta - 九宫格源数据元信息
 * @property {string} optimizeBoth - 优化双帧
 * @property {string} optimizeSingle - 优化单帧
 * @property {string} enhance - 增强提示词
 */
export interface KeyframePromptTemplateConfig {
  startFrameGuide: string;
  endFrameGuide: string;
  characterConsistencyGuide: string;
  propWithImageGuide: string;
  propWithoutImageGuide: string;
  nineGridSourceMeta: string;
  optimizeBoth: string;
  optimizeSingle: string;
  enhance: string;
}

/**
 * 九宫格分镜提示词模板配置
 * 
 * @interface NineGridPromptTemplateConfig
 * @property {string} splitSystem - 系统角色提示词
 * @property {string} splitUser - 用户提示词模板
 * @property {string} imagePrefix - 图片前缀
 * @property {string} imagePanelTemplate - 面板描述模板
 * @property {string} imageSuffix - 图片后缀
 * @property {string} imageNoTextConstraint - 无文字约束
 * @property {string} translatePrompt - 翻译提示词
 * @property {string} rewritePrompt - 改写提示词
 */
export interface NineGridPromptTemplateConfig {
  splitSystem: string;
  splitUser: string;
  imagePrefix: string;
  imagePanelTemplate: string;
  imageSuffix: string;
  imageNoTextConstraint: string;
  translatePrompt: string;
  rewritePrompt: string;
}

/**
 * 视频生成提示词模板配置
 * 
 * 支持 Sora 和 Veo 等不同模型的提示词模板。
 * 
 * @interface VideoPromptTemplateConfig
 * @property {string} sora2Chinese - Sora中文提示词
 * @property {string} sora2English - Sora英文提示词
 * @property {string} sora2NineGridChinese - Sora九宫格中文
 * @property {string} sora2NineGridEnglish - Sora九宫格英文
 * @property {string} veoStartOnly - Veo起始帧
 * @property {string} veoStartEnd - Veo首尾帧
 * @property {string} nineGridGuardrailsChinese - 九宫格中文约束
 * @property {string} nineGridGuardrailsEnglish - 九宫格英文约束
 * @property {string} endFrameConstraintNote - 结束帧约束说明
 * @property {string} ignoredEndFrameNote - 忽略结束帧说明
 */
export interface VideoPromptTemplateConfig {
  sora2Chinese: string;
  sora2English: string;
  sora2NineGridChinese: string;
  sora2NineGridEnglish: string;
  veoStartOnly: string;
  veoStartEnd: string;
  nineGridGuardrailsChinese: string;
  nineGridGuardrailsEnglish: string;
  endFrameConstraintNote: string;
  ignoredEndFrameNote: string;
}

/**
 * 当前项目可编辑的提示词模板集合
 * 
 * @interface PromptTemplateConfig
 * @property {StoryboardPromptTemplateConfig} storyboard - 分镜模板
 * @property {KeyframePromptTemplateConfig} keyframe - 关键帧模板
 * @property {NineGridPromptTemplateConfig} nineGrid - 九宫格模板
 * @property {VideoPromptTemplateConfig} video - 视频模板
 */
export interface PromptTemplateConfig {
  storyboard: StoryboardPromptTemplateConfig;
  keyframe: KeyframePromptTemplateConfig;
  nineGrid: NineGridPromptTemplateConfig;
  video: VideoPromptTemplateConfig;
}

/**
 * 模板覆盖配置 - 仅存储用户改动
 * 
 * 支持部分覆盖，未覆盖字段使用默认模板。
 * 
 * @interface PromptTemplateOverrides
 * @property {Partial<StoryboardPromptTemplateConfig>} [storyboard] - 分镜覆盖
 * @property {Partial<KeyframePromptTemplateConfig>} [keyframe] - 关键帧覆盖
 * @property {Partial<NineGridPromptTemplateConfig>} [nineGrid] - 九宫格覆盖
 * @property {Partial<VideoPromptTemplateConfig>} [video] - 视频覆盖
 */
export interface PromptTemplateOverrides {
  storyboard?: Partial<StoryboardPromptTemplateConfig>;
  keyframe?: Partial<KeyframePromptTemplateConfig>;
  nineGrid?: Partial<NineGridPromptTemplateConfig>;
  video?: Partial<VideoPromptTemplateConfig>;
}

/**
 * 质量检查单项结果
 * 
 * @interface QualityCheck
 * @property {string} key - 检查项标识
 * @property {string} label - 检查项名称
 * @property {number} score - 得分 0-100
 * @property {number} weight - 权重百分比
 * @property {boolean} passed - 是否通过
 * @property {string} [details] - 详细说明
 */
export interface QualityCheck {
  key: string;
  label: string;
  score: number; // 0-100
  weight: number; // Weight percentage in total score
  passed: boolean;
  details?: string;
}

/**
 * 分镜质量评估结果
 * 
 * @interface ShotQualityAssessment
 * @property {number} version - 评估模式版本
 * @property {number} score - 总分 0-100
 * @property {'pass'|'warning'|'fail'} grade - 等级
 * @property {number} generatedAt - 生成时间戳
 * @property {QualityCheck[]} checks - 各项检查结果
 * @property {string} summary - 总结说明
 */
export interface ShotQualityAssessment {
  version: number; // Quality scoring schema version
  score: number; // 0-100
  grade: 'pass' | 'warning' | 'fail';
  generatedAt: number;
  checks: QualityCheck[];
  summary: string;
}

/**
 * 角色九宫格造型设计 - 单个视角面板数据
 * 
 * 用于多视角展示角色外观，提升镜头图生成时的角色一致性。
 * 
 * @interface CharacterTurnaroundPanel
 * @property {number} index - 九宫格位置索引 0-8
 * @property {string} viewAngle - 视角描述: 正面/左侧面/右侧面/背面/3/4左侧/3/4右侧/俯视/仰视
 * @property {string} shotSize - 景别: 全身/半身/特写 等
 * @property {string} description - 该格子的视觉描述
 */
export interface CharacterTurnaroundPanel {
  index: number;           // 0-8, 九宫格位置索引
  viewAngle: string;       // 视角：正面/左侧面/右侧面/背面/3/4左侧/3/4右侧/俯视/仰视 等
  shotSize: string;        // 景别：全身/半身/特写 等
  description: string;     // 该格子的视觉描述
}

/**
 * 角色九宫格造型设计数据
 * 
 * 提供角色的多视角参考图，用于在分镜生成时按镜头角度匹配最佳参考。
 * 
 * @interface CharacterTurnaroundData
 * @property {CharacterTurnaroundPanel[]} panels - 9个格子的描述数据
 * @property {string} [imageUrl] - 生成的九宫格整图(base64)
 * @property {string} [prompt] - 生成时使用的完整提示词
 * @property {'pending'|'generating_panels'|'panels_ready'|'generating_image'|'completed'|'failed'} status - 生成状态
 *   - generating_panels: AI正在生成9个视角描述
 *   - panels_ready: 视角描述已生成，等待用户确认
 *   - generating_image: 用户已确认，正在生成九宫格图片
 */
export interface CharacterTurnaroundData {
  panels: CharacterTurnaroundPanel[];  // 9个格子的描述数据
  imageUrl?: string;                    // 生成的九宫格整图 (base64)，直接作为多视角参考图使用
  prompt?: string;                      // 生成时使用的完整提示词
  status: 'pending' | 'generating_panels' | 'panels_ready' | 'generating_image' | 'completed' | 'failed';
  // generating_panels: AI正在生成9个视角描述
  // panels_ready: 视角描述已生成，等待用户确认/编辑后再生成图片
  // generating_image: 用户已确认，正在生成九宫格图片
}

/**
 * 角色 - 剧本中的角色定义
 * 
 * @interface Character
 * @property {string} id - 角色唯一标识
 * @property {string} name - 角色名称
 * @property {string} gender - 性别
 * @property {string} age - 年龄描述
 * @property {string} personality - 性格特征
 * @property {string} [visualPrompt] - 视觉提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {string} [negativePrompt] - 负面提示词
 * @property {string} [coreFeatures] - 核心特征描述
 * @property {string} [shapeReferenceImage] - 形状参考图
 * @property {string} [referenceImage] - 主参考图(base64)
 * @property {CharacterTurnaroundData} [turnaround] - 九宫格多角度造型
 * @property {CharacterVariation[]} variations - 角色变体列表
 * @property {'pending'|'generating'|'completed'|'failed'} [status] - 生成状态
 * @property {string} [libraryId] - 资产库关联ID
 * @property {number} [libraryVersion] - 资产库版本
 * @property {number} [version] - 本地版本号
 */
export interface Character {
  id: string;
  name: string;
  gender: string;
  age: string;
  personality: string;
  visualPrompt?: string;
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  negativePrompt?: string;
  coreFeatures?: string;
  shapeReferenceImage?: string; // Optional reference image used only for shape/silhouette guidance during generation
  referenceImage?: string;
  turnaround?: CharacterTurnaroundData;
  variations: CharacterVariation[];
  status?: 'pending' | 'generating' | 'completed' | 'failed';
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}

/**
 * 场景 - 剧本中的场景定义
 * 
 * @interface Scene
 * @property {string} id - 场景唯一标识
 * @property {string} location - 地点描述
 * @property {string} time - 时间描述(如: 白天/夜晚/黄昏)
 * @property {string} atmosphere - 氛围描述
 * @property {string} [visualPrompt] - 视觉提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {string} [negativePrompt] - 负面提示词
 * @property {string} [shapeReferenceImage] - 形状参考图
 * @property {string} [referenceImage] - 参考图(base64)
 * @property {'pending'|'generating'|'completed'|'failed'} [status] - 生成状态
 * @property {string} [libraryId] - 资产库关联ID
 * @property {number} [libraryVersion] - 资产库版本
 * @property {number} [version] - 本地版本号
 */
export interface Scene {
  id: string;
  location: string;
  time: string;
  atmosphere: string;
  visualPrompt?: string;
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  negativePrompt?: string; // 负面提示词，用于排除不想要的元素
  shapeReferenceImage?: string; // Optional reference image used only for shape/silhouette guidance during generation
  referenceImage?: string; // 场景参考图，存储为base64格式（data:image/png;base64,...）
  status?: 'pending' | 'generating' | 'completed' | 'failed'; // 生成状态，用于loading状态持久化
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}

/**
 * 道具/物品 - 用于保持多分镜间物品视觉一致性
 * 
 * 如星图、武器、地图、信件等需要在多个镜头中重复出现的物品。
 * 
 * @interface Prop
 * @property {string} id - 道具唯一标识
 * @property {string} name - 道具名称
 * @property {string} category - 分类: 武器/文件书信/食物饮品/交通工具/装饰品/科技设备/其他
 * @property {string} description - 道具描述
 * @property {string} [visualPrompt] - 视觉提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {string} [negativePrompt] - 负面提示词
 * @property {string} [shapeReferenceImage] - 形状参考图
 * @property {string} [referenceImage] - 参考图(base64)
 * @property {'pending'|'generating'|'completed'|'failed'} [status] - 生成状态
 * @property {string} [libraryId] - 资产库关联ID
 * @property {number} [libraryVersion] - 资产库版本
 * @property {number} [version] - 本地版本号
 */
export interface Prop {
  id: string;
  name: string;           // 道具名称，如"星图"、"古剑"
  category: string;       // 分类：武器、文件/书信、食物/饮品、交通工具、装饰品、科技设备、其他
  description: string;    // 道具描述
  visualPrompt?: string;  // 视觉提示词
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  negativePrompt?: string; // 负面提示词，用于排除不想要的元素
  shapeReferenceImage?: string; // Optional reference image used only for shape/silhouette guidance during generation
  referenceImage?: string; // 道具参考图，存储为base64格式（data:image/png;base64,...）
  status?: 'pending' | 'generating' | 'completed' | 'failed'; // 生成状态，用于loading状态持久化
  libraryId?: string;
  libraryVersion?: number;
  version?: number;
}

/**
 * 资产库项目类型
 * 
 * @typedef {'character'|'scene'|'prop'} AssetLibraryItemType
 */
export type AssetLibraryItemType = 'character' | 'scene' | 'prop';

/**
 * 资产库项目 - 可复用的资产
 * 
 * @interface AssetLibraryItem
 * @property {string} id - 资产唯一标识
 * @property {AssetLibraryItemType} type - 资产类型
 * @property {string} name - 资产名称
 * @property {string} [projectId] - 来源项目ID
 * @property {string} [projectName] - 来源项目名称
 * @property {number} createdAt - 创建时间戳
 * @property {number} updatedAt - 更新时间戳
 * @property {Character|Scene|Prop} data - 资产数据
 */
export interface AssetLibraryItem {
  id: string;
  type: AssetLibraryItemType;
  name: string;
  projectId?: string;
  projectName?: string;
  createdAt: number;
  updatedAt: number;
  data: Character | Scene | Prop;
}

/**
 * 关键帧 - 分镜的首/尾画面
 * 
 * @interface Keyframe
 * @property {string} id - 关键帧唯一标识
 * @property {'start'|'end'} type - 帧类型: 起始帧或结束帧
 * @property {string} visualPrompt - 视觉提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {string} [imageUrl] - 生成的图像(base64)
 * @property {'pending'|'generating'|'completed'|'failed'} status - 生成状态
 */
export interface Keyframe {
  id: string;
  type: 'start' | 'end';
  visualPrompt: string;
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  imageUrl?: string; // 关键帧图像，存储为base64格式（data:image/png;base64,...）
  status: 'pending' | 'generating' | 'completed' | 'failed';
}

/**
 * 视频片段 - 分镜对应的视频数据
 * 
 * @interface VideoInterval
 * @property {string} id - 视频唯一标识
 * @property {string} startKeyframeId - 起始关键帧ID
 * @property {string} endKeyframeId - 结束关键帧ID
 * @property {number} duration - 视频时长(秒)
 * @property {number} motionStrength - 运动强度 0-1
 * @property {string} [videoUrl] - 视频数据(base64)
 * @property {string} [videoPrompt] - 视频生成提示词
 * @property {PromptVersion[]} [promptVersions] - 提示词版本历史
 * @property {'pending'|'generating'|'completed'|'failed'} status - 生成状态
 */
export interface VideoInterval {
  id: string;
  startKeyframeId: string;
  endKeyframeId: string;
  duration: number;
  motionStrength: number;
  videoUrl?: string; // 视频数据，存储为base64格式（data:video/mp4;base64,...），避免URL过期问题
  videoPrompt?: string; // 视频生成时使用的提示词
  promptVersions?: PromptVersion[]; // Prompt edit history with rollback support
  status: 'pending' | 'generating' | 'completed' | 'failed';
}

/**
 * 分镜网格面板数量
 * 
 * @typedef {4|6|9} StoryboardGridPanelCount
 */
export type StoryboardGridPanelCount = 4 | 6 | 9;

/**
 * 分镜网格布局元信息
 * 
 * @interface StoryboardGridLayoutMeta
 * @property {StoryboardGridPanelCount} panelCount - 面板数量
 * @property {number} rows - 行数
 * @property {number} cols - 列数
 */
export interface StoryboardGridLayoutMeta {
  panelCount: StoryboardGridPanelCount;
  rows: number;
  cols: number;
}

/**
 * 九宫格分镜预览 - 单个面板数据
 * 
 * 用于网格分镜布局中的单个镜头描述。
 * 
 * @interface NineGridPanel
 * @property {number} index - 网格位置索引 0-(panelCount-1)
 * @property {string} shotSize - 景别: 特写/近景/中景/全景/远景
 * @property {string} cameraAngle - 机位角度: 俯拍/仰拍/平视/斜拍
 * @property {string} description - 视觉描述
 * @property {string} [descriptionZh] - 中文翻译展示(可选)
 */
export interface NineGridPanel {
  index: number;           // 0-(panelCount-1), 网格位置索引
  shotSize: string;        // 景别：特写/近景/中景/全景/远景 等
  cameraAngle: string;     // 机位角度：俯拍/仰拍/平视/斜拍 等
  description: string;     // 该格子的视觉描述
  descriptionZh?: string;  // 英文描述的中文展示翻译（可选）
}

/**
 * 九宫格分镜预览数据
 * 
 * 提供分镜的网格化预览，支持4/6/9格布局。
 * 
 * @interface NineGridData
 * @property {NineGridPanel[]} panels - 网格格子的描述数据
 * @property {StoryboardGridLayoutMeta} [layout] - 当前网格布局(4/6/9)
 * @property {string} [imageUrl] - 生成的网格图片(base64)
 * @property {string} [prompt] - 生成时使用的完整提示词
 * @property {'pending'|'generating_panels'|'panels_ready'|'generating_image'|'completed'|'failed'} status - 生成状态
 */
export interface NineGridData {
  panels: NineGridPanel[];  // 网格格子的描述数据
  layout?: StoryboardGridLayoutMeta; // 当前网格布局（4/6/9）
  imageUrl?: string;        // 生成的网格图片 (base64)
  prompt?: string;          // 生成时使用的完整提示词
  status: 'pending' | 'generating_panels' | 'panels_ready' | 'generating_image' | 'completed' | 'failed';
  // generating_panels: AI正在生成网格镜头描述
  // panels_ready: 镜头描述已生成，等待用户确认/编辑后再生成图片
  // generating_image: 用户已确认，正在生成网格图片
}

/**
 * 配音模式
 * 
 * @typedef {'narration'|'dialogue'} DubbingMode
 *   - narration: 旁白模式
 *   - dialogue: 对话模式
 */
export type DubbingMode = 'narration' | 'dialogue';

/**
 * 配音状态
 * 
 * @typedef {'pending'|'generating'|'completed'|'failed'} DubbingStatus
 */
export type DubbingStatus = 'pending' | 'generating' | 'completed' | 'failed';

/**
 * 配音输出格式
 * 
 * @typedef {'wav'|'mp3'} DubbingOutputFormat
 */
export type DubbingOutputFormat = 'wav' | 'mp3';

/**
 * 分镜配音配置
 * 
 * 支持旁白和对话两种配音模式。
 * 
 * @interface ShotDubbing
 * @property {DubbingMode} mode - 配音模式
 * @property {string} text - 配音文本内容
 * @property {string} modelId - 使用的TTS模型ID
 * @property {string} [voice] - 声音选择
 * @property {DubbingOutputFormat} [outputFormat] - 输出格式
 * @property {string} [audioUrl] - 音频数据(base64)
 * @property {string} [transcript] - 转录文本
 * @property {DubbingStatus} status - 生成状态
 * @property {string} [error] - 错误信息
 * @property {number} [generatedAt] - 生成时间戳
 */
export interface ShotDubbing {
  mode: DubbingMode;
  text: string;
  modelId: string;
  voice?: string;
  outputFormat?: DubbingOutputFormat;
  audioUrl?: string; // base64 data url
  transcript?: string;
  status: DubbingStatus;
  error?: string;
  generatedAt?: number;
}

/**
 * 分镜(镜头) - 视频生成的基本单元
 * 
 * 包含镜头的动作描述、运镜方式、角色/道具引用、关键帧、视频数据等。
 * 支持首尾帧驱动和九宫格网格两种视频生成模式。
 * 
 * @interface Shot
 * @property {string} id - 分镜唯一标识
 * @property {string} sceneId - 所属场景ID
 * @property {string} actionSummary - 动作摘要描述
 * @property {string} [dialogue] - 对话内容
 * @property {string} cameraMovement - 运镜方式
 * @property {string} [shotSize] - 景别
 * @property {string[]} characters - 角色ID数组
 * @property {{[characterId: string]: string}} [characterVariations] - 角色变体映射
 * @property {string[]} [props] - 道具ID数组
 * @property {Keyframe[]} keyframes - 关键帧数组(首尾帧)
 * @property {VideoInterval} [interval] - 视频片段数据
 * @property {ShotQualityAssessment} [qualityAssessment] - 质量评估结果
 * @property {string} [videoModel] - 视频生成模型选择
 * @property {'keyframes'|'storyboard-grid'} [videoInputMode] - 视频驱动方式
 * @property {NineGridData} [nineGrid] - 九宫格分镜数据(高级功能)
 * @property {ShotDubbing} [dubbing] - 镜头配音配置
 */
export interface Shot {
  id: string;
  sceneId: string;
  actionSummary: string;
  dialogue?: string; 
  cameraMovement: string;
  shotSize?: string; 
  characters: string[]; // Character IDs
  characterVariations?: { [characterId: string]: string }; // Added: Map char ID to variation ID for this shot
  props?: string[]; // 道具ID数组，引用 ScriptData.props 中的道具
  keyframes: Keyframe[];
  interval?: VideoInterval;
  qualityAssessment?: ShotQualityAssessment;
  videoModel?: 'veo' | 'sora-2' | 'veo_3_1-fast' | 'veo_3_1-fast-4K' | 'veo_3_1_t2v_fast_landscape' | 'veo_3_1_t2v_fast_portrait' | 'veo_3_1_i2v_s_fast_fl_landscape' | 'veo_3_1_i2v_s_fast_fl_portrait' | 'doubao-seedance-1-5-pro' | 'doubao-seedance-1-5-pro-251215' | 'doubao-seedance-2-0-260128'; // Video generation model selection
  videoInputMode?: 'keyframes' | 'storyboard-grid'; // 视频驱动方式：首尾帧 / 网格分镜（互斥）
  nineGrid?: NineGridData; // 可选的九宫格分镜预览数据（高级功能）
  dubbing?: ShotDubbing; // 镜头配音（旁白/对话）
}

/**
 * 全局美术指导文档 - 统一视觉风格的核心配置
 * 
 * 在生成任何角色/场景提示词之前，由AI根据剧本内容生成此文档。
 * 后续所有视觉提示词生成都以此为约束，确保风格一致性。
 * 
 * @interface ArtDirection
 * @property {Object} colorPalette - 全局色彩方案
 * @property {string} colorPalette.primary - 主色调描述
 * @property {string} colorPalette.secondary - 辅色调
 * @property {string} colorPalette.accent - 点缀色
 * @property {string} colorPalette.skinTones - 肤色范围描述
 * @property {string} colorPalette.saturation - 整体饱和度倾向
 * @property {string} colorPalette.temperature - 整体色温倾向
 * @property {Object} characterDesignRules - 角色设计统一规则
 * @property {string} characterDesignRules.proportions - 头身比、体型风格
 * @property {string} characterDesignRules.eyeStyle - 眼睛画法统一
 * @property {string} characterDesignRules.lineWeight - 线条粗细风格
 * @property {string} characterDesignRules.detailLevel - 细节密度级别
 * @property {string} lightingStyle - 统一光影处理方式
 * @property {string} textureStyle - 材质/质感风格
 * @property {string[]} moodKeywords - 3-5个核心风格关键词
 * @property {string} consistencyAnchors - 风格锚点描述文本
 */
export interface ArtDirection {
  /** 全局色彩方案 */
  colorPalette: {
    primary: string;      // 主色调描述
    secondary: string;    // 辅色调
    accent: string;       // 点缀色
    skinTones: string;    // 肤色范围描述
    saturation: string;   // 整体饱和度倾向
    temperature: string;  // 整体色温倾向
  };
  /** 角色设计统一规则 */
  characterDesignRules: {
    proportions: string;   // 头身比、体型风格
    eyeStyle: string;      // 眼睛画法统一
    lineWeight: string;    // 线条粗细风格
    detailLevel: string;   // 细节密度级别
  };
  /** 统一光影处理方式 */
  lightingStyle: string;
  /** 材质/质感风格 */
  textureStyle: string;
  /** 3-5个核心风格关键词 */
  moodKeywords: string[];
  /** 一段统一风格的文字锚点描述，所有提示词生成时注入 */
  consistencyAnchors: string;
}

/**
 * 剧本数据 - 结构化剧本的核心数据结构
 * 
 * 包含剧本的所有信息：标题、类型、角色、场景、道具、故事段落等。
 * 由 Agent 1 (Script Structuring) 解析生成，经 Agent 2 (Visual Enrichment) 增强视觉提示词。
 * 
 * @interface ScriptData
 * @property {string} title - 剧本标题
 * @property {string} genre - 剧本类型/题材
 * @property {string} logline - 一句话剧情简介
 * @property {string} [targetDuration] - 目标视频时长(如 "60s")
 * @property {string} [language] - 剧本语言
 * @property {string} [visualStyle] - 视觉风格
 * @property {string} [shotGenerationModel] - 分镜生成使用的模型
 * @property {number} [planningShotDuration] - 规划的镜头时长基准(秒)
 * @property {ArtDirection} [artDirection] - 全局美术指导文档
 * @property {Character[]} characters - 角色列表
 * @property {Scene[]} scenes - 场景列表
 * @property {Prop[]} props - 道具列表
 * @property {{id: number; text: string; sceneRefId: string}[]} storyParagraphs - 故事段落
 * @property {Object} [generationMeta] - 生成元数据指纹
 */
export interface ScriptData {
  title: string;
  genre: string;
  logline: string;
  targetDuration?: string;
  language?: string;
  visualStyle?: string; // Visual style: live-action, anime, 3d-animation, etc.
  shotGenerationModel?: string; // Model used for shot generation
  planningShotDuration?: number; // Locked shot duration baseline (seconds) used for shot count planning
  artDirection?: ArtDirection; // 全局美术指导文档，用于统一角色和场景的视觉风格
  characters: Character[];
  scenes: Scene[];
  props: Prop[]; // 道具列表，用于保持多分镜间物品视觉一致性
  storyParagraphs: { id: number; text: string; sceneRefId: string }[];
  generationMeta?: {
    // Fingerprint of raw script + language (structure extraction inputs).
    structureKey?: string;
    // Fingerprint of structure + style/model/language (visual enrichment inputs).
    visualsKey?: string;
    // Fingerprint of visualized script + duration/model (shot generation inputs).
    shotsKey?: string;
    generatedAt?: number;
  };
}

/**
 * 渲染日志 - AI生成操作的记录
 * 
 * 记录每次AI生成操作的详细信息，用于调试、计费和追踪。
 * 
 * @interface RenderLog
 * @property {string} id - 日志唯一标识
 * @property {number} timestamp - Unix时间戳
 * @property {'character'|'character-variation'|'scene'|'prop'|'keyframe'|'video'|'script-parsing'} type - 资源类型
 * @property {string} resourceId - 资源ID
 * @property {string} resourceName - 资源名称
 * @property {'success'|'failed'} status - 生成状态
 * @property {string} model - 使用的AI模型
 * @property {string} [prompt] - 使用的提示词(调试用)
 * @property {string} [error] - 错误信息
 * @property {number} [inputTokens] - 输入token数
 * @property {number} [outputTokens] - 输出token数
 * @property {number} [totalTokens] - 总token数
 * @property {number} [duration] - 耗时(毫秒)
 */
export interface RenderLog {
  id: string;
  timestamp: number; // Unix timestamp when API was called
  type: 'character' | 'character-variation' | 'scene' | 'prop' | 'keyframe' | 'video' | 'script-parsing';
  resourceId: string; // ID of the resource being generated
  resourceName: string; // Human-readable name
  status: 'success' | 'failed';
  model: string; // Model used (e.g., 'imagen-3', 'veo_3_1_i2v_s_fast_fl_landscape', 'gpt-5.4')
  prompt?: string; // The prompt used (optional, for debugging)
  error?: string; // Error message if failed
  inputTokens?: number; // Input tokens consumed
  outputTokens?: number; // Output tokens generated
  totalTokens?: number; // Total tokens (if available from API)
  duration?: number; // Time taken in milliseconds
}

/**
 * 系列项目 - 最高层级项目管理单元
 * 
 * 包含多个 Series(季)，每个 Series 包含多个 Episode(集)。
 * 维护全局资产库(角色/场景/道具)。
 * 
 * @interface SeriesProject
 * @property {string} id - 项目唯一标识
 * @property {string} title - 项目标题
 * @property {string} [description] - 项目描述
 * @property {string} [coverImage] - 封面图(base64)
 * @property {number} createdAt - 创建时间戳
 * @property {number} lastModified - 最后修改时间戳
 * @property {string} visualStyle - 默认视觉风格
 * @property {string} language - 默认语言
 * @property {ArtDirection} [artDirection] - 全局美术指导
 * @property {Character[]} characterLibrary - 角色资产库
 * @property {Scene[]} sceneLibrary - 场景资产库
 * @property {Prop[]} propLibrary - 道具资产库
 */
export interface SeriesProject {
  id: string;
  title: string;
  description?: string;
  coverImage?: string;
  createdAt: number;
  lastModified: number;
  visualStyle: string;
  language: string;
  artDirection?: ArtDirection;
  characterLibrary: Character[];
  sceneLibrary: Scene[];
  propLibrary: Prop[];
}

/**
 * 系列(季) - 包含多集的集合
 * 
 * @interface Series
 * @property {string} id - 系列唯一标识
 * @property {string} projectId - 所属项目ID
 * @property {string} title - 系列标题
 * @property {string} [description] - 系列描述
 * @property {number} sortOrder - 排序序号
 * @property {number} createdAt - 创建时间戳
 * @property {number} lastModified - 最后修改时间戳
 */
export interface Series {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  sortOrder: number;
  createdAt: number;
  lastModified: number;
}

/**
 * 资产同步状态
 * 
 * @typedef {'synced'|'outdated'|'local-only'} AssetSyncStatus
 *   - synced: 已同步
 *   - outdated: 已过期(资产库有更新)
 *   - local-only: 仅本地(未关联资产库)
 */
export type AssetSyncStatus = 'synced' | 'outdated' | 'local-only';

/**
 * 单集角色引用
 * 
 * @interface EpisodeCharacterRef
 * @property {string} characterId - 角色ID
 * @property {number} syncedVersion - 同步时的版本号
 * @property {AssetSyncStatus} syncStatus - 同步状态
 */
export interface EpisodeCharacterRef {
  characterId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

/**
 * 单集场景引用
 * 
 * @interface EpisodeSceneRef
 * @property {string} sceneId - 场景ID
 * @property {number} syncedVersion - 同步时的版本号
 * @property {AssetSyncStatus} syncStatus - 同步状态
 */
export interface EpisodeSceneRef {
  sceneId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

/**
 * 单集道具引用
 * 
 * @interface EpisodePropRef
 * @property {string} propId - 道具ID
 * @property {number} syncedVersion - 同步时的版本号
 * @property {AssetSyncStatus} syncStatus - 同步状态
 */
export interface EpisodePropRef {
  propId: string;
  syncedVersion: number;
  syncStatus: AssetSyncStatus;
}

/**
 * 剧本生成步骤
 * 
 * @typedef {'structure'|'visuals'|'shots'} ScriptGenerationStep
 *   - structure: 结构解析 (Agent 1)
 *   - visuals: 视觉增强 (Agent 2)
 *   - shots: 分镜生成 (Agent 3)
 */
export type ScriptGenerationStep = 'structure' | 'visuals' | 'shots';

/**
 * 剧本生成检查点 - 支持断点续传
 * 
 * @interface ScriptGenerationCheckpoint
 * @property {ScriptGenerationStep} step - 下一步骤
 * @property {string} configKey - 配置指纹(用于验证检查点有效性)
 * @property {ScriptData|null} [scriptData] - 中间结果数据
 * @property {number} updatedAt - 更新时间戳
 */
export interface ScriptGenerationCheckpoint {
  step: ScriptGenerationStep;
  configKey: string;
  scriptData?: ScriptData | null;
  updatedAt: number;
}

/**
 * 单集(Episode) - 视频创作的基本工作单元
 * 
 * 包含完整的创作流程：剧本编辑 → 资产管理 → 分镜设计 → 视频生成 → 导出。
 * 
 * @interface Episode
 * @property {string} id - 单集唯一标识
 * @property {string} projectId - 所属项目ID
 * @property {string} seriesId - 所属系列ID
 * @property {number} episodeNumber - 集数
 * @property {string} title - 单集标题
 * @property {number} createdAt - 创建时间戳
 * @property {number} lastModified - 最后修改时间戳
 * @property {'script'|'assets'|'director'|'export'|'prompts'} stage - 当前阶段
 * @property {string} rawScript - 原始剧本文本
 * @property {string} targetDuration - 目标时长
 * @property {string} language - 语言
 * @property {string} visualStyle - 视觉风格
 * @property {string} shotGenerationModel - 分镜生成模型
 * @property {ScriptData|null} scriptData - 结构化剧本数据
 * @property {Shot[]} shots - 分镜列表
 * @property {boolean} isParsingScript - 是否正在解析剧本
 * @property {RenderLog[]} renderLogs - 渲染日志
 * @property {EpisodeCharacterRef[]} characterRefs - 角色引用
 * @property {EpisodeSceneRef[]} sceneRefs - 场景引用
 * @property {EpisodePropRef[]} propRefs - 道具引用
 * @property {PromptTemplateOverrides} [promptTemplateOverrides] - 提示词模板覆盖
 * @property {ScriptGenerationCheckpoint|null} [scriptGenerationCheckpoint] - 生成检查点
 */
export interface Episode {
  id: string;
  projectId: string;
  seriesId: string;
  episodeNumber: number;
  title: string;
  createdAt: number;
  lastModified: number;
  stage: 'script' | 'assets' | 'director' | 'export' | 'prompts';
  rawScript: string;
  targetDuration: string;
  language: string;
  visualStyle: string;
  shotGenerationModel: string;
  scriptData: ScriptData | null;
  shots: Shot[];
  isParsingScript: boolean;
  renderLogs: RenderLog[];
  characterRefs: EpisodeCharacterRef[];
  sceneRefs: EpisodeSceneRef[];
  propRefs: EpisodePropRef[];
  promptTemplateOverrides?: PromptTemplateOverrides;
  scriptGenerationCheckpoint?: ScriptGenerationCheckpoint | null;
}

/**
 * 项目状态 - Episode的别名
 * 
 * @typedef {Episode} ProjectState
 */
export type ProjectState = Episode;

// ============================================
// 模型管理相关类型定义
// ============================================

/**
 * 横竖屏比例类型
 * 
 * @typedef {'16:9'|'9:16'|'1:1'} AspectRatio
 *   - 16:9: 横屏（默认）
 *   - 9:16: 竖屏
 *   - 1:1: 方形
 */
export type AspectRatio = '16:9' | '9:16' | '1:1';

/**
 * 视频时长类型（仅异步视频模型支持）
 * 
 * @typedef {4|5|8|10|12|15} VideoDuration
 */
export type VideoDuration = 4 | 5 | 8 | 10 | 12 | 15;

/**
 * 模型提供商配置
 * 
 * @interface ModelProvider
 * @property {string} id - 提供商唯一标识
 * @property {string} name - 提供商名称
 * @property {string} baseUrl - API基础URL，如 'https://aiyiwei.vip'
 * @property {string} [apiKey] - 可选的独立API Key
 * @property {boolean} [isDefault] - 是否为默认提供商
 * @property {boolean} [isBuiltIn] - 是否为内置提供商（不可删除）
 */
export interface ModelProvider {
  id: string;
  name: string;
  baseUrl: string;  // API 基础 URL，如 'https://aiyiwei.vip'
  apiKey?: string;  // 可选的独立 API Key（如果不设置则使用全局 API Key）
  isDefault?: boolean;  // 是否为默认提供商
  isBuiltIn?: boolean;  // 是否为内置提供商（不可删除）
}

/**
 * 对话模型配置
 * 
 * @interface ChatModelConfig
 * @property {string} providerId - 提供商ID
 * @property {string} modelName - 模型名称，如 'gpt-5.1', 'gpt-5.2', 'gpt-5.4'
 * @property {string} [endpoint] - API端点，默认为 '/v1/chat/completions'
 */
export interface ChatModelConfig {
  providerId: string;
  modelName: string;  // 如 'gpt-5.1', 'gpt-5.2', 'gpt-5.4'
  endpoint?: string;  // API 端点，默认为 '/v1/chat/completions'
}

/**
 * 画图模型配置
 * 
 * @interface ImageModelConfig
 * @property {string} providerId - 提供商ID
 * @property {string} modelName - 模型名称，如 'gemini-3-pro-image-preview'
 * @property {string} [endpoint] - API端点，默认为 '/v1beta/models/{modelName}:generateContent'
 */
export interface ImageModelConfig {
  providerId: string;
  modelName: string;  // 如 'gemini-3-pro-image-preview'
  endpoint?: string;  // API 端点，默认为 '/v1beta/models/{modelName}:generateContent'
}

/**
 * 视频模型配置
 * 
 * @interface VideoModelConfig
 * @property {string} providerId - 提供商ID
 * @property {'sora'|'veo'} type - 模型类型: sora(异步) / veo(同步)
 * @property {string} modelName - 基础模型名，如 'sora-2', 'veo_3_1-fast'
 * @property {string} [endpoint] - API端点
 */
export interface VideoModelConfig {
  providerId: string;
  type: 'sora' | 'veo';  // sora 使用异步 API，veo 使用同步 API
  modelName: string;  // 基础模型名，如 'sora-2', 'veo_3_1-fast'
  endpoint?: string;  // API 端点
}

/**
 * 完整的模型配置
 * 
 * @interface ModelConfig
 * @property {ChatModelConfig} chatModel - 对话模型配置
 * @property {ImageModelConfig} imageModel - 画图模型配置
 * @property {VideoModelConfig} videoModel - 视频模型配置
 */
export interface ModelConfig {
  chatModel: ChatModelConfig;
  imageModel: ImageModelConfig;
  videoModel: VideoModelConfig;
}

/**
 * 模型管理全局状态
 * 
 * @interface ModelManagerState
 * @property {ModelProvider[]} providers - 提供商列表
 * @property {ModelConfig} currentConfig - 当前模型配置
 * @property {AspectRatio} defaultAspectRatio - 默认横竖屏比例
 * @property {VideoDuration} defaultVideoDuration - 默认视频时长
 */
export interface ModelManagerState {
  providers: ModelProvider[];
  currentConfig: ModelConfig;
  defaultAspectRatio: AspectRatio;
  defaultVideoDuration: VideoDuration;
}
