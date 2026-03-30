/**
 * @fileoverview 项目上下文 - 全局状态管理
 * @module contexts/ProjectContext
 * @author AI Director Team
 * 
 * @description
 * 提供项目级别全局状态管理，支持：
 * 1. 项目(SeriesProject)、剧集系列(Series)、单集(Episode) 状态管理
 * 2. 资产库(Character/Scene/Prop) CRUD
 * 3. 资产同步机制(库↔单集)
 * 4. 跨组件状态共享
 * 
 * @flow
 * 
 * 上下文数据流:
 * ```
 * ProjectProvider (顶层)
 *     ├── project: SeriesProject      - 当前项目
 *     ├── allSeries: Series[]         - 所有剧集系列
 *     ├── allEpisodes: Episode[]      - 所有单集
 *     ├── currentEpisode: Episode      - 当前编辑的单集
 *     └── loading: boolean             - 加载状态
 * 
 * 资产库操作:
 * updateCharacterInLibrary(char)
 *     ├── 更新项目资产库
 *     ├── 保存到IndexedDB
 *     └── 同步到关联单集 (syncLinkedEpisodes)
 *         ├── 检测哪些单集引用了该资产
 *         ├── 更新单集中的资产数据
 *         └── 批量保存修改后的单集
 * ```
 * 
 * 资产同步机制:
 * ```
 * 资产库修改触发同步:
 * 1. 用户修改角色库中的角色
 * 2. updateCharacterInLibrary 被调用
 * 3. 资产库版本号 +1
 * 4. syncLinkedEpisodes 检测关联单集
 * 5. 更新单集中的角色数据
 * 6. 单集中角色版本标记为最新
 * 
 * 单集加载时检测过时资产:
 * 1. 单集显示资产同步提示横幅
 * 2. 用户点击"同步"
 * 3. syncCharacterToEpisode 将库中最新版本复制到单集
 * ```
 * 
 * @dependencies
 * - storageService: 数据持久化
 * - characterSyncService: 资产同步逻辑
 * - React Context API: 状态共享
 * 
 * @example
 * ```tsx
 * // 在组件中使用
 * const { project, currentEpisode, updateEpisode } = useProjectContext();
 * 
 * // 更新当前单集
 * updateEpisode({ script: '新的剧本内容' });
 * 
 * // 添加角色到库
 * addCharacterToLibrary(newCharacter);
 * ```
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { SeriesProject, Series, Episode, Character, Scene, Prop, EpisodeCharacterRef, EpisodeSceneRef, EpisodePropRef, ProjectState } from '../types';
import {
  loadSeriesProject, saveSeriesProject,
  getSeriesByProject, saveSeries, createNewSeries, deleteSeries as deleteSeriesFromDB,
  getEpisodesByProject, getEpisodesBySeries, saveEpisode, loadEpisode, createNewEpisode, deleteEpisode as deleteEpisodeFromDB,
} from '../services/storageService';
import { syncCharacter, syncScene, syncProp } from '../services/characterSyncService';

// =============================================
// 类型定义
// =============================================

/**
 * 项目上下文值接口
 * 
 * @interface ProjectContextValue
 */
interface ProjectContextValue {
  project: SeriesProject | null;
  loading: boolean;
  allSeries: Series[];
  allEpisodes: Episode[];
  currentEpisode: Episode | null;

  reloadProject: () => Promise<void>;
  updateProject: (updates: Partial<SeriesProject>) => void;

  addCharacterToLibrary: (character: Character) => void;
  updateCharacterInLibrary: (character: Character) => void;
  removeCharacterFromLibrary: (characterId: string) => void;
  addSceneToLibrary: (scene: Scene) => void;
  updateSceneInLibrary: (scene: Scene) => void;
  removeSceneFromLibrary: (sceneId: string) => void;
  addPropToLibrary: (prop: Prop) => void;
  updatePropInLibrary: (prop: Prop) => void;
  removePropFromLibrary: (propId: string) => void;

  createSeries: (title: string) => Promise<Series>;
  updateSeries: (id: string, updates: Partial<Series>) => Promise<void>;
  removeSeries: (id: string) => Promise<void>;

  setCurrentEpisode: (episode: Episode | null) => void;
  updateEpisode: (updates: Partial<Episode> | ((prev: Episode) => Episode)) => void;
  createEpisode: (seriesId: string, title: string) => Promise<Episode>;
  removeEpisode: (id: string) => Promise<void>;
  getEpisodesForSeries: (seriesId: string) => Episode[];

