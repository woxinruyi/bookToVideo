/**
 * @fileoverview StageScript - 剧本编辑主组件
 * @module components/StageScript
 * @author AI Director Team
 * 
 * @description
 * 剧本编辑阶段的核心组件，提供：
 * 1. 剧本解析 (Agent 1+2+3) - 原始文本→结构化剧本→分镜
 * 2. 剧本续写 - AI智能续写剧本内容
 * 3. 剧本改写 - 局部/流式改写优化
 * 4. 视觉风格推断 - 从参考图片推断风格
 * 5. 移动端适配 - Tab切换适配小屏幕
 * 
 * @flow
 * 
 * 剧本解析流程 (analyze 函数):
 * ```
 * 用户点击"分析剧本"
 *     ├── 检查配置有效性
 *     ├── 加载检查点 (checkpoint)
 *     ├── 如果 checkpoint.step = 'structure'
 *     │   └── parseScriptStructure()          - Agent 1
 *     ├── 如果 checkpoint.step = 'visuals'
 *     │   └── enrichScriptDataVisuals()        - Agent 2
 *     ├── 如果 checkpoint.step = 'shots'
 *     │   └── generateShotList()               - Agent 3
 *     └── updateProject() - 保存结果
 * ```
 * 
 * 移动端Tab切换:
 * ```
 * activeTab
 *     ├── 'story'  → SceneBreakdown (场景分析)
 *     ├── 'script' → ScriptEditor (剧本编辑器)
 *     └── 'config' → ConfigPanel (配置面板)
 * ```
 * 
 * @dependencies
 * - aiService: 剧本解析/续写/改写服务
 * - assetMatchService: 资产匹配
 * - useMobileDetect: 移动端检测
 * 
 * @external
 * - IndexedDB: 检查点持久化
 * - AI API: 剧本生成
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ProjectState, ScriptData, ScriptGenerationCheckpoint, ScriptGenerationStep, Shot } from '../../types';
import { useAlert } from '../GlobalAlert';
import { useMobileDetect } from '../../hooks/useMobileDetect';
import { FileText, Film, SlidersHorizontal, Download, ChevronLeft, Settings } from 'lucide-react';
import {
  parseScriptStructure,
  enrichScriptDataVisuals,
  generateShotList,
  continueScript,
  continueScriptStream,
  rewriteScript,
  rewriteScriptStream,
  rewriteScriptSegment,
  rewriteScriptSegmentStream,
  setScriptLogCallback,
  clearScriptLogCallback,
  logScriptProgress,
  inferVisualStyleFromImage,
} from '../../services/aiService';
import { getFinalValue, validateConfig } from './utils';
import { DEFAULTS, SCRIPT_SOFT_LIMIT, SCRIPT_HARD_LIMIT } from './constants';
import ConfigPanel from './ConfigPanel';
import ScriptEditor from './ScriptEditor';
import SceneBreakdown from './SceneBreakdown';
import AssetMatchDialog from './AssetMatchDialog';
import { findAssetMatches, applyAssetMatches, AssetMatchResult } from '../../services/assetMatchService';
import { loadSeriesProject } from '../../services/storageService';
import { resolvePromptTemplateConfig } from '../../services/promptTemplateService';
import {
  filterBySceneIdCompat,
  getNextMainShotId,
  getNextSubShotId,
  getShotDisplayLabel,
  sceneIdsMatch,
  getShotGroupPrefix,
  shotBelongsToGroup,
} from '../../services/storyboardIdUtils';

// ============================================
// 类型定义
// ============================================

/**
 * 组件属性接口
 * 
 * @interface Props
 * @property {ProjectState} project - 当前项目状态
 * @property {Function} updateProject - 更新项目状态的回调
 * @property {Function} [onShowModelConfig] - 显示模型配置回调
 * @property {Function} [onGeneratingChange] - 生成状态变化回调
 */
interface Props {
  project: ProjectState;
  updateProject: (updates: Partial<ProjectState> | ((prev: ProjectState) => ProjectState)) => void;
  onShowModelConfig?: () => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
}

/**
 * Tab模式类型
 * 
 * @typedef {'story'|'script'|'config'} TabMode
 */
type TabMode = 'story' | 'script' | 'config';

/**
 * 分析流程步骤类型
 * 
 * @typedef {ScriptGenerationStep|'done'} AnalyzeRunStep
 */
type AnalyzeRunStep = ScriptGenerationStep | 'done';

// ============================================
// 组件实现
// ============================================

/**
 * StageScript - 剧本编辑主组件
 * 
 * 提供完整的剧本编辑、解析、续写、改写功能。
 * 
 * @param {Props} props - 组件属性
 * @returns {JSX.Element}
 */
