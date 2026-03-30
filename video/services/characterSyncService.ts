/**
 * @fileoverview 资产同步服务 - 单集与资产库同步管理
 * @module services/characterSyncService
 * @author AI Director Team
 * 
 * @description
 * 管理单集（Episode）与项目资产库（SeriesProject）之间的同步关系：
 * 1. 检查同步状态 - 检测过时引用和缺失资产
 * 2. 同步资产 - 将库中最新版本同步到单集引用
 * 3. 处理三种资产类型：角色、场景、道具
 * 
 * @syncStatus
 * - 'synced': 已同步，与资产库版本一致
 * - 'local-only': 仅本地，未链接到资产库
 * - outdated: 资产库版本较新，需要同步
 * - missing: 资产库中不存在该资产
 * 
 * @dependencies
 * - types: Character, Episode, SeriesProject等类型定义
 */

import {
  Character,
  EpisodeCharacterRef,
  EpisodeSceneRef,
  EpisodePropRef,
  Episode,
  SeriesProject,
} from '../types';

/**
 * 同步检查结果
 * 
 * @template TRef - 引用类型
 */
export interface SyncCheckResult<TRef> {
  /** 过时的引用列表（资产库版本较新） */
  outdatedRefs: TRef[];
  /** 资产库中缺失的引用列表 */
  missingInLibrary: TRef[];
}

/**
 * 按键更新或插入项
 * 
 * 如果找到匹配的key则更新，否则添加到数组末尾。
 * 
 * @template T - 数组元素类型
 * @param {T[]} items - 现有数组
 * @param {string} key - 要匹配的键值
 * @param {(item: T) => string} getKey - 获取项的键的函数
 * @param {T} nextItem - 要更新或插入的新项
 * @returns {T[]} 更新后的数组
 */
function upsertByKey<T>(items: T[], key: string, getKey: (item: T) => string, nextItem: T): T[] {
  let found = false;
  const updated = items.map(item => {
    if (getKey(item) !== key) return item;
    found = true;
    return nextItem;
  });
  return found ? updated : [...updated, nextItem];
}

/**
 * 检查角色同步状态
 * 
 * 检测单集中引用的角色是否需要同步：
 * - 过时：资产库版本 > 同步版本
 * - 缺失：资产库中找不到该角色
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据（包含资产库）
 * @returns {SyncCheckResult<EpisodeCharacterRef>} 角色同步检查结果
 */
export function checkCharacterSync(
  episode: Episode,
  project: SeriesProject
): SyncCheckResult<EpisodeCharacterRef> {
  const outdatedRefs: EpisodeCharacterRef[] = [];
  const missingInLibrary: EpisodeCharacterRef[] = [];

  for (const ref of episode.characterRefs || []) {
    if (ref.syncStatus === 'local-only') continue;

    const libChar = project.characterLibrary.find(c => c.id === ref.characterId);
    if (!libChar) {
      missingInLibrary.push(ref);
      continue;
    }

    const libVersion = libChar.version || 1;
    if (libVersion > ref.syncedVersion) {
      outdatedRefs.push(ref);
    }
  }

  return { outdatedRefs, missingInLibrary };
}

/**
 * 检查场景同步状态
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @returns {SyncCheckResult<EpisodeSceneRef>} 场景同步检查结果
 */
export function checkSceneSync(
  episode: Episode,
  project: SeriesProject
): SyncCheckResult<EpisodeSceneRef> {
  const outdatedRefs: EpisodeSceneRef[] = [];
  const missingInLibrary: EpisodeSceneRef[] = [];

  for (const ref of episode.sceneRefs || []) {
    if (ref.syncStatus === 'local-only') continue;

    const libScene = project.sceneLibrary.find(s => s.id === ref.sceneId);
    if (!libScene) {
      missingInLibrary.push(ref);
      continue;
    }

    const libVersion = libScene.version || 1;
    if (libVersion > ref.syncedVersion) {
      outdatedRefs.push(ref);
    }
  }

  return { outdatedRefs, missingInLibrary };
}

/**
 * 检查道具同步状态
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @returns {SyncCheckResult<EpisodePropRef>} 道具同步检查结果
 */
export function checkPropSync(
  episode: Episode,
  project: SeriesProject
): SyncCheckResult<EpisodePropRef> {
  const outdatedRefs: EpisodePropRef[] = [];
  const missingInLibrary: EpisodePropRef[] = [];

  for (const ref of episode.propRefs || []) {
    if (ref.syncStatus === 'local-only') continue;

    const libProp = project.propLibrary.find(p => p.id === ref.propId);
    if (!libProp) {
      missingInLibrary.push(ref);
      continue;
    }

    const libVersion = libProp.version || 1;
    if (libVersion > ref.syncedVersion) {
      outdatedRefs.push(ref);
    }
  }

  return { outdatedRefs, missingInLibrary };
}

/**
 * 同步单个角色到单集
 * 
 * 将资产库中的角色数据同步到单集引用。
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @param {string} characterId - 角色ID
 * @returns {Episode} 更新后的单集
 */