  syncCharacterToEpisode: (characterId: string) => void;
  syncAllCharactersToEpisode: () => void;
  getOutdatedCharacters: () => EpisodeCharacterRef[];
  syncSceneToEpisode: (sceneId: string) => void;
  syncAllScenesToEpisode: () => void;
  getOutdatedScenes: () => EpisodeSceneRef[];
  syncPropToEpisode: (propId: string) => void;
  syncAllPropsToEpisode: () => void;
  getOutdatedProps: () => EpisodePropRef[];
}

// =============================================
// 上下文创建
// =============================================

/** 项目上下文 */
const ProjectContext = createContext<ProjectContextValue | null>(null);

// =============================================
// 工具函数
// =============================================

/**
 * 按键更新或插入数组元素
 * 
 * @template T - 数组元素类型
 * @param {T[]} items - 原数组
 * @param {string} key - 查找键值
 * @param {(item: T) => string} getKey - 获取键的函数
 * @param {T} nextItem - 要插入/更新的元素
 * @returns {T[]} 更新后的数组
 */
const upsertByKey = <T,>(items: T[], key: string, getKey: (item: T) => string, nextItem: T): T[] => {
  const hasItem = items.some(item => getKey(item) === key);
  if (!hasItem) return [...items, nextItem];
  return items.map(item => (getKey(item) === key ? nextItem : item));
};

// =============================================
// Hook - 使用项目上下文
// =============================================

/**
 * 使用项目上下文的 Hook
 * 
 * @returns {ProjectContextValue} 上下文值
 * @throws {Error} 在 Provider 外使用时抛出
 * 
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { project, currentEpisode, updateEpisode } = useProjectContext();
 *   // ...
 * }
 * ```
 */
export function useProjectContext(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProjectContext must be used within ProjectProvider');
  return ctx;
}

// =============================================
// Provider 组件
// =============================================

/**
 * 项目上下文 Provider 组件
 * 
 * 封装项目级别状态管理逻辑，自动加载项目数据。
 * 
 * @component ProjectProvider
 * @param {Object} props
 * @param {React.ReactNode} props.children - 子组件
 * @returns {React.ReactElement} Provider 包装组件
 */
