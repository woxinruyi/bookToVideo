import { ScriptData, SeriesProject, Character, Scene, Prop, Shot, EpisodeCharacterRef, EpisodeSceneRef, EpisodePropRef } from '../types';

/**
 * @fileoverview 资产匹配服务 - AI资产与资产库智能匹配
 * @module services/assetMatchService
 * @author AI Director Team
 * 
 * @description
 * 实现AI生成的角色/场景/道具与资产库的智能匹配：
 * 1. 名称相似度计算 - 基于Jaccard系数和Dice系数
 * 2. 多维度匹配 - 考虑时间、氛围、类别等元数据
 * 3. 智能评分 - 综合图片、版本、提示词等因素
 * 4. 资产复用 - 自动映射ID并建立引用关系
 * 5. 分镜重映射 - 更新分镜中的资产引用
 * 
 * @matchingAlgorithm
 * 
 * 名称相似度计算：
 * ```
 * nameSimilarity(a, b) = jaccard(tokens) * 0.55 + dice(bigrams) * 0.45 + containsBoost
 * ```
 * 
 * 匹配评分组成：
 * ```
 * totalScore = baseScore + bonusImage + bonusVersion + bonusPrompt + extra
 * ```
 * 
 * @thresholds
 * - 2字以下名称：minScore = 0.95
 * - 4字以下名称：minScore = 0.72
 * - 其他名称：minScore = 0.50
 * 
 * @dependencies
 * - types: ScriptData, Character, Scene, Prop, Shot等类型定义
 */

/**
 * 资产匹配项
 * 
 * @template T - 资产类型
 */
export interface AssetMatchItem<T> {
  /** AI生成的资产 */
  aiAsset: T;
  /** 资产库中匹配的资产 */
  libraryAsset: T | null;
  /** 是否复用 */
  reuse: boolean;
}

/**
 * 资产匹配结果
 */
export interface AssetMatchResult {
  /** 角色匹配列表 */
  characters: AssetMatchItem<Character>[];
  /** 场景匹配列表 */
  scenes: AssetMatchItem<Scene>[];
  /** 道具匹配列表 */
  props: AssetMatchItem<Prop>[];
  /** 是否有任何匹配 */
  hasAnyMatch: boolean;
}

/**
 * 应用匹配结果后的返回类型
 */
export interface ApplyResult {
  /** 更新后的剧本数据 */
  scriptData: ScriptData;
  /** 更新后的分镜列表 */
  shots: Shot[];
  /** 角色引用关系 */
  characterRefs: EpisodeCharacterRef[];
  /** 场景引用关系 */
  sceneRefs: EpisodeSceneRef[];
  /** 道具引用关系 */
  propRefs: EpisodePropRef[];
}

/**
 * 规范化字符串 - 用于匹配比较
 * 
 * 1. 转小写
 * 2. 替换标点为空格
 * 3. 去除特殊字符
 * 4. 合并连续空格
 * 
 * @param {string} s - 原始字符串
 * @returns {string} 规范化后的字符串
 */