export function syncCharacter(
  episode: Episode,
  project: SeriesProject,
  characterId: string
): Episode {
  const libChar = project.characterLibrary.find(c => c.id === characterId);
  if (!libChar || !episode.scriptData) return episode;

  const libVersion = libChar.version || 1;

  const newCharacters = episode.scriptData.characters.map(c => {
    if (c.libraryId !== characterId) return c;
    return {
      ...libChar,
      id: c.id,
      libraryId: characterId,
      libraryVersion: libVersion,
      variations: c.variations,
    };
  });

  const nextRef: EpisodeCharacterRef = {
    characterId,
    syncedVersion: libVersion,
    syncStatus: 'synced',
  };

  const newRefs = upsertByKey(
    episode.characterRefs || [],
    characterId,
    r => r.characterId,
    nextRef
  );

  return {
    ...episode,
    scriptData: { ...episode.scriptData, characters: newCharacters },
    characterRefs: newRefs,
  };
}

/**
 * 同步单个场景到单集
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @param {string} sceneId - 场景ID
 * @returns {Episode} 更新后的单集
 */
export function syncScene(
  episode: Episode,
  project: SeriesProject,
  sceneId: string
): Episode {
  const libScene = project.sceneLibrary.find(s => s.id === sceneId);
  if (!libScene || !episode.scriptData) return episode;

  const libVersion = libScene.version || 1;
  const newScenes = episode.scriptData.scenes.map(s => {
    if (s.libraryId !== sceneId) return s;
    return {
      ...libScene,
      id: s.id,
      libraryId: sceneId,
      libraryVersion: libVersion,
    };
  });

  const nextRef: EpisodeSceneRef = {
    sceneId,
    syncedVersion: libVersion,
    syncStatus: 'synced',
  };

  const newRefs = upsertByKey(
    episode.sceneRefs || [],
    sceneId,
    r => r.sceneId,
    nextRef
  );

  return {
    ...episode,
    scriptData: { ...episode.scriptData, scenes: newScenes },
    sceneRefs: newRefs,
  };
}

/**
 * 同步单个道具到单集
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @param {string} propId - 道具ID
 * @returns {Episode} 更新后的单集
 */
export function syncProp(
  episode: Episode,
  project: SeriesProject,
  propId: string
): Episode {
  const libProp = project.propLibrary.find(p => p.id === propId);
  if (!libProp || !episode.scriptData) return episode;

  const libVersion = libProp.version || 1;
  const newProps = (episode.scriptData.props || []).map(p => {
    if (p.libraryId !== propId) return p;
    return {
      ...libProp,
      id: p.id,
      libraryId: propId,
      libraryVersion: libVersion,
    };
  });

  const nextRef: EpisodePropRef = {
    propId,
    syncedVersion: libVersion,
    syncStatus: 'synced',
  };

  const newRefs = upsertByKey(
    episode.propRefs || [],
    propId,
    r => r.propId,
    nextRef
  );

  return {
    ...episode,
    scriptData: { ...episode.scriptData, props: newProps },
    propRefs: newRefs,
  };
}

/**
 * 同步所有过时的角色
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @returns {Episode} 更新后的单集
 */
export function syncAllCharacters(
  episode: Episode,
  project: SeriesProject
): Episode {
  const { outdatedRefs } = checkCharacterSync(episode, project);
  let updated = episode;
  for (const ref of outdatedRefs) {
    updated = syncCharacter(updated, project, ref.characterId);
  }
  return updated;
}

/**
 * 同步所有过时的场景
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @returns {Episode} 更新后的单集
 */
export function syncAllScenes(
  episode: Episode,
  project: SeriesProject
): Episode {
  const { outdatedRefs } = checkSceneSync(episode, project);
  let updated = episode;
  for (const ref of outdatedRefs) {
    updated = syncScene(updated, project, ref.sceneId);
  }
  return updated;
}

/**
 * 同步所有过时的道具
 * 
 * @param {Episode} episode - 单集数据
 * @param {SeriesProject} project - 项目数据
 * @returns {Episode} 更新后的单集
 */
export function syncAllProps(
  episode: Episode,
  project: SeriesProject
): Episode {
  const { outdatedRefs } = checkPropSync(episode, project);
  let updated = episode;
  for (const ref of outdatedRefs) {
    updated = syncProp(updated, project, ref.propId);
  }
  return updated;
}

/**
 * 将角色提升为资产库资产
 * 
 * 将单集中的角色复制到项目的资产库中。
 * 
 * @param {Character} character - 角色数据
 * @param {SeriesProject} project - 项目数据
 * @returns {{ updatedProject: SeriesProject; libraryCharacterId: string }} 更新后的项目和资产库角色ID
 */
export function promoteCharacterToLibrary(
  character: Character,
  project: SeriesProject
): { updatedProject: SeriesProject; libraryCharacterId: string } {
  const existing = project.characterLibrary.find(c => c.id === character.libraryId);

  if (existing) {
    const updatedLibrary = project.characterLibrary.map(c =>
      c.id === existing.id ? { ...character, id: existing.id, version: (existing.version || 0) + 1, libraryId: undefined, libraryVersion: undefined } : c
    );
    return {
      updatedProject: { ...project, characterLibrary: updatedLibrary, lastModified: Date.now() },
      libraryCharacterId: existing.id,
    };
  }

  const libChar: Character = {
    ...character,
    libraryId: undefined,
    libraryVersion: undefined,
    version: 1,
  };
  return {
    updatedProject: { ...project, characterLibrary: [...project.characterLibrary, libChar], lastModified: Date.now() },
    libraryCharacterId: libChar.id,
  };
}