export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<SeriesProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [allSeries, setAllSeries] = useState<Series[]>([]);
  const [allEpisodes, setAllEpisodes] = useState<Episode[]>([]);
  const [currentEpisode, setCurrentEpisode] = useState<Episode | null>(null);

  // =============================================
  // 数据加载
  // =============================================

  /**
   * 重新加载项目数据
   * 
   * 从 IndexedDB 加载项目、剧集系列和单集数据。
   */
  const reloadProject = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const sp = await loadSeriesProject(projectId);
      setProject(sp);
      const seriesList = await getSeriesByProject(projectId);
      setAllSeries(seriesList);
      const eps = await getEpisodesByProject(projectId);
      setAllEpisodes(eps);
    } catch (e) {
      console.error('Failed to load project:', e);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { reloadProject(); }, [reloadProject]);

  // =============================================
  // 项目级操作
  // =============================================

  /**
   * 持久化项目状态
   * @param {SeriesProject} sp - 项目数据
   */
  const persistProject = useCallback(async (sp: SeriesProject) => {
    setProject(sp);
    await saveSeriesProject(sp);
  }, []);

  /**
   * 更新项目属性
   * @param {Partial<SeriesProject>} updates - 要更新的属性
   */
  const updateProject = useCallback((updates: Partial<SeriesProject>) => {
    setProject(prev => {
      if (!prev) return null;
      const updated = { ...prev, ...updates, lastModified: Date.now() };
      saveSeriesProject(updated);
      return updated;
    });
  }, []);

  /**
   * 更新项目资产库
   * @param {(prev: SeriesProject) => SeriesProject} updater - 更新函数
   */
  const updateProjectLibrary = useCallback((updater: (prev: SeriesProject) => SeriesProject) => {
    setProject(prev => {
      if (!prev) return null;
      const updated = updater(prev);
      void saveSeriesProject(updated);
      return updated;
    });
  }, []);

  /**
   * 同步关联的单集
   * 
   * 当资产库变更时，自动更新所有引用了该资产的单集。
   * 
   * @param {Object} params - 同步参数
   */
  const syncLinkedEpisodes = useCallback((params: {
    shouldSyncEpisode: (episode: Episode) => boolean;
    syncEpisode: (episode: Episode) => Episode;
    errorMessage: string;
  }) => {
    const { shouldSyncEpisode, syncEpisode, errorMessage } = params;

    const syncedEpisodes: Episode[] = [];
    const nextEpisodes = allEpisodes.map(episode => {
      if (!shouldSyncEpisode(episode)) return episode;
      const withTimestamp = { ...syncEpisode(episode), lastModified: Date.now() };
      syncedEpisodes.push(withTimestamp);
      return withTimestamp;
    });

    if (syncedEpisodes.length > 0) {
      setAllEpisodes(nextEpisodes);
    }

    if (currentEpisode && shouldSyncEpisode(currentEpisode)) {
      const currentWithTimestamp = { ...syncEpisode(currentEpisode), lastModified: Date.now() };
      setCurrentEpisode(currentWithTimestamp);

      if (!syncedEpisodes.some(ep => ep.id === currentWithTimestamp.id)) {
        syncedEpisodes.push(currentWithTimestamp);
      }
    }

    if (syncedEpisodes.length > 0) {
      void Promise.all(syncedEpisodes.map(ep => saveEpisode(ep))).catch(e => {
        console.error(errorMessage, e);
      });
    }
  }, [allEpisodes, currentEpisode]);

  // =============================================
  // 资产库操作 - 角色
  // =============================================

  /**
   * 添加角色到资产库
   * @param {Character} character - 角色数据
   */
  const addCharacterToLibrary = useCallback((character: Character) => {
    updateProjectLibrary(prev => {
      const charWithVersion = { ...character, version: 1 };
      return {
        ...prev,
        characterLibrary: [...prev.characterLibrary, charWithVersion],
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  /**
   * 更新资产库中的角色
   * 
   * 自动同步到所有关联的单集。
   * 
   * @param {Character} character - 更新后的角色数据
   */
  const updateCharacterInLibrary = useCallback((character: Character) => {
    if (!project) return;

    const existing = project.characterLibrary.find(c => c.id === character.id);
    if (!existing) return;

    const updatedCharacter = { ...character, version: (existing.version || 0) + 1 };
    const updatedProject = {
      ...project,
      characterLibrary: project.characterLibrary.map(c => (
        c.id === character.id ? updatedCharacter : c
      )),
      lastModified: Date.now(),
    };

    setProject(updatedProject);
    void saveSeriesProject(updatedProject).catch(e => {
      console.error('Failed to save updated character library:', e);
    });

    syncLinkedEpisodes({
      shouldSyncEpisode: (episode) => {
        if (!episode.scriptData?.characters.some(c => c.libraryId === character.id)) return false;
        const ref = (episode.characterRefs || []).find(r => r.characterId === character.id);
        return ref?.syncStatus !== 'local-only';
      },
      syncEpisode: (episode) => syncCharacter(episode, updatedProject, character.id),
      errorMessage: 'Failed to persist synced character episodes:',
    });
  }, [project, syncLinkedEpisodes]);

  /**
   * 从资产库移除角色
   * @param {string} characterId - 角色ID
   */
  const removeCharacterFromLibrary = useCallback((characterId: string) => {
    updateProjectLibrary(prev => {
      return {
        ...prev,
        characterLibrary: prev.characterLibrary.filter(c => c.id !== characterId),
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  // =============================================
  // 资产库操作 - 场景
  // =============================================

  /**
   * 添加场景到资产库
   * @param {Scene} scene - 场景数据
   */
  const addSceneToLibrary = useCallback((scene: Scene) => {
    updateProjectLibrary(prev => {
      const sceneWithVersion = { ...scene, version: 1 };
      return {
        ...prev,
        sceneLibrary: [...prev.sceneLibrary, sceneWithVersion],
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  /**
   * 更新资产库中的场景
   * @param {Scene} scene - 更新后的场景数据
   */
  const updateSceneInLibrary = useCallback((scene: Scene) => {
    if (!project) return;

    const existing = project.sceneLibrary.find(s => s.id === scene.id);
    if (!existing) return;

    const updatedScene = { ...scene, version: (existing.version || 0) + 1 };
    const updatedProject = {
      ...project,
      sceneLibrary: project.sceneLibrary.map(s => (
        s.id === scene.id ? updatedScene : s
      )),
      lastModified: Date.now(),
    };

    setProject(updatedProject);
    void saveSeriesProject(updatedProject).catch(e => {
      console.error('Failed to save updated scene library:', e);
    });

    syncLinkedEpisodes({
      shouldSyncEpisode: (episode) => {
        if (!episode.scriptData?.scenes.some(s => s.libraryId === scene.id)) return false;
        const ref = (episode.sceneRefs || []).find(r => r.sceneId === scene.id);
        return ref?.syncStatus !== 'local-only';
      },
      syncEpisode: (episode) => syncScene(episode, updatedProject, scene.id),
      errorMessage: 'Failed to persist synced scene episodes:',
    });
  }, [project, syncLinkedEpisodes]);

  /**
   * 从资产库移除场景
   * @param {string} sceneId - 场景ID
   */
  const removeSceneFromLibrary = useCallback((sceneId: string) => {
    updateProjectLibrary(prev => {
      return {
        ...prev,
        sceneLibrary: prev.sceneLibrary.filter(s => s.id !== sceneId),
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  // =============================================
  // 资产库操作 - 道具
  // =============================================

  /**
   * 添加道具到资产库
   * @param {Prop} prop - 道具数据
   */
  const addPropToLibrary = useCallback((prop: Prop) => {
    updateProjectLibrary(prev => {
      const propWithVersion = { ...prop, version: 1 };
      return {
        ...prev,
        propLibrary: [...prev.propLibrary, propWithVersion],
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  /**
   * 更新资产库中的道具
   * @param {Prop} prop - 更新后的道具数据
   */
  const updatePropInLibrary = useCallback((prop: Prop) => {
    if (!project) return;

    const existing = project.propLibrary.find(p => p.id === prop.id);
    if (!existing) return;

    const updatedProp = { ...prop, version: (existing.version || 0) + 1 };
    const updatedProject = {
      ...project,
      propLibrary: project.propLibrary.map(p => (
        p.id === prop.id ? updatedProp : p
      )),
      lastModified: Date.now(),
    };

    setProject(updatedProject);
    void saveSeriesProject(updatedProject).catch(e => {
      console.error('Failed to save updated prop library:', e);
    });

    syncLinkedEpisodes({
      shouldSyncEpisode: (episode) => {
        if (!(episode.scriptData?.props || []).some(p => p.libraryId === prop.id)) return false;
        const ref = (episode.propRefs || []).find(r => r.propId === prop.id);
        return ref?.syncStatus !== 'local-only';
      },
      syncEpisode: (episode) => syncProp(episode, updatedProject, prop.id),
      errorMessage: 'Failed to persist synced prop episodes:',
    });
  }, [project, syncLinkedEpisodes]);

  /**
   * 从资产库移除道具
   * @param {string} propId - 道具ID
   */
  const removePropFromLibrary = useCallback((propId: string) => {
    updateProjectLibrary(prev => {
      return {
        ...prev,
        propLibrary: prev.propLibrary.filter(p => p.id !== propId),
        lastModified: Date.now(),
      };
    });
  }, [updateProjectLibrary]);

  // =============================================
  // 剧集系列操作
  // =============================================

  /**
   * 创建新剧集系列
   * @param {string} title - 剧集标题
   * @returns {Promise<Series>} 新剧集系列
   */
  const handleCreateSeries = useCallback(async (title: string): Promise<Series> => {
    if (!project) throw new Error('No project loaded');
    const s = createNewSeries(project.id, title, allSeries.length);
    await saveSeries(s);
    setAllSeries(prev => [...prev, s]);
    return s;
  }, [project, allSeries]);

  /**
   * 更新剧集系列
   * @param {string} id - 剧集ID
   * @param {Partial<Series>} updates - 更新内容
   */
  const handleUpdateSeries = useCallback(async (id: string, updates: Partial<Series>) => {
    const target = allSeries.find(s => s.id === id);
    if (!target) return;
    const updated = { ...target, ...updates, lastModified: Date.now() };
    await saveSeries(updated);
    setAllSeries(prev => prev.map(s => s.id === id ? updated : s));
  }, [allSeries]);

  /**
   * 删除剧集系列
   * @param {string} id - 剧集ID
   */
  const handleRemoveSeries = useCallback(async (id: string) => {
    await deleteSeriesFromDB(id);
    setAllSeries(prev => prev.filter(s => s.id !== id));
    setAllEpisodes(prev => prev.filter(ep => ep.seriesId !== id));
  }, []);

  // =============================================
  // 单集操作
  // =============================================

  /**
   * 更新当前单集状态
   * @param {Partial<Episode> | ((prev: Episode) => Episode)} updates - 更新内容或更新函数
   */
  const updateEpisode = useCallback((updates: Partial<Episode> | ((prev: Episode) => Episode)) => {
    setCurrentEpisode(prev => {
      if (!prev) return null;
      const updated = typeof updates === 'function' ? updates(prev) : { ...prev, ...updates };
      return updated;
    });
  }, []);

  /**
   * 创建新单集
   * @param {string} seriesId - 所属剧集系列ID
   * @param {string} title - 单集标题
   * @returns {Promise<Episode>} 新单集
   */
  const handleCreateEpisode = useCallback(async (seriesId: string, title: string): Promise<Episode> => {
    if (!project) throw new Error('No project loaded');
    const seriesEps = allEpisodes.filter(e => e.seriesId === seriesId);
    const ep = createNewEpisode(project.id, seriesId, seriesEps.length + 1, title);
    await saveEpisode(ep);
    setAllEpisodes(prev => [...prev, ep]);
    return ep;
  }, [project, allEpisodes]);

  /**
   * 删除单集
   * @param {string} id - 单集ID
   */
  const handleRemoveEpisode = useCallback(async (id: string) => {
    await deleteEpisodeFromDB(id);
    setAllEpisodes(prev => prev.filter(ep => ep.id !== id));
    if (currentEpisode?.id === id) setCurrentEpisode(null);
  }, [currentEpisode]);

  /**
   * 获取剧集系列的所有单集
   * @param {string} seriesId - 剧集系列ID
   * @returns {Episode[]} 单集列表
   */
  const getEpisodesForSeries = useCallback((seriesId: string): Episode[] => {
    return allEpisodes.filter(e => e.seriesId === seriesId).sort((a, b) => a.episodeNumber - b.episodeNumber);
  }, [allEpisodes]);

  // =============================================
  // 资产同步操作
  // =============================================

  /**
   * 同步单个角色到当前单集
   * @param {string} characterId - 角色ID
   */
  const syncCharacterToEpisode = useCallback((characterId: string) => {
    if (!project || !currentEpisode?.scriptData) return;
    const libChar = project.characterLibrary.find(c => c.id === characterId);
    if (!libChar) return;

    setCurrentEpisode(prev => {
      if (!prev?.scriptData) return prev;
      const libVersion = libChar.version || 1;
      const newChars = prev.scriptData.characters.map(c =>
        c.libraryId === characterId ? { ...libChar, libraryId: characterId, libraryVersion: libVersion, id: c.id, variations: c.variations } : c
      );
      const nextRef = { characterId, syncedVersion: libVersion, syncStatus: 'synced' as const };
      const newRefs = upsertByKey(prev.characterRefs || [], characterId, r => r.characterId, nextRef);
      return { ...prev, scriptData: { ...prev.scriptData, characters: newChars }, characterRefs: newRefs };
    });
  }, [project, currentEpisode]);

  /**
   * 同步所有过时角色到当前单集
   */
  const syncAllCharactersToEpisode = useCallback(() => {
    const outdated = getOutdatedCharacters();
    outdated.forEach(ref => syncCharacterToEpisode(ref.characterId));
  }, [syncCharacterToEpisode]);

  /**
   * 获取当前单集中过时的角色引用
   * @returns {EpisodeCharacterRef[]} 过时角色引用列表
   */
  const getOutdatedCharacters = useCallback((): EpisodeCharacterRef[] => {
    if (!project || !currentEpisode) return [];
    return (currentEpisode.characterRefs || []).filter(ref => {
      if (ref.syncStatus === 'local-only') return false;
      const libChar = project.characterLibrary.find(c => c.id === ref.characterId);
      return libChar && (libChar.version || 1) > ref.syncedVersion;
    });
  }, [project, currentEpisode]);

  /**
   * 同步单个场景到当前单集
   * @param {string} sceneId - 场景ID
   */
  const syncSceneToEpisode = useCallback((sceneId: string) => {
    if (!project || !currentEpisode?.scriptData) return;
    const libScene = project.sceneLibrary.find(s => s.id === sceneId);
    if (!libScene) return;

    setCurrentEpisode(prev => {
      if (!prev?.scriptData) return prev;
      const libVersion = libScene.version || 1;
      const newScenes = prev.scriptData.scenes.map(s =>
        s.libraryId === sceneId ? { ...libScene, id: s.id, libraryId: sceneId, libraryVersion: libVersion } : s
      );
      const nextRef = { sceneId, syncedVersion: libVersion, syncStatus: 'synced' as const };
      const newRefs = upsertByKey(prev.sceneRefs || [], sceneId, r => r.sceneId, nextRef);
      return { ...prev, scriptData: { ...prev.scriptData, scenes: newScenes }, sceneRefs: newRefs };
    });
  }, [project, currentEpisode]);

  /**
   * 同步所有过时场景到当前单集
   */
  const syncAllScenesToEpisode = useCallback(() => {
    const outdated = getOutdatedScenes();
    outdated.forEach(ref => syncSceneToEpisode(ref.sceneId));
  }, [syncSceneToEpisode]);

  /**
   * 获取当前单集中过时的场景引用
   * @returns {EpisodeSceneRef[]} 过时场景引用列表
   */
  const getOutdatedScenes = useCallback((): EpisodeSceneRef[] => {
    if (!project || !currentEpisode) return [];
    return (currentEpisode.sceneRefs || []).filter(ref => {
      if (ref.syncStatus === 'local-only') return false;
      const libScene = project.sceneLibrary.find(s => s.id === ref.sceneId);
      return libScene && (libScene.version || 1) > ref.syncedVersion;
    });
  }, [project, currentEpisode]);

  /**
   * 同步单个道具到当前单集
   * @param {string} propId - 道具ID
   */
  const syncPropToEpisode = useCallback((propId: string) => {
    if (!project || !currentEpisode?.scriptData) return;
    const libProp = project.propLibrary.find(p => p.id === propId);
    if (!libProp) return;

    setCurrentEpisode(prev => {
      if (!prev?.scriptData) return prev;
      const libVersion = libProp.version || 1;
      const newProps = (prev.scriptData.props || []).map(p =>
        p.libraryId === propId ? { ...libProp, id: p.id, libraryId: propId, libraryVersion: libVersion } : p
      );
      const nextRef = { propId, syncedVersion: libVersion, syncStatus: 'synced' as const };
      const newRefs = upsertByKey(prev.propRefs || [], propId, r => r.propId, nextRef);
      return { ...prev, scriptData: { ...prev.scriptData, props: newProps }, propRefs: newRefs };
    });
  }, [project, currentEpisode]);

  /**
   * 同步所有过时道具到当前单集
   */
  const syncAllPropsToEpisode = useCallback(() => {
    const outdated = getOutdatedProps();
    outdated.forEach(ref => syncPropToEpisode(ref.propId));
  }, [syncPropToEpisode]);

  /**
   * 获取当前单集中过时的道具引用
   * @returns {EpisodePropRef[]} 过时道具引用列表
   */
  const getOutdatedProps = useCallback((): EpisodePropRef[] => {
    if (!project || !currentEpisode) return [];
    return (currentEpisode.propRefs || []).filter(ref => {
      if (ref.syncStatus === 'local-only') return false;
      const libProp = project.propLibrary.find(p => p.id === ref.propId);
      return libProp && (libProp.version || 1) > ref.syncedVersion;
    });
  }, [project, currentEpisode]);

  // =============================================
  // Context Value 组装
  // =============================================

  const value: ProjectContextValue = {
    project, loading, allSeries, allEpisodes, currentEpisode,
    reloadProject, updateProject,
    addCharacterToLibrary, updateCharacterInLibrary, removeCharacterFromLibrary,
    addSceneToLibrary, updateSceneInLibrary, removeSceneFromLibrary,
    addPropToLibrary, updatePropInLibrary, removePropFromLibrary,
    createSeries: handleCreateSeries, updateSeries: handleUpdateSeries, removeSeries: handleRemoveSeries,
    setCurrentEpisode, updateEpisode,
    createEpisode: handleCreateEpisode, removeEpisode: handleRemoveEpisode,
    getEpisodesForSeries,
    syncCharacterToEpisode, syncAllCharactersToEpisode, getOutdatedCharacters,
    syncSceneToEpisode, syncAllScenesToEpisode, getOutdatedScenes,
    syncPropToEpisode, syncAllPropsToEpisode, getOutdatedProps,
  };

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}