function normalize(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[()（）【】[\]{}'"`]/g, ' ')
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 分词函数 - 支持中英文混合分词
 * 
 * - 英文：按空格分词
 * - 中文：按字符+双字gram分词
 * 
 * @param {string} s - 输入字符串
 * @returns {string[]} 分词结果数组
 */
function tokenize(s: string): string[] {
  const normalized = normalize(s);
  if (!normalized) return [];
  const segments = normalized.split(' ').filter(Boolean);
  const tokens = new Set<string>(segments);
  for (const segment of segments) {
    if (/^[\u4e00-\u9fff]+$/u.test(segment) && segment.length > 1) {
      for (let i = 0; i < segment.length - 1; i += 1) {
        tokens.add(segment.slice(i, i + 2));
      }
    }
  }
  return Array.from(tokens);
}

/**
 * Jaccard相似度计算
 * 
 * 计算两个token集合的交集与并集之比。
 * 
 * @param {string[]} tokensA - 第一个token数组
 * @param {string[]} tokensB - 第二个token数组
 * @returns {number} 相似度 (0-1)
 */
function jaccard(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const token of tokensA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Dice系数计算（基于bigram）
 * 
 * 用于计算两个字符串的字符级相似度。
 * 
 * @param {string} a - 第一个字符串
 * @param {string} b - 第二个字符串
 * @returns {number} Dice系数 (0-1)
 */
function diceByBigram(a: string, b: string): number {
  const s1 = normalize(a).replace(/\s+/g, '');
  const s2 = normalize(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const grams1 = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i += 1) {
    const gram = s1.slice(i, i + 2);
    grams1.set(gram, (grams1.get(gram) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i += 1) {
    const gram = s2.slice(i, i + 2);
    const count = grams1.get(gram) || 0;
    if (count > 0) {
      intersection += 1;
      grams1.set(gram, count - 1);
    }
  }
  return (2 * intersection) / ((s1.length - 1) + (s2.length - 1));
}

/**
 * 名称相似度计算
 * 
 * 综合Jaccard系数和Dice系数计算名称相似度。
 * 
 * @param {string} a - 第一个名称
 * @param {string} b - 第二个名称
 * @returns {number} 相似度 (0-1)
 */
function nameSimilarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const containsBoost = na.includes(nb) || nb.includes(na) ? 0.2 : 0;
  const tokenScore = jaccard(tokenize(na), tokenize(nb));
  const bigramScore = diceByBigram(na, nb);
  return Math.min(1, tokenScore * 0.55 + bigramScore * 0.45 + containsBoost);
}

/**
 * 获取资产参考图
 * 
 * 兼容旧数据：旧数据可能在imageUrl字段存储预览图。
 * 
 * @param {Object} asset - 资产对象
 * @returns {string|undefined} 图片URL或undefined
 */
function getAssetImage(asset: { referenceImage?: string } & Record<string, any>): string | undefined {
  // Backward compatibility: older data may keep preview image in imageUrl.
  return asset.referenceImage || asset.imageUrl;
}

/**
 * 基于名称选择最佳匹配项
 * 
 * 综合评分策略：
 * - 基础分：名称相似度
 * - 图片加分：有参考图+0.04
 * - 版本加分：版本号*0.004（上限10）
 * - 提示词加分：提示词长度/6000（上限240字符）
 * - 额外加分：由调用方提供
 * 
 * @template T - 资产类型
 * @param {T[]} items - 候选资产列表
 * @param {(item: T) => string} getName - 获取名称函数
 * @param {string} targetName - 目标名称
 * @param {Object} [options] - 选项
 * @param {number} [options.minScore] - 最小相似度阈值
 * @param {(item: T) => number} [options.extraScore] - 额外评分函数
 * @returns {T|null} 最佳匹配项或null
 */
function pickBestByName<T extends { version?: number; referenceImage?: string } & Record<string, any>>(
  items: T[],
  getName: (item: T) => string,
  targetName: string,
  options?: {
    minScore?: number;
    extraScore?: (item: T) => number;
  }
): T | null {
  const normalizedTarget = normalize(targetName);
  if (!normalizedTarget) return null;

  const minScore = options?.minScore ?? (
    normalizedTarget.length <= 2
      ? 0.95
      : normalizedTarget.length <= 4
        ? 0.72
        : 0.5
  );

  let best: T | null = null;
  let bestScore = 0;

  for (const item of items) {
    const baseScore = nameSimilarity(getName(item), targetName);
    const bonusImage = getAssetImage(item) ? 0.04 : 0;
    const bonusVersion = Math.min((item.version || 1), 10) * 0.004;
    const bonusPrompt = Math.min((item.visualPrompt || '').length, 240) / 6000;
    const extra = options?.extraScore ? options.extraScore(item) : 0;
    const totalScore = baseScore + bonusImage + bonusVersion + bonusPrompt + extra;

    if (baseScore >= minScore && totalScore > bestScore) {
      best = item;
      bestScore = totalScore;
    }
  }

  return best;
}

/**
 * 角色匹配 - 基于名称相似度
 * 
 * @param {Character} aiChar - AI生成的角色
 * @param {Character[]} library - 资产库角色列表
 * @returns {Character|null} 匹配的角色或null
 */
function pickBestCharacterMatch(aiChar: Character, library: Character[]): Character | null {
  return pickBestByName(library, lib => lib.name, aiChar.name, { minScore: 0.5 });
}

/**
 * 场景匹配 - 基于名称+时间+氛围
 * 
 * @param {Scene} aiScene - AI生成的场景
 * @param {Scene[]} library - 资产库场景列表
 * @returns {Scene|null} 匹配的场景或null
 */
function pickBestSceneMatch(aiScene: Scene, library: Scene[]): Scene | null {
  const aiTime = normalize(aiScene.time || '');
  const aiAtmosphere = normalize(aiScene.atmosphere || '');
  return pickBestByName(
    library,
    lib => lib.location,
    aiScene.location,
    {
      minScore: 0.48,
      extraScore: (lib) => {
        let score = 0;
        if (aiTime && aiTime === normalize(lib.time || '')) score += 0.08;
        if (aiAtmosphere && aiAtmosphere === normalize(lib.atmosphere || '')) score += 0.06;
        return score;
      }
    }
  );
}

/**
 * 道具匹配 - 基于名称+类别+描述
 * 
 * @param {Prop} aiProp - AI生成的道具
 * @param {Prop[]} library - 资产库道具列表
 * @returns {Prop|null} 匹配的道具或null
 */
function pickBestPropMatch(aiProp: Prop, library: Prop[]): Prop | null {
  const aiCategory = normalize(aiProp.category || '');
  const aiDescription = String(aiProp.description || '');
  return pickBestByName(
    library,
    lib => lib.name,
    aiProp.name,
    {
      minScore: 0.45,
      extraScore: (lib) => {
        let score = 0;
        if (aiCategory && aiCategory === normalize(lib.category || '')) score += 0.08;
        if (aiDescription && lib.description) {
          score += Math.min(0.1, nameSimilarity(aiDescription, lib.description) * 0.15);
        }
        return score;
      }
    }
  );
}

/**
 * 查找资产匹配
 * 
 * 将AI生成的角色/场景/道具与资产库进行智能匹配。
 * 
 * @param {ScriptData} scriptData - 剧本数据
 * @param {SeriesProject} project - 系列项目（含资产库）
 * @returns {AssetMatchResult} 匹配结果
 */
export function findAssetMatches(scriptData: ScriptData, project: SeriesProject): AssetMatchResult {
  const characters: AssetMatchItem<Character>[] = scriptData.characters.map(aiChar => {
    const match = pickBestCharacterMatch(aiChar, project.characterLibrary);
    return { aiAsset: aiChar, libraryAsset: match || null, reuse: !!match };
  });

  const scenes: AssetMatchItem<Scene>[] = scriptData.scenes.map(aiScene => {
    const match = pickBestSceneMatch(aiScene, project.sceneLibrary);
    return { aiAsset: aiScene, libraryAsset: match || null, reuse: !!match };
  });

  const props: AssetMatchItem<Prop>[] = (scriptData.props || []).map(aiProp => {
    const match = pickBestPropMatch(aiProp, project.propLibrary);
    return { aiAsset: aiProp, libraryAsset: match || null, reuse: !!match };
  });

  const hasAnyMatch =
    characters.some(m => m.libraryAsset !== null) ||
    scenes.some(m => m.libraryAsset !== null) ||
    props.some(m => m.libraryAsset !== null);

  return { characters, scenes, props, hasAnyMatch };
}

/**
 * 应用资产匹配结果
 * 
 * 1. 合并AI资产和资产库资产
 * 2. 建立资产引用关系
 * 3. 重映射分镜中的资产ID
 * 4. 去重引用关系
 * 
 * @param {ScriptData} scriptData - 原始剧本数据
 * @param {Shot[]} shots - 原始分镜列表
 * @param {AssetMatchResult} matches - 匹配结果
 * @returns {ApplyResult} 应用后的完整结果
 */
export function applyAssetMatches(
  scriptData: ScriptData,
  shots: Shot[],
  matches: AssetMatchResult,
): ApplyResult {
  const charIdMap = new Map<string, string>();
  const sceneIdMap = new Map<string, string>();
  const propIdMap = new Map<string, string>();
  const characterRefs: EpisodeCharacterRef[] = [];
  const sceneRefs: EpisodeSceneRef[] = [];
  const propRefs: EpisodePropRef[] = [];

  const newCharacters = matches.characters.map(m => {
    if (m.reuse && m.libraryAsset) {
      const lib = m.libraryAsset;
      const aiId = m.aiAsset.id;
      const newId = 'char_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const libImage = getAssetImage(lib);
      charIdMap.set(aiId, newId);

      characterRefs.push({
        characterId: lib.id,
        syncedVersion: lib.version || 1,
        syncStatus: 'synced',
      });

      return {
        ...m.aiAsset,
        ...lib,
        id: newId,
        referenceImage: libImage || m.aiAsset.referenceImage,
        visualPrompt: lib.visualPrompt || m.aiAsset.visualPrompt,
        negativePrompt: lib.negativePrompt || m.aiAsset.negativePrompt,
        coreFeatures: lib.coreFeatures || m.aiAsset.coreFeatures,
        variations: (lib.variations || m.aiAsset.variations || []).map(v => ({ ...v })),
        turnaround: lib.turnaround ? { ...lib.turnaround } : m.aiAsset.turnaround,
        status: libImage ? ('completed' as const) : (lib.status || m.aiAsset.status),
        libraryId: lib.id,
        libraryVersion: lib.version || 1,
      };
    }
    return m.aiAsset;
  });

  const newScenes = matches.scenes.map(m => {
    if (m.reuse && m.libraryAsset) {
      const lib = m.libraryAsset;
      const aiId = m.aiAsset.id;
      const newId = 'scene_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const libImage = getAssetImage(lib);
      sceneIdMap.set(aiId, newId);
      sceneRefs.push({
        sceneId: lib.id,
        syncedVersion: lib.version || 1,
        syncStatus: 'synced',
      });

      return {
        ...m.aiAsset,
        ...lib,
        id: newId,
        referenceImage: libImage || m.aiAsset.referenceImage,
        visualPrompt: lib.visualPrompt || m.aiAsset.visualPrompt,
        negativePrompt: lib.negativePrompt || m.aiAsset.negativePrompt,
        status: libImage ? ('completed' as const) : (lib.status || m.aiAsset.status),
        libraryId: lib.id,
        libraryVersion: lib.version || 1,
      };
    }
    return m.aiAsset;
  });

  const newProps = matches.props.map(m => {
    if (m.reuse && m.libraryAsset) {
      const lib = m.libraryAsset;
      const aiId = m.aiAsset.id;
      const newId = 'prop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const libImage = getAssetImage(lib);
      propIdMap.set(aiId, newId);
      propRefs.push({
        propId: lib.id,
        syncedVersion: lib.version || 1,
        syncStatus: 'synced',
      });

      return {
        ...m.aiAsset,
        ...lib,
        id: newId,
        referenceImage: libImage || m.aiAsset.referenceImage,
        visualPrompt: lib.visualPrompt || m.aiAsset.visualPrompt,
        negativePrompt: lib.negativePrompt || m.aiAsset.negativePrompt,
        status: libImage ? ('completed' as const) : (lib.status || m.aiAsset.status),
        libraryId: lib.id,
        libraryVersion: lib.version || 1,
      };
    }
    return m.aiAsset;
  });

  const remapId = (id: string, map: Map<string, string>) => map.get(id) || id;

  const newShots = shots.map(shot => {
    const newCharacters = shot.characters.map(cid => remapId(cid, charIdMap));
    const newSceneId = remapId(shot.sceneId, sceneIdMap);
    const newPropsArr = shot.props?.map(pid => remapId(pid, propIdMap));

    let newCharVariations = shot.characterVariations;
    if (newCharVariations) {
      const remapped: Record<string, string> = {};
      for (const [oldCid, varId] of Object.entries(newCharVariations)) {
        remapped[remapId(oldCid, charIdMap)] = varId;
      }
      newCharVariations = remapped;
    }

    return {
      ...shot,
      sceneId: newSceneId,
      characters: newCharacters,
      props: newPropsArr,
      characterVariations: newCharVariations,
    };
  });

  const newScriptData: ScriptData = {
    ...scriptData,
    characters: newCharacters,
    scenes: newScenes,
    props: newProps,
  };

  const dedupeBy = <T>(items: T[], getKey: (item: T) => string): T[] => {
    const map = new Map<string, T>();
    items.forEach(item => map.set(String(getKey(item)), item));
    return Array.from(map.values());
  };

  return {
    scriptData: newScriptData,
    shots: newShots,
    characterRefs: dedupeBy(characterRefs, r => r.characterId),
    sceneRefs: dedupeBy(sceneRefs, r => r.sceneId),
    propRefs: dedupeBy(propRefs, r => r.propId),
  };
}