const StageScript: React.FC<Props> = ({ project, updateProject, onShowModelConfig, onGeneratingChange }) => {
  const { showAlert } = useAlert();
  const { isMobile } = useMobileDetect();
  const promptTemplates = useMemo(
    () => resolvePromptTemplateConfig(project.promptTemplateOverrides),
    [project.promptTemplateOverrides]
  );
  const [activeTab, setActiveTab] = useState<TabMode>(project.scriptData ? 'script' : 'story');

  /**
   * 获取最终值 - 处理自定义输入
   * 
   * 如果选择的值不是 'custom'，直接返回选择值；
   * 否则返回自定义输入值或回退值。
   * 
   * @param {string} selected - 选择的值
   * @param {string} customInput - 自定义输入
   * @param {string} fallback - 回退值
   * @returns {string} 最终使用的值
   */
  const getDraftValue = (selected: string, customInput: string, fallback: string): string => {
    if (selected !== 'custom') return selected;
    const trimmed = customInput.trim();
    return trimmed || fallback;
  };

  /**
   * 计算字符串哈希值
   * 
   * 使用 DJB2 算法计算字符串哈希，用于生成配置指纹。
   * 
   * @param {string} raw - 原始字符串
   * @returns {string} 哈希值
   */
  const hashRaw = (raw: string): string => {
    let hash = 5381;
    for (let i = 0; i < raw.length; i += 1) {
      hash = ((hash << 5) + hash) ^ raw.charCodeAt(i);
    }
    return `${(hash >>> 0).toString(16)}-${raw.length}`;
  };

  /**
   * 构建分析配置指纹
   * 
   * 用于检测剧本配置是否变化，决定是否复用已有结果。
   * 
   * @param {Object} input - 配置输入
   * @param {string} input.script - 剧本文本
   * @param {string} input.language - 语言
   * @param {string} input.targetDuration - 目标时长
   * @param {string} input.model - 模型
   * @param {string} input.visualStyle - 视觉风格
   * @param {boolean} input.enableQualityCheck - 是否启用质量检查
   * @returns {string} 配置指纹
   */
  const buildAnalyzeConfigKey = (input: {
    script: string;
    language: string;
    targetDuration: string;
    model: string;
    visualStyle: string;
    enableQualityCheck: boolean;
  }): string => {
    const raw = JSON.stringify(input);
    return `v1-${hashRaw(raw)}`;
  };

  /**
   * 构建步骤指纹
   * 
   * @param {ScriptGenerationStep} step - 生成步骤
   * @param {Record<string, unknown>} payload - 步骤数据
   * @returns {string} 步骤指纹
   */
  const buildStepKey = (step: ScriptGenerationStep, payload: Record<string, unknown>): string => {
    return `${step}-${hashRaw(JSON.stringify(payload))}`;
  };

  /**
   * 标准化资产键名
   * 
   * 用于资产匹配，去除特殊字符并统一大小写。
   * 
   * @param {string} value - 原始值
   * @returns {string} 标准化后的键名
   */
  const normalizeAssetKey = (value: string): string => {
    return String(value || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  /**
   * 深拷贝剧本数据
   * 
   * 优先使用 structuredClone，降级使用 JSON.parse/stringify。
   * 
   * @param {ScriptData} data - 剧本数据
   * @returns {ScriptData} 拷贝后的数据
   */
  const cloneScriptData = (data: ScriptData): ScriptData => {
    if (typeof structuredClone === 'function') {
      return structuredClone(data);
    }
    return JSON.parse(JSON.stringify(data)) as ScriptData;
  };

  /**
   * 按键去重数组
   * 
   * @template T - 数组项类型
   * @param {T[]} items - 数组
   * @param {(item: T) => string} getKey - 获取键的函数
   * @returns {T[]} 去重后的数组
   */
  const dedupeByKey = <T,>(items: T[], getKey: (item: T) => string): T[] => {
    const map = new Map<string, T>();
    items.forEach(item => map.set(getKey(item), item));
    return Array.from(map.values());
  };

  /**
   * 从剧本数据重建资产引用
   * 
   * 根据剧本中的角色/场景/道具数据，重建资产库引用关系。
   * 用于剧本解析后与资产库的关联。
   * 
   * @param {ScriptData} scriptData - 剧本数据
   * @returns {Pick<ProjectState, 'characterRefs' | 'sceneRefs' | 'propRefs'>} 资产引用对象
   */
  const rebuildAssetRefsFromScriptData = (
    scriptData: ScriptData
  ): Pick<ProjectState, 'characterRefs' | 'sceneRefs' | 'propRefs'> => {
    const characterRefs = dedupeByKey(
      (scriptData.characters || [])
        .filter(char => !!char.libraryId)
        .map(char => ({
          characterId: char.libraryId as string,
          syncedVersion: char.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.characterId
    );

    const sceneRefs = dedupeByKey(
      (scriptData.scenes || [])
        .filter(scene => !!scene.libraryId)
        .map(scene => ({
          sceneId: scene.libraryId as string,
          syncedVersion: scene.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.sceneId
    );

    const propRefs = dedupeByKey(
      (scriptData.props || [])
        .filter(prop => !!prop.libraryId)
        .map(prop => ({
          propId: prop.libraryId as string,
          syncedVersion: prop.libraryVersion || 1,
          syncStatus: 'synced' as const,
        })),
      ref => ref.propId
    );

    return { characterRefs, sceneRefs, propRefs };
  };

  /**
   * 附加生成元数据到剧本
   * 
   * @param {ScriptData} source - 源剧本数据
   * @param {Partial<NonNullable<ScriptData['generationMeta']>>} patch - 元数据补丁
   * @returns {ScriptData} 更新后的剧本数据
   */
  const attachGenerationMeta = (
    source: ScriptData,
    patch: Partial<NonNullable<ScriptData['generationMeta']>>
  ): ScriptData => ({
    ...source,
    generationMeta: {
      ...(source.generationMeta || {}),
      ...patch,
      generatedAt: Date.now()
    }
  });

  /**
   * 构建资产复用查找表
   * 
   * 创建按ID和按名称索引的资产映射，用于智能复用已有视觉数据。
   * 
   * @template T - 资产类型
   * @param {T[]} items - 资产数组
   * @param {(item: T) => string} getKey - 获取资产名称键的函数
   * @returns {{byId: Map<string, T>; byKey: Map<string, T>}} 查找表对象
   */
  const buildReuseLookup = <T extends { id: string }>(
    items: T[],
    getKey: (item: T) => string
  ): { byId: Map<string, T>; byKey: Map<string, T> } => {
    const byId = new Map<string, T>();
    const byKey = new Map<string, T>();
    for (const item of items) {
      const id = String(item.id);
      byId.set(id, item);
      const key = normalizeAssetKey(getKey(item));
      if (key && !byKey.has(key)) {
        byKey.set(key, item);
      }
    }
    return { byId, byKey };
  };

  /**
   * 复用之前剧本的视觉数据
   * 
   * 当剧本结构变化但语言/风格/模型不变时，复用已有的角色/场景/道具视觉提示词，
   * 避免重复生成，节省时间和费用。
   * 
   * @param {ScriptData} current - 当前剧本数据
   * @param {ScriptData | null} previous - 之前的剧本数据
   * @param {boolean} reuseArtDirection - 是否复用美术指导
   * @returns {ScriptData} 合并后的剧本数据
   */
  const reuseVisualDataFromPrevious = (
    current: ScriptData,
    previous: ScriptData | null,
    reuseArtDirection: boolean
  ): ScriptData => {
    if (!previous) return current;
    const next = cloneScriptData(current);

    const previousCharacters = buildReuseLookup(previous.characters || [], (item) => item.name);
    next.characters = (next.characters || []).map((character) => {
      const direct = previousCharacters.byId.get(String(character.id));
      const byName = previousCharacters.byKey.get(normalizeAssetKey(character.name));
      const match = direct || byName;
      if (!match) return character;
      return {
        ...character,
        visualPrompt: character.visualPrompt || match.visualPrompt,
        negativePrompt: character.negativePrompt || match.negativePrompt,
        promptVersions: character.promptVersions || match.promptVersions,
        referenceImage: character.referenceImage || match.referenceImage,
        turnaround: character.turnaround || match.turnaround,
        variations: character.variations?.length ? character.variations : (match.variations || []),
        status: character.status || match.status,
        libraryId: character.libraryId || match.libraryId,
        libraryVersion: character.libraryVersion || match.libraryVersion,
        version: character.version || match.version
      };
    });

    const previousScenes = buildReuseLookup(previous.scenes || [], (item) => item.location);
    next.scenes = (next.scenes || []).map((scene) => {
      const direct = previousScenes.byId.get(String(scene.id));
      const byLocation = previousScenes.byKey.get(normalizeAssetKey(scene.location));
      const match = direct || byLocation;
      if (!match) return scene;
      return {
        ...scene,
        visualPrompt: scene.visualPrompt || match.visualPrompt,
        negativePrompt: scene.negativePrompt || match.negativePrompt,
        promptVersions: scene.promptVersions || match.promptVersions,
        referenceImage: scene.referenceImage || match.referenceImage,
        status: scene.status || match.status,
        libraryId: scene.libraryId || match.libraryId,
        libraryVersion: scene.libraryVersion || match.libraryVersion,
        version: scene.version || match.version
      };
    });

    const previousProps = buildReuseLookup(previous.props || [], (item) => item.name);
    next.props = (next.props || []).map((prop) => {
      const direct = previousProps.byId.get(String(prop.id));
      const byName = previousProps.byKey.get(normalizeAssetKey(prop.name));
      const match = direct || byName;
      if (!match) return prop;
      return {
        ...prop,
        visualPrompt: prop.visualPrompt || match.visualPrompt,
        negativePrompt: prop.negativePrompt || match.negativePrompt,
        promptVersions: prop.promptVersions || match.promptVersions,
        referenceImage: prop.referenceImage || match.referenceImage,
        status: prop.status || match.status,
        libraryId: prop.libraryId || match.libraryId,
        libraryVersion: prop.libraryVersion || match.libraryVersion,
        version: prop.version || match.version
      };
    });

    if (reuseArtDirection && !next.artDirection && previous.artDirection) {
      next.artDirection = previous.artDirection;
    }

    return next;
  };

  /**
   * 判断是否为占位符项目标题
   * 
   * 检测自动生成或默认的标题格式。
   * 
   * @param {string} value - 标题值
   * @returns {boolean} 是否为占位符
   */
  const isPlaceholderProjectTitle = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return true;
    if (/^untitled\b/i.test(trimmed)) return true;
    if (/^episode\s*\d+$/i.test(trimmed)) return true;
    if (/^project\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/i.test(trimmed)) return true;
    return false;
  };

  /**
   * 补充剧本数据元信息
   * 
   * 为剧本数据添加时长、语言、风格、模型等元信息，
   * 并根据用户输入的标题更新剧本标题（如果不是占位符）。
   * 
   * @param {ScriptData} source - 源剧本数据
   * @param {Object} params - 参数对象
   * @param {string} params.targetDuration - 目标时长
   * @param {string} params.language - 语言
   * @param {string} params.visualStyle - 视觉风格
   * @param {string} params.model - 模型
   * @param {string} params.localTitle - 本地标题
   * @returns {ScriptData} 补充后的剧本数据
   */
  const hydrateScriptDataMeta = (
    source: ScriptData,
    params: {
      targetDuration: string;
      language: string;
      visualStyle: string;
      model: string;
      localTitle: string;
    }
  ): ScriptData => {
    const next: ScriptData = {
      ...source,
      targetDuration: params.targetDuration,
      language: params.language,
      visualStyle: params.visualStyle,
      shotGenerationModel: params.model
    };
    const trimmedTitle = params.localTitle.trim();
    if (!isPlaceholderProjectTitle(trimmedTitle)) {
      next.title = trimmedTitle;
    }
    return next;
  };

  /**
   * 创建剧本分析检查点
   * 
   * 用于断点续传，保存当前进度以便失败后从断点继续。
   * 
   * @param {ScriptGenerationStep} step - 当前步骤
   * @param {string} configKey - 配置指纹
   * @param {ScriptData} [scriptData] - 中间结果数据
   * @returns {ScriptGenerationCheckpoint} 检查点对象
   */
  const createAnalyzeCheckpoint = (
    step: ScriptGenerationStep,
    configKey: string,
    scriptData?: ScriptData | null
  ): ScriptGenerationCheckpoint => ({
    step,
    configKey,
    scriptData: scriptData || null,
    updatedAt: Date.now()
  });

  /**
   * 判断错误是否为中止/取消错误
   * 
   * @param {unknown} err - 错误对象
   * @param {AbortSignal} [signal] - 中止信号
   * @returns {boolean} 是否为中止错误
   */
  const isAbortError = (err: unknown, signal?: AbortSignal): boolean => {
    if (signal?.aborted) return true;
    const message = String((err as any)?.message || '').toLowerCase();
    return (
      message.includes('abort') ||
      message.includes('aborted') ||
      message.includes('cancel') ||
      message.includes('canceled') ||
      message.includes('取消')
    );
  };

  // ============================================
  // 状态定义
  // ============================================
  
  // Configuration state
  const [localScript, setLocalScript] = useState(project.rawScript);
  const [localTitle, setLocalTitle] = useState(project.title);
  const [localDuration, setLocalDuration] = useState(project.targetDuration || DEFAULTS.duration);
  const [localLanguage, setLocalLanguage] = useState(project.language || DEFAULTS.language);
  const [localModel, setLocalModel] = useState(project.shotGenerationModel || DEFAULTS.model);
  const [localVisualStyle, setLocalVisualStyle] = useState(project.visualStyle || DEFAULTS.visualStyle);
  const [enableQualityCheck, setEnableQualityCheck] = useState(true);
  const [customDurationInput, setCustomDurationInput] = useState('');
  const [customModelInput, setCustomModelInput] = useState('');
  const [customStyleInput, setCustomStyleInput] = useState('');
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number } | null>(null);
  
  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [isInferringVisualStyle, setIsInferringVisualStyle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processingMessage, setProcessingMessage] = useState('');
  const [processingLogs, setProcessingLogs] = useState<string[]>([]);

  // Asset match state
  const [pendingParseResult, setPendingParseResult] = useState<{
    scriptData: ScriptData;
    shots: Shot[];
    matches: AssetMatchResult;
    title: string;
  } | null>(null);

  // Editing state - unified
  const [editingCharacterId, setEditingCharacterId] = useState<string | null>(null);
  const [editingCharacterPrompt, setEditingCharacterPrompt] = useState('');
  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [editingShotPrompt, setEditingShotPrompt] = useState('');
  const [editingShotCharactersId, setEditingShotCharactersId] = useState<string | null>(null);
  const [editingShotActionId, setEditingShotActionId] = useState<string | null>(null);
  const [editingShotActionText, setEditingShotActionText] = useState('');
  const [editingShotDialogueText, setEditingShotDialogueText] = useState('');
  const [lastRewriteSnapshot, setLastRewriteSnapshot] = useState<string | null>(null);
  const analyzeAbortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLocalScript(project.rawScript);
    setLocalTitle(project.title);
    setLocalDuration(project.targetDuration || DEFAULTS.duration);
    setLocalLanguage(project.language || DEFAULTS.language);
    setLocalModel(project.shotGenerationModel || DEFAULTS.model);
    setLocalVisualStyle(project.visualStyle || DEFAULTS.visualStyle);
    setEnableQualityCheck(true);
    setRewriteInstruction('');
    setSelectionRange(null);
    setLastRewriteSnapshot(null);
    setIsInferringVisualStyle(false);
  }, [project.id]);

  // 上报生成状态给父组件，用于导航锁定
  useEffect(() => {
    const generating = isProcessing || isContinuing || isRewriting || isInferringVisualStyle;
    onGeneratingChange?.(generating);
  }, [isProcessing, isContinuing, isRewriting, isInferringVisualStyle]);

  // 组件卸载时重置生成状态
  useEffect(() => {
    return () => {
      analyzeAbortControllerRef.current?.abort();
      onGeneratingChange?.(false);
    };
  }, []);

  useEffect(() => {
    setScriptLogCallback((message) => {
      setProcessingLogs(prev => {
        const next = [...prev, message];
        return next.slice(-8);
      });
    });

    return () => clearScriptLogCallback();
  }, []);

  useEffect(() => {
    if (isProcessing || isContinuing || isRewriting) return;

    const draftDuration = getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration);
    const draftModel = getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model);
    const draftVisualStyle = getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle);

    const draftUpdates = {
      rawScript: localScript,
      title: localTitle,
      targetDuration: draftDuration,
      language: localLanguage,
      shotGenerationModel: draftModel,
      visualStyle: draftVisualStyle,
    };

    const unchanged =
      draftUpdates.rawScript === project.rawScript &&
      draftUpdates.title === project.title &&
      draftUpdates.targetDuration === project.targetDuration &&
      draftUpdates.language === project.language &&
      draftUpdates.shotGenerationModel === project.shotGenerationModel &&
      draftUpdates.visualStyle === project.visualStyle;

    if (unchanged) return;

    const timeoutId = window.setTimeout(() => {
      updateProject(draftUpdates);
    }, 450);

    return () => window.clearTimeout(timeoutId);
  }, [
    isProcessing,
    isContinuing,
    isRewriting,
    localScript,
    localTitle,
    localDuration,
    customDurationInput,
    localLanguage,
    localModel,
    customModelInput,
    localVisualStyle,
    customStyleInput,
    project.rawScript,
    project.title,
    project.targetDuration,
    project.language,
    project.shotGenerationModel,
    project.visualStyle,
    updateProject
  ]);

  /**
   * 将文件转换为 Data URL
   * 
   * @param {File} file - 文件对象
   * @returns {Promise<string>} Data URL
   */
  const fileToDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  /**
   * 从参考图片推断视觉风格
   * 
   * 用户上传图片后，调用 AI 分析图片风格并生成视觉提示词。
   * 
   * @param {File} file - 图片文件
   * @returns {Promise<void>}
   */
  const handleInferVisualStyleByImage = async (file: File) => {
    if (isInferringVisualStyle || isProcessing || isContinuing || isRewriting) {
      return;
    }
    const finalModel = getFinalValue(localModel, customModelInput);

    if (!finalModel) {
      setError('Please choose or input a chat model first.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (PNG/JPG/WebP).');
      return;
    }

    setIsInferringVisualStyle(true);
    setError(null);

    try {
      const imageDataUrl = await fileToDataUrl(file);
      const result = await inferVisualStyleFromImage(
        imageDataUrl,
        finalModel,
        localLanguage
      );

      const inferredPrompt = String(result.stylePrompt || result.styleLabel || '').trim();
      if (!inferredPrompt) {
        throw new Error('empty style prompt returned');
      }
      setLocalVisualStyle('custom');
      setCustomStyleInput(inferredPrompt);

      const confidenceText = typeof result.confidence === 'number'
        ? `（置信度 ${(result.confidence * 100).toFixed(0)}%）`
        : '';
      showAlert(`风格提示词已生成${confidenceText}`, { type: 'success' });
    } catch (err: any) {
      console.error(err);
      setError(`Style inference failed: ${err?.message || 'request failed'}`);
    } finally {
      setIsInferringVisualStyle(false);
    }
  };

  /**
   * 分析剧本
   * 
   * 核心剧本解析流程：
   * 1. 检查配置有效性
   * 2. 计算配置指纹，检测是否有检查点可恢复
   * 3. 按步骤执行：structure → visuals → shots
   * 4. 支持断点续传、增量生成、场景复用
   * 5. 资产匹配检查
   * 
   * @returns {Promise<void>}
   */
  const handleAnalyze = async () => {
    const finalDuration = getFinalValue(localDuration, customDurationInput);
    const finalModel = getFinalValue(localModel, customModelInput);
    const finalVisualStyle = getFinalValue(localVisualStyle, customStyleInput);

    const validation = validateConfig({
      script: localScript,
      duration: finalDuration,
      model: finalModel,
      visualStyle: finalVisualStyle
    });

    if (!validation.valid) {
      setError(validation.error);
      if (localScript.length > SCRIPT_HARD_LIMIT && validation.error) {
        showAlert(validation.error, { type: 'warning' });
      }
      return;
    }

    const previousScriptData = project.scriptData || null;
    const previousShots = Array.isArray(project.shots) ? project.shots : [];

    const structureKey = buildStepKey('structure', {
      script: localScript,
      language: localLanguage
    });
    const visualsKey = buildStepKey('visuals', {
      structureKey,
      language: localLanguage,
      model: finalModel,
      visualStyle: finalVisualStyle
    });
    const shotsKey = buildStepKey('shots', {
      visualsKey,
      model: finalModel,
      targetDuration: finalDuration,
      enableQualityCheck
    });

    const analyzeConfigKey = buildAnalyzeConfigKey({
      script: localScript,
      language: localLanguage,
      targetDuration: finalDuration,
      model: finalModel,
      visualStyle: finalVisualStyle,
      enableQualityCheck
    });
    const savedCheckpoint = project.scriptGenerationCheckpoint;
    const resumeCheckpoint =
      savedCheckpoint && savedCheckpoint.configKey === analyzeConfigKey
        ? savedCheckpoint
        : null;

    let nextStep: AnalyzeRunStep = 'structure';
    let workingScriptData: ScriptData | null = resumeCheckpoint?.scriptData || previousScriptData || null;
    let shouldGenerateOnlyMissingVisuals = false;
    let reuseUnchangedScenes = !!previousScriptData && previousShots.length > 0;

    if (resumeCheckpoint?.scriptData) {
      nextStep = resumeCheckpoint.step;
      shouldGenerateOnlyMissingVisuals = resumeCheckpoint.step === 'visuals';
    } else {
      const meta = previousScriptData?.generationMeta;
      if (!previousScriptData || !meta?.structureKey) {
        nextStep = 'structure';
      } else if (meta.structureKey !== structureKey) {
        nextStep = 'structure';
      } else if (meta.visualsKey !== visualsKey) {
        nextStep = 'visuals';
      } else if (meta.shotsKey !== shotsKey || previousShots.length === 0) {
        nextStep = 'shots';
      } else {
        nextStep = 'done';
      }

      const visualsInputStable =
        !!previousScriptData &&
        previousScriptData.language === localLanguage &&
        previousScriptData.visualStyle === finalVisualStyle &&
        previousScriptData.shotGenerationModel === finalModel;
      shouldGenerateOnlyMissingVisuals = nextStep === 'structure' && visualsInputStable;
    }

    if (nextStep === 'done') {
      setError(null);
      setProcessingLogs([]);
      logScriptProgress('配置未变化，已复用现有分镜结果。');
      showAlert('未检测到变更，已复用现有分镜结果。', { type: 'success' });
      setActiveTab('script');
      return;
    }

    if (!workingScriptData && nextStep !== 'structure') {
      nextStep = 'structure';
      shouldGenerateOnlyMissingVisuals = false;
    }

    analyzeAbortControllerRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortControllerRef.current = controller;

    console.log('📌 用户选择的模型:', localModel);
    console.log('📌 最终使用的模型:', finalModel);
    console.log('🎨 视觉风格:', finalVisualStyle);
    logScriptProgress(`已选择模型：${localModel}`);
    logScriptProgress(`最终使用模型：${finalModel}`);
    logScriptProgress(`视觉风格：${finalVisualStyle}`);
    if (resumeCheckpoint) {
      logScriptProgress(`检测到断点，将从 ${resumeCheckpoint.step} 步骤继续`);
    }

    setIsProcessing(true);
    setProcessingMessage('正在准备生成流程...');
    setProcessingLogs([]);
    setError(null);

    try {
      updateProject({
        title: localTitle,
        rawScript: localScript,
        targetDuration: finalDuration,
        language: localLanguage,
        visualStyle: finalVisualStyle,
        shotGenerationModel: finalModel,
        isParsingScript: true,
        scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
      });

      if (nextStep === 'structure' || !workingScriptData) {
        setProcessingMessage('正在解析剧本结构...');
        logScriptProgress('开始解析剧本结构...');
        const structured = await parseScriptStructure(
          localScript,
          localLanguage,
          finalModel,
          controller.signal
        );
        const hydrated = hydrateScriptDataMeta(structured, {
          targetDuration: finalDuration,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        });
        const canReuseVisualData =
          !!previousScriptData &&
          previousScriptData.language === localLanguage &&
          previousScriptData.visualStyle === finalVisualStyle &&
          previousScriptData.shotGenerationModel === finalModel;
        workingScriptData = reuseVisualDataFromPrevious(hydrated, previousScriptData, canReuseVisualData);
        workingScriptData = attachGenerationMeta(workingScriptData, { structureKey });
        shouldGenerateOnlyMissingVisuals = canReuseVisualData;
        nextStep = 'visuals';
        updateProject({
          scriptData: workingScriptData,
          isParsingScript: true,
          scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
        });
      }

      if (nextStep === 'visuals') {
        const visualPassMode = shouldGenerateOnlyMissingVisuals ? '增量补全' : '全量重建';
        setProcessingMessage(`正在生成角色/场景/道具视觉提示词（${visualPassMode}）...`);
        logScriptProgress(`开始生成视觉提示词（${visualPassMode}）...`);
        if (!shouldGenerateOnlyMissingVisuals) {
          reuseUnchangedScenes = false;
        }
        const enriched = await enrichScriptDataVisuals(
          workingScriptData!,
          finalModel,
          finalVisualStyle,
          localLanguage,
          {
            abortSignal: controller.signal,
            onlyMissing: shouldGenerateOnlyMissingVisuals
          }
        );
        const hydrated = hydrateScriptDataMeta(enriched, {
          targetDuration: finalDuration,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        });
        workingScriptData = attachGenerationMeta(hydrated, { structureKey, visualsKey });
        nextStep = 'shots';
        updateProject({
          scriptData: workingScriptData,
          isParsingScript: true,
          scriptGenerationCheckpoint: createAnalyzeCheckpoint(nextStep, analyzeConfigKey, workingScriptData)
        });
      } else {
        workingScriptData = attachGenerationMeta(workingScriptData!, { structureKey, visualsKey });
      }

      setProcessingMessage('正在生成分镜...');
      logScriptProgress(
        reuseUnchangedScenes
          ? '开始生成分镜（启用未变场景复用）...'
          : '开始生成分镜...'
      );
      logScriptProgress(enableQualityCheck ? '已启用分镜质量校验与自动修复。' : '分镜质量校验已关闭。');
      const shots = await generateShotList(workingScriptData!, finalModel, {
        abortSignal: controller.signal,
        previousScriptData,
        previousShots,
        reuseUnchangedScenes,
        enableQualityCheck,
        promptTemplates,
      });
      workingScriptData = attachGenerationMeta(
        hydrateScriptDataMeta(workingScriptData!, {
          targetDuration: finalDuration,
          language: localLanguage,
          visualStyle: finalVisualStyle,
          model: finalModel,
          localTitle
        }),
        { structureKey, visualsKey, shotsKey }
      );

      if (project.projectId) {
        try {
          const seriesProject = await loadSeriesProject(project.projectId);
          if (seriesProject) {
            const matches = findAssetMatches(workingScriptData!, seriesProject);
            if (matches.hasAnyMatch) {
              setPendingParseResult({
                scriptData: workingScriptData!,
                shots,
                matches,
                title: workingScriptData!.title
              });
              updateProject({
                isParsingScript: false,
                scriptGenerationCheckpoint: null
              });
              setIsProcessing(false);
              setProcessingMessage('');
              return;
            }
          }
        } catch (e) {
          console.warn('Asset match check failed, proceeding without match:', e);
        }
      }

      const rebuiltRefs = rebuildAssetRefsFromScriptData(workingScriptData!);
      updateProject({
        scriptData: workingScriptData!,
        shots,
        characterRefs: rebuiltRefs.characterRefs,
        sceneRefs: rebuiltRefs.sceneRefs,
        propRefs: rebuiltRefs.propRefs,
        isParsingScript: false,
        title: workingScriptData!.title,
        scriptGenerationCheckpoint: null
      });

      setActiveTab('script');
    } catch (err: any) {
      console.error(err);
      if (isAbortError(err, controller.signal)) {
        setError('已取消生成，可点击“继续生成分镜脚本”从断点继续。');
        logScriptProgress('生成已取消，可点击继续按钮从断点续跑。');
      } else {
        setError(`错误: ${err.message || 'AI 连接失败'}`);
      }
      updateProject({ isParsingScript: false });
    } finally {
      if (analyzeAbortControllerRef.current === controller) {
        analyzeAbortControllerRef.current = null;
      }
      setIsProcessing(false);
      setProcessingMessage('');
    }
  };

  /**
   * 取消剧本分析
   * 
   * 中止正在进行的剧本解析流程。
   */
  const handleCancelAnalyze = () => {
    if (!isProcessing) return;
    analyzeAbortControllerRef.current?.abort();
    setProcessingMessage('正在取消生成...');
    logScriptProgress('正在取消当前生成流程...');
  };

  /**
   * 确认资产匹配
   * 
   * 用户确认使用资产库匹配结果后，应用匹配并保存到项目。
   * 
   * @param {AssetMatchResult} finalMatches - 最终匹配结果
   */
  const handleAssetMatchConfirm = (finalMatches: AssetMatchResult) => {
    if (!pendingParseResult) return;
    const { scriptData, shots } = pendingParseResult;
    const result = applyAssetMatches(scriptData, shots, finalMatches);

    updateProject({
      scriptData: result.scriptData,
      shots: result.shots,
      characterRefs: result.characterRefs,
      sceneRefs: result.sceneRefs,
      propRefs: result.propRefs,
      isParsingScript: false,
      title: result.scriptData.title,
      scriptGenerationCheckpoint: null,
    });

    setPendingParseResult(null);
    setActiveTab('script');
  };

  /**
   * 取消资产匹配
   * 
   * 用户跳过资产匹配，直接使用解析结果。
   */
  const handleAssetMatchCancel = () => {
    if (!pendingParseResult) return;
    const { scriptData, shots, title } = pendingParseResult;
    const rebuiltRefs = rebuildAssetRefsFromScriptData(scriptData);

    updateProject({
      scriptData,
      shots,
      characterRefs: rebuiltRefs.characterRefs,
      sceneRefs: rebuiltRefs.sceneRefs,
      propRefs: rebuiltRefs.propRefs,
      isParsingScript: false,
      title,
      scriptGenerationCheckpoint: null,
    });

    setPendingParseResult(null);
    setActiveTab('script');
  };

  /**
   * 续写剧本
   * 
   * 基于当前剧本内容，使用 AI 智能续写后续内容。
   * 支持流式输出，自动截断超出限制的内容。
   * 
   * @returns {Promise<void>}
   */
  const handleContinueScript = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const baseScript = localScript;
    const separator = baseScript.trim() ? '\n\n' : '';
    const continueBudget = SCRIPT_HARD_LIMIT - baseScript.length - separator.length;
    
    if (!baseScript.trim()) {
      setError("请先输入一些剧本内容作为基础。");
      return;
    }
    if (!finalModel) {
      setError("请选择或输入模型名称。");
      return;
    }
    if (continueBudget <= 0) {
      const message = `当前剧本已达到单集上限 ${SCRIPT_HARD_LIMIT} 字符，无法继续续写，请先拆分为多集。`;
      setError(message);
      showAlert(message, { type: 'warning' });
      return;
    }

    setIsContinuing(true);
    setProcessingMessage('AI续写中...');
    setProcessingLogs([]);
    setError(null);
    let streamed = '';
    let wasTruncated = false;
    try {
      const continuedContent = await continueScriptStream(
        baseScript,
        localLanguage,
        finalModel,
        (delta) => {
          const remaining = continueBudget - streamed.length;
          if (remaining <= 0) {
            wasTruncated = true;
            return;
          }
          const safeDelta = delta.slice(0, remaining);
          if (!safeDelta) {
            wasTruncated = true;
            return;
          }
          streamed += safeDelta;
          const newScript = `${baseScript}${separator}${streamed}`;
          setLocalScript(newScript);
          updateProject({ rawScript: newScript });
        },
        {
          maxAppendChars: continueBudget,
          maxTotalChars: SCRIPT_HARD_LIMIT
        }
      );
      if (continuedContent) {
        const safeContent = continuedContent.slice(0, continueBudget);
        if (safeContent.length < continuedContent.length) {
          wasTruncated = true;
        }
        const newScript = `${baseScript}${separator}${safeContent}`;
        setLocalScript(newScript);
        updateProject({ rawScript: newScript });
      }
      if (wasTruncated) {
        showAlert(`续写内容已按单集上限自动截断（最大总长 ${SCRIPT_HARD_LIMIT} 字符）。`, { type: 'warning' });
      }
    } catch (err: any) {
      console.error(err);
      setError(`AI续写失败: ${err.message || "连接失败"}`);
      try {
        const continuedContent = await continueScript(
          baseScript,
          localLanguage,
          finalModel,
          {
            maxAppendChars: continueBudget,
            maxTotalChars: SCRIPT_HARD_LIMIT
          }
        );
        const safeContent = continuedContent.slice(0, continueBudget);
        if (safeContent.length < continuedContent.length) {
          showAlert(`续写内容已按单集上限自动截断（最大总长 ${SCRIPT_HARD_LIMIT} 字符）。`, { type: 'warning' });
        }
        const newScript = `${baseScript}${separator}${safeContent}`;
        setLocalScript(newScript);
        updateProject({ rawScript: newScript });
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
      }
    } finally {
      setIsContinuing(false);
      setProcessingMessage('');
    }
  };

  /**
   * 改写剧本
   * 
   * 使用 AI 对当前剧本进行整体改写优化。
   * 支持流式输出，失败后自动回退到原稿。
   * 
   * @returns {Promise<void>}
   */
  const handleRewriteScript = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const baseScript = localScript;
    
    if (!baseScript.trim()) {
      setError("请先输入剧本内容。");
      return;
    }
    if (!finalModel) {
      setError("请选择或输入模型名称。");
      return;
    }

    setIsRewriting(true);
    setProcessingMessage('AI改写中...');
    setProcessingLogs([]);
    setError(null);
    let streamed = '';
    let wasTruncated = false;
    try {
      const rewrittenContent = await rewriteScriptStream(
        baseScript,
        localLanguage,
        finalModel,
        (delta) => {
          streamed += delta;
          const safeStreamed = streamed.slice(0, SCRIPT_HARD_LIMIT);
          if (safeStreamed.length < streamed.length) {
            wasTruncated = true;
          }
          setLocalScript(safeStreamed);
        },
        {
          maxOutputChars: SCRIPT_HARD_LIMIT
        }
      );
      const finalContent = (rewrittenContent || streamed).trim().slice(0, SCRIPT_HARD_LIMIT);
      if (!finalContent) {
        throw new Error('AI 未返回改写内容');
      }
      if (finalContent !== baseScript) {
        setLastRewriteSnapshot(baseScript);
      }
      setLocalScript(finalContent);
      updateProject({ rawScript: finalContent });
      if (wasTruncated || rewrittenContent.length > SCRIPT_HARD_LIMIT) {
        showAlert(`改写结果已按单集上限自动截断（最大 ${SCRIPT_HARD_LIMIT} 字符）。`, { type: 'warning' });
      }
    } catch (streamErr: any) {
      console.error(streamErr);
      try {
        const rewrittenContent = await rewriteScript(
          baseScript,
          localLanguage,
          finalModel,
          {
            maxOutputChars: SCRIPT_HARD_LIMIT
          }
        );
        const safeRewrittenContent = rewrittenContent.trim().slice(0, SCRIPT_HARD_LIMIT);
        if (!safeRewrittenContent.trim()) {
          throw new Error('AI 未返回改写内容');
        }
        if (safeRewrittenContent !== baseScript) {
          setLastRewriteSnapshot(baseScript);
        }
        if (safeRewrittenContent.length < rewrittenContent.length) {
          showAlert(`改写结果已按单集上限自动截断（最大 ${SCRIPT_HARD_LIMIT} 字符）。`, { type: 'warning' });
        }
        setLocalScript(safeRewrittenContent);
        updateProject({ rawScript: safeRewrittenContent });
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
        setLocalScript(baseScript);
        updateProject({ rawScript: baseScript });
        setError(`AI改写失败，已恢复原稿: ${fallbackErr.message || streamErr?.message || "连接失败"}`);
      }
    } finally {
      setIsRewriting(false);
      setProcessingMessage('');
    }
  };

  /**
   * 处理文本选择变化
   * 
   * @param {number} start - 选择起始位置
   * @param {number} end - 选择结束位置
   */
  const handleSelectionChange = (start: number, end: number) => {
    if (end <= start) {
      setSelectionRange(null);
      return;
    }
    setSelectionRange({ start, end });
  };

  // ============================================
  // 渲染
  // ============================================

  const selectedText = selectionRange
    ? localScript.slice(selectionRange.start, selectionRange.end)
    : '';

  const handleRewriteSelection = async () => {
    const finalModel = getFinalValue(localModel, customModelInput);
    const currentSelection = selectionRange;
    const trimmedInstruction = rewriteInstruction.trim();

    if (!localScript.trim()) {
      setError('请先输入剧本内容。');
      return;
    }
    if (!currentSelection || currentSelection.end <= currentSelection.start) {
      setError('请先在编辑区选择需要改写的段落。');
      return;
    }
    if (!trimmedInstruction) {
      setError('请输入改写要求。');
      return;
    }
    if (!finalModel) {
      setError('请选择或输入模型名称。');
      return;
    }

    const baseScript = localScript;
    const selectedSegment = baseScript.slice(currentSelection.start, currentSelection.end);

    if (!selectedSegment.trim()) {
      setError('选中内容为空，请重新选择段落。');
      return;
    }

    const prefix = baseScript.slice(0, currentSelection.start);
    const suffix = baseScript.slice(currentSelection.end);

    setIsRewriting(true);
    setProcessingMessage('AI选段改写中...');
    setProcessingLogs([]);
    setError(null);

    let streamed = '';

    try {
      const rewrittenSegment = await rewriteScriptSegmentStream(
        baseScript,
        selectedSegment,
        trimmedInstruction,
        localLanguage,
        finalModel,
        (delta) => {
          streamed += delta;
          const nextScript = prefix + streamed + suffix;
          setLocalScript(nextScript);
          updateProject({ rawScript: nextScript });
        }
      );

      const finalSegment = rewrittenSegment || streamed;
      const nextScript = prefix + finalSegment + suffix;
      if (nextScript !== baseScript) {
        setLastRewriteSnapshot(baseScript);
      }
      setLocalScript(nextScript);
      updateProject({ rawScript: nextScript });
      setSelectionRange({
        start: currentSelection.start,
        end: currentSelection.start + finalSegment.length,
      });
    } catch (err: any) {
      console.error(err);
      setError(`AI选段改写失败: ${err.message || '连接失败'}`);
      try {
        const rewrittenSegment = await rewriteScriptSegment(
          baseScript,
          selectedSegment,
          trimmedInstruction,
          localLanguage,
          finalModel
        );
        const nextScript = prefix + rewrittenSegment + suffix;
        if (nextScript !== baseScript) {
          setLastRewriteSnapshot(baseScript);
        }
        setLocalScript(nextScript);
        updateProject({ rawScript: nextScript });
        setSelectionRange({
          start: currentSelection.start,
          end: currentSelection.start + rewrittenSegment.length,
        });
      } catch (fallbackErr: any) {
        console.error(fallbackErr);
      }
    } finally {
      setIsRewriting(false);
      setProcessingMessage('');
    }
  };

  const handleUndoRewrite = () => {
    if (!lastRewriteSnapshot) return;

    setLocalScript(lastRewriteSnapshot);
    updateProject({ rawScript: lastRewriteSnapshot });
    setSelectionRange(null);
    setLastRewriteSnapshot(null);
    showAlert('已撤回上次改写', { type: 'success' });
  };

  const draftAnalyzeConfigKey = buildAnalyzeConfigKey({
    script: localScript,
    language: localLanguage,
    targetDuration: getDraftValue(localDuration, customDurationInput, project.targetDuration || DEFAULTS.duration),
    model: getDraftValue(localModel, customModelInput, project.shotGenerationModel || DEFAULTS.model),
    visualStyle: getDraftValue(localVisualStyle, customStyleInput, project.visualStyle || DEFAULTS.visualStyle),
    enableQualityCheck
  });
  const analyzeCheckpoint = project.scriptGenerationCheckpoint;
  const hasResumeCheckpoint =
    !!analyzeCheckpoint &&
    analyzeCheckpoint.configKey === draftAnalyzeConfigKey &&
    !!analyzeCheckpoint.scriptData;
  const analyzeButtonLabel =
    hasResumeCheckpoint && analyzeCheckpoint?.step !== 'structure'
      ? '继续生成分镜脚本'
      : '生成分镜脚本';

  const showProcessingToast = isProcessing || isContinuing || isRewriting;
  const toastMessage = processingMessage || (isProcessing
    ? '正在生成剧本...'
    : isContinuing
      ? 'AI续写中...'
      : isRewriting
        ? 'AI改写中...'
        : '');

  // Character editing handlers
  const handleEditCharacter = (charId: string, prompt: string) => {
    setEditingCharacterId(charId);
    setEditingCharacterPrompt(prompt);
  };

  const handleSaveCharacter = (charId: string, prompt: string) => {
    if (!project.scriptData) return;
    
    const updatedCharacters = project.scriptData.characters.map(c => 
      c.id === charId ? { ...c, visualPrompt: prompt } : c
    );
    
    updateProject({
      scriptData: {
        ...project.scriptData,
        characters: updatedCharacters
      }
    });
    
    setEditingCharacterId(null);
    setEditingCharacterPrompt('');
  };

  const handleCancelCharacterEdit = () => {
    setEditingCharacterId(null);
    setEditingCharacterPrompt('');
  };

  // Shot prompt editing handlers
  const handleEditShotPrompt = (shotId: string, prompt: string) => {
    setEditingShotId(shotId);
    setEditingShotPrompt(prompt);
  };

  const handleSaveShotPrompt = () => {
    if (!editingShotId) return;
    
    const updatedShots = project.shots.map(shot => {
      if (shot.id === editingShotId && shot.keyframes.length > 0) {
        return {
          ...shot,
          keyframes: shot.keyframes.map((kf, idx) => 
            idx === 0 ? { ...kf, visualPrompt: editingShotPrompt } : kf
          )
        };
      }
      return shot;
    });
    
    updateProject({ shots: updatedShots });
    setEditingShotId(null);
    setEditingShotPrompt('');
  };

  const handleCancelShotPrompt = () => {
    setEditingShotId(null);
    setEditingShotPrompt('');
  };

  // Shot characters editing handlers
  const handleEditShotCharacters = (shotId: string) => {
    setEditingShotCharactersId(shotId);
  };

  const handleAddCharacterToShot = (shotId: string, characterId: string) => {
    const updatedShots = project.shots.map(shot => {
      if (shot.id === shotId && !shot.characters.includes(characterId)) {
        return { ...shot, characters: [...shot.characters, characterId] };
      }
      return shot;
    });
    updateProject({ shots: updatedShots });
  };

  const handleRemoveCharacterFromShot = (shotId: string, characterId: string) => {
    const updatedShots = project.shots.map(shot => {
      if (shot.id === shotId) {
        return { ...shot, characters: shot.characters.filter(cid => cid !== characterId) };
      }
      return shot;
    });
    updateProject({ shots: updatedShots });
  };

  const handleCloseShotCharactersEdit = () => {
    setEditingShotCharactersId(null);
  };

  // Shot action editing handlers
  const handleEditShotAction = (shotId: string, action: string, dialogue: string) => {
    setEditingShotActionId(shotId);
    setEditingShotActionText(action);
    setEditingShotDialogueText(dialogue);
  };

  const handleSaveShotAction = () => {
    if (!editingShotActionId) return;
    
    const updatedShots = project.shots.map(shot => {
      if (shot.id === editingShotActionId) {
        return {
          ...shot,
          actionSummary: editingShotActionText,
          dialogue: editingShotDialogueText.trim() || undefined
        };
      }
      return shot;
    });
    
    updateProject({ shots: updatedShots });
    setEditingShotActionId(null);
    setEditingShotActionText('');
    setEditingShotDialogueText('');
  };

  const handleCancelShotAction = () => {
    setEditingShotActionId(null);
    setEditingShotActionText('');
    setEditingShotDialogueText('');
  };

  const getNextShotId = (shots: Shot[]) => {
    return getNextMainShotId(shots.map((shot) => shot.id));
  };

  const handleAddSubShot = (anchorShotId: string) => {
    const anchorShot = project.shots.find(s => s.id === anchorShotId);
    if (!anchorShot) return;

    const newId = getNextSubShotId(anchorShotId, project.shots.map((shot) => shot.id));
    if (!newId) return;

    const groupPrefix = getShotGroupPrefix(anchorShotId);
    const baseShot = project.shots.find((shot) => shot.id === groupPrefix) || anchorShot;
    const newShot: Shot = {
      id: newId,
      sceneId: baseShot.sceneId,
      actionSummary: '在此输入动作描述',
      cameraMovement: baseShot.cameraMovement || '平移',
      shotSize: baseShot.shotSize || '中景',
      characters: [...(baseShot.characters || [])],
      characterVariations: baseShot.characterVariations ? { ...baseShot.characterVariations } : undefined,
      props: baseShot.props ? [...baseShot.props] : undefined,
      videoModel: baseShot.videoModel,
      keyframes: [
        {
          id: `kf-${newId}-start`,
          type: 'start',
          visualPrompt: '',
          status: 'pending'
        }
      ]
    };

    const lastIndexInGroup = project.shots.reduce((idx, shot, i) => {
      const isGroup = shotBelongsToGroup(shot.id, groupPrefix);
      return isGroup ? i : idx;
    }, -1);

    const insertAt = lastIndexInGroup >= 0 ? lastIndexInGroup + 1 : project.shots.length;
    const nextShots = [
      ...project.shots.slice(0, insertAt),
      newShot,
      ...project.shots.slice(insertAt)
    ];

    updateProject({ shots: nextShots });
    setEditingShotActionId(newId);
    setEditingShotActionText(newShot.actionSummary);
    setEditingShotDialogueText('');
  };

  const handleAddShot = (sceneId: string) => {
    if (!project.scriptData) return;

    const sceneShots = filterBySceneIdCompat(project.shots, sceneId);
    if (sceneShots.length > 0) {
      handleAddSubShot(sceneShots[sceneShots.length - 1].id);
      return;
    }

    const newId = getNextShotId(project.shots);
    const newShot: Shot = {
      id: newId,
      sceneId,
      actionSummary: '在此输入动作描述',
      cameraMovement: '平移',
      shotSize: '中景',
      characters: [],
      keyframes: [
        {
          id: `kf-${newId}-start`,
          type: 'start',
          visualPrompt: '',
          status: 'pending'
        }
      ]
    };

    const sceneIndex = project.scriptData.scenes.findIndex(s => s.id === sceneId);
    const lastIndexInScene = project.shots.reduce((idx, shot, i) => (
      sceneIdsMatch(shot.sceneId, sceneId) ? i : idx
    ), -1);

    let insertAt = project.shots.length;
    if (lastIndexInScene >= 0) {
      insertAt = lastIndexInScene + 1;
    } else if (sceneIndex >= 0) {
      for (let i = sceneIndex + 1; i < project.scriptData.scenes.length; i += 1) {
        const nextSceneId = project.scriptData.scenes[i].id;
        const nextIndex = project.shots.findIndex(s => sceneIdsMatch(s.sceneId, nextSceneId));
        if (nextIndex >= 0) {
          insertAt = nextIndex;
          break;
        }
      }
    }

    const nextShots = [
      ...project.shots.slice(0, insertAt),
      newShot,
      ...project.shots.slice(insertAt)
    ];

    updateProject({ shots: nextShots });
    setEditingShotActionId(newId);
    setEditingShotActionText(newShot.actionSummary);
    setEditingShotDialogueText('');
  };

  const getShotDisplayName = (shot: Shot, fallbackIndex: number) => {
    return getShotDisplayLabel(shot.id, fallbackIndex);
  };

  const handleDeleteShot = (shotId: string) => {
    const shotIndex = project.shots.findIndex(s => s.id === shotId);
    const shot = shotIndex >= 0 ? project.shots[shotIndex] : null;
    if (!shot) return;

    const displayName = getShotDisplayName(shot, shotIndex);
    showAlert(`确定要删除 ${displayName} 吗？此操作不可撤销。`, {
      type: 'warning',
      showCancel: true,
      onConfirm: () => {
        updateProject({ shots: project.shots.filter(s => s.id !== shotId) });
        if (editingShotId === shotId) {
          setEditingShotId(null);
          setEditingShotPrompt('');
        }
        if (editingShotCharactersId === shotId) {
          setEditingShotCharactersId(null);
        }
        if (editingShotActionId === shotId) {
          setEditingShotActionId(null);
          setEditingShotActionText('');
          setEditingShotDialogueText('');
        }
        showAlert(`${displayName} 已删除`, { type: 'success' });
      }
    });
  };

  return (
    <div className="h-full bg-[var(--bg-base)]">
      {showProcessingToast && (
        <div className={`fixed z-[9999] rounded-xl border border-[var(--border-default)] bg-black/80 px-4 py-3 shadow-2xl backdrop-blur ${isMobile ? 'right-2 left-2 top-2' : 'right-4 top-4 w-full max-w-md'}`}>
          <div className="flex items-center gap-3">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-500 border-t-white" />
            <div className="text-sm text-white">{toastMessage}</div>
          </div>
          {processingLogs.length > 0 && (
            <div className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-zinc-300">
              {processingLogs.map((line, index) => (
                <div key={`${line}-${index}`} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}
          {isProcessing && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleCancelAnalyze}
                className="rounded border border-zinc-400/60 px-2 py-1 text-[11px] text-white/90 transition-colors hover:border-white hover:text-white"
              >
                取消生成
              </button>
            </div>
          )}
        </div>
      )}
      {activeTab === 'story' || activeTab === 'config' ? (
        <div className={`h-full bg-[var(--bg-base)] text-[var(--text-secondary)] ${isMobile ? 'flex flex-col overflow-auto pb-20' : 'flex'}`}>
          <ConfigPanel
            title={localTitle}
            duration={localDuration}
            language={localLanguage}
            model={localModel}
            visualStyle={localVisualStyle}
            customDurationInput={customDurationInput}
            customModelInput={customModelInput}
            customStyleInput={customStyleInput}
            isProcessing={isProcessing}
            isInferringVisualStyle={isInferringVisualStyle}
            error={error}
            onShowModelConfig={onShowModelConfig}
            onTitleChange={setLocalTitle}
            onDurationChange={setLocalDuration}
            onLanguageChange={setLocalLanguage}
            onModelChange={setLocalModel}
            onVisualStyleChange={setLocalVisualStyle}
            onCustomDurationChange={setCustomDurationInput}
            onCustomModelChange={setCustomModelInput}
            onCustomStyleChange={setCustomStyleInput}
            onInferVisualStyleByImage={handleInferVisualStyleByImage}
            enableQualityCheck={enableQualityCheck}
            onToggleQualityCheck={setEnableQualityCheck}
            onAnalyze={handleAnalyze}
            analyzeButtonLabel={analyzeButtonLabel}
            canCancelAnalyze={!!analyzeAbortControllerRef.current}
            onCancelAnalyze={handleCancelAnalyze}
          />
          {activeTab === 'story' && (
            <ScriptEditor
              script={localScript}
              scriptSoftLimit={SCRIPT_SOFT_LIMIT}
              scriptHardLimit={SCRIPT_HARD_LIMIT}
              onChange={setLocalScript}
              onContinue={handleContinueScript}
              onRewrite={handleRewriteScript}
              onSelectionChange={handleSelectionChange}
              selectedText={selectedText}
              rewriteInstruction={rewriteInstruction}
              onRewriteInstructionChange={setRewriteInstruction}
              onRewriteSelection={handleRewriteSelection}
              onUndoRewrite={handleUndoRewrite}
              canUndoRewrite={!!lastRewriteSnapshot}
              isContinuing={isContinuing}
              isRewriting={isRewriting}
              lastModified={project.lastModified}
            />
          )}
        </div>
      ) : (
        <div className={`h-full ${isMobile ? 'pb-20' : ''}`}>
          <SceneBreakdown
            project={project}
            editingCharacterId={editingCharacterId}
            editingCharacterPrompt={editingCharacterPrompt}
            editingShotId={editingShotId}
            editingShotPrompt={editingShotPrompt}
            editingShotCharactersId={editingShotCharactersId}
            editingShotActionId={editingShotActionId}
            editingShotActionText={editingShotActionText}
            editingShotDialogueText={editingShotDialogueText}
            onEditCharacter={handleEditCharacter}
            onSaveCharacter={handleSaveCharacter}
            onCancelCharacterEdit={handleCancelCharacterEdit}
            onEditShotPrompt={handleEditShotPrompt}
            onSaveShotPrompt={handleSaveShotPrompt}
            onCancelShotPrompt={handleCancelShotPrompt}
            onEditShotCharacters={handleEditShotCharacters}
            onAddCharacterToShot={handleAddCharacterToShot}
            onRemoveCharacterFromShot={handleRemoveCharacterFromShot}
            onCloseShotCharactersEdit={handleCloseShotCharactersEdit}
            onEditShotAction={handleEditShotAction}
            onSaveShotAction={handleSaveShotAction}
            onCancelShotAction={handleCancelShotAction}
            onAddShot={handleAddShot}
            onAddSubShot={handleAddSubShot}
            onDeleteShot={handleDeleteShot}
            onBackToStory={() => setActiveTab('story')}
          />
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      {isMobile && (
        <div className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--bg-elevated)] border-t border-[var(--border-primary)] pb-[env(safe-area-inset-bottom)]">
          <div className="flex items-center justify-around h-16">
            <button
              onClick={() => setActiveTab('story')}
              className={`flex flex-col items-center justify-center gap-1 flex-1 h-full ${
                activeTab === 'story' ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              <FileText className="w-5 h-5" />
              <span className="text-[11px]">剧本</span>
            </button>
            <button
              onClick={() => setActiveTab('script')}
              className={`flex flex-col items-center justify-center gap-1 flex-1 h-full ${
                activeTab === 'script' ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              <Film className="w-5 h-5" />
              <span className="text-[11px]">分镜</span>
            </button>
            <button
              onClick={() => setActiveTab('config')}
              className={`flex flex-col items-center justify-center gap-1 flex-1 h-full ${
                activeTab === 'config' ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              <SlidersHorizontal className="w-5 h-5" />
              <span className="text-[11px]">配置</span>
            </button>
            <button
              onClick={() => {/* TODO: Export functionality */}}
              className="flex flex-col items-center justify-center gap-1 flex-1 h-full text-[var(--text-tertiary)]"
            >
              <Download className="w-5 h-5" />
              <span className="text-[11px]">导出</span>
            </button>
          </div>
        </div>
      )}

      {pendingParseResult && (
        <AssetMatchDialog
          matches={pendingParseResult.matches}
          onConfirm={handleAssetMatchConfirm}
          onCancel={handleAssetMatchCancel}
        />
      )}
    </div>
  );
};

export default StageScript;
