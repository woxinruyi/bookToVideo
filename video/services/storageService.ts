/**
 * @fileoverview 存储服务 - IndexedDB 数据持久化层
 * @module services/storageService
 * @author AI Director Team
 * 
 * @description
 * 提供基于 IndexedDB 的数据持久化服务，支持：
 * 1. 项目(SeriesProject)、剧集(Series)、单集(Episode) 的 CRUD
 * 2. 资产库(AssetLibrary) 管理
 * 3. 数据导入/导出功能
 * 4. 版本迁移 (V2 → V3)
 * 5. OPFS 视频文件存储集成
 * 
 * @flow
 * 
 * 数据存储架构:
 * ```
 * IndexedDB: 动漫创作DB (v3)
 * ├── Object Stores:
 * │   ├── seriesProjects  - 项目列表 (keyPath: id)
 * │   ├── series          - 剧集系列 (keyPath: id, index: projectId)
 * │   ├── episodes        - 单集数据 (keyPath: id, index: projectId, seriesId)
 * │   └── assetLibrary    - 资产库 (keyPath: id)
 * │
 * └── 数据关系:
 *     SeriesProject (1) ──< Series (0..*) ──< Episode (0..*)
 * ```
 * 
 * 核心操作流程:
 * ```
 * 保存单集数据:
 * saveEpisode(episode)
 *   ├── normalizeEpisode(ep)       - 数据规范化
 *   ├── normalizeAndPersistEpisodeVideos(ep) - 视频迁移到OPFS
 *   ├── openDB()                   - 获取数据库连接
 *   └── IDB put transaction        - 写入IndexedDB
 * 
 * 加载单集数据:
 * loadEpisode(episodeId)
 *   ├── openDB()
 *   ├── IDB get transaction
 *   ├── normalizeEpisode(ep)         - 数据规范化
 *   └── migrateProjectVideosToOPFS(ep) - 视频迁移检查
 * ```
 * 
 * @dependencies
 * - IndexedDB API: 浏览器本地数据库
 * - OPFS: 私有文件系统(视频存储)
 * - migrationService: 数据库版本迁移
 */

import { ProjectState, AssetLibraryItem, SeriesProject, Series, Episode } from '../types';
import { runV2ToV3Migration, runEpisodeTitleFixMigration } from './migrationService';
import { materializeProjectVideosForExport, migrateProjectVideosToOPFS } from './videoStorageService';
import { reconcileShotSceneIds } from './storyboardIdUtils';
import { sanitizePromptTemplateOverrides } from './promptTemplateService';
import { normalizeChatModelId } from './modelIdUtils';

// =============================================
// 数据库常量配置
// =============================================

/** IndexedDB 数据库名称 */
const DB_NAME = '动漫创作DB';

/** 数据库版本号 */
const DB_VERSION = 3;

/** 项目存储对象名 */
const STORE_NAME = 'projects';

/** 资产库存储对象名 */
const ASSET_STORE_NAME = 'assetLibrary';

/** 项目列表存储对象名 */
const SP_STORE = 'seriesProjects';

/** 剧集系列存储对象名 */
const SERIES_STORE = 'series';

/** 单集存储对象名 */
const EP_STORE = 'episodes';

/** 导出数据 Schema 版本 */
const EXPORT_SCHEMA_VERSION = 3;

/**
 * 导出数据载荷接口
 */
export interface IndexedDBExportPayload {
  /** 数据 Schema 版本 */
  schemaVersion: number;
  /** 导出时间戳 */
  exportedAt: number;
  /** 导出范围 */
  scope?: 'all' | 'project' | 'episode';
  /** 数据库名称 */
  dbName: string;
  /** 数据库版本 */
  dbVersion: number;
  /** 存储的数据 */
  stores: {
    projects: ProjectState[];
    assetLibrary: AssetLibraryItem[];
    seriesProjects?: SeriesProject[];
    series?: Series[];
    episodes?: Episode[];
  };
}

// =============================================
// 数据库连接管理
// =============================================

/** 数据库连接 Promise 缓存 */
let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * 打开 IndexedDB 数据库连接
 * 
 * 首次打开或版本升级时会创建 Object Stores 和 Indexes。
 * 支持自动数据迁移 (V2 → V3)。
 * 
 * @returns {Promise<IDBDatabase>} 数据库连接对象
 */
const openDB = (): Promise<IDBDatabase> => {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => { dbPromise = null; reject(request.error); };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { dbPromise = null; };
      runV2ToV3Migration(db)
        .then(() => runEpisodeTitleFixMigration(db))
        .then(() => resolve(db))
        .catch((e) => { console.error('Migration error (non-fatal):', e); resolve(db); });
    };
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(ASSET_STORE_NAME)) {
        db.createObjectStore(ASSET_STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SP_STORE)) {
        db.createObjectStore(SP_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SERIES_STORE)) {
        const ss = db.createObjectStore(SERIES_STORE, { keyPath: 'id' });
        ss.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(EP_STORE)) {
        const es = db.createObjectStore(EP_STORE, { keyPath: 'id' });
        es.createIndex('projectId', 'projectId', { unique: false });
        es.createIndex('seriesId', 'seriesId', { unique: false });
      }
    };
  });

  return dbPromise;
};

// =============================================
// 数据规范化工具函数
// =============================================

/**
 * 按键合并数组
 * 
 * 将两个数组合并，以指定键为唯一标识，后传入的覆盖先传入的。
 * 
 * @template T - 数组元素类型
 * @param {T[] | undefined} existing - 现有数组
 * @param {T[]} inferred - 新数组
 * @param {(item: T) => string} getKey - 获取键的函数
 * @returns {T[]} 合并后的数组
 */
const mergeByKey = <T>(
  existing: T[] | undefined,
  inferred: T[],
  getKey: (item: T) => string
): T[] => {
  const merged = new Map<string, T>();
  inferred.forEach(item => merged.set(getKey(item), item));
  (existing || []).forEach(item => merged.set(getKey(item), item));
  return Array.from(merged.values());
};

/**
 * 规范化单集数据
 * 
 * 确保单集数据结构完整性，处理：
 * 1. 补全缺失的默认字段
 * 2. 从 scriptData 推断资产引用关系
 * 3. 重建场景-分镜关联
 * 4. 清洗提示词模板覆盖配置
 * 
 * @param {Episode} ep - 原始单集数据
 * @returns {Episode} 规范化后的单集数据
 */
const normalizeEpisode = (ep: Episode): Episode => {
  const scriptData = ep.scriptData
    ? {
        ...ep.scriptData,
        props: ep.scriptData.props || [],
      }
    : null;

  const inferredCharacterRefs = (scriptData?.characters || [])
    .filter(c => !!c.libraryId)
    .map(c => ({
      characterId: c.libraryId!,
      syncedVersion: c.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  const inferredSceneRefs = (scriptData?.scenes || [])
    .filter(s => !!s.libraryId)
    .map(s => ({
      sceneId: s.libraryId!,
      syncedVersion: s.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  const inferredPropRefs = (scriptData?.props || [])
    .filter(p => !!p.libraryId)
    .map(p => ({
      propId: p.libraryId!,
      syncedVersion: p.libraryVersion || 1,
      syncStatus: 'synced' as const,
    }));

  return {
    ...ep,
    scriptData,
    shots: reconcileShotSceneIds(ep.shots || [], scriptData?.scenes || []),
    renderLogs: ep.renderLogs || [],
    characterRefs: mergeByKey(ep.characterRefs, inferredCharacterRefs, r => r.characterId),
    sceneRefs: mergeByKey(ep.sceneRefs, inferredSceneRefs, r => r.sceneId),
    propRefs: mergeByKey(ep.propRefs, inferredPropRefs, r => r.propId),
    promptTemplateOverrides: sanitizePromptTemplateOverrides(ep.promptTemplateOverrides),
  };
};

/**
 * 规范化并持久化单集视频
 * 
 * 将单集视频数据从 base64 迁移到 OPFS 存储，减少 IndexedDB 负担。
 * 
 * @param {Episode} ep - 原始单集数据
 * @returns {Promise<Episode>} 处理后的单集数据
 */
const normalizeAndPersistEpisodeVideos = async (ep: Episode): Promise<Episode> => {
  const normalized = normalizeEpisode(ep);
  try {
    const { project } = await migrateProjectVideosToOPFS(normalized);
    return project as Episode;
  } catch (error) {
    console.warn('Normalize episode video storage failed, use original episode data.', error);
    return normalized;
  }
};

// =============================================
// SeriesProject (项目) CRUD
// =============================================

/**
 * 保存项目
 * @param {SeriesProject} sp - 项目数据
 * @returns {Promise<void>}
 */
export const saveSeriesProject = async (sp: SeriesProject): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SP_STORE, 'readwrite');
    tx.objectStore(SP_STORE).put({ ...sp, lastModified: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 加载项目
 * @param {string} id - 项目ID
 * @returns {Promise<SeriesProject>} 项目数据
 * @throws {Error} 项目不存在时抛出
 */
export const loadSeriesProject = async (id: string): Promise<SeriesProject> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SP_STORE, 'readonly');
    const req = tx.objectStore(SP_STORE).get(id);
    req.onsuccess = () => {
      if (req.result) resolve(req.result as SeriesProject);
      else reject(new Error('SeriesProject not found'));
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 获取所有项目列表
 * @returns {Promise<SeriesProject[]>} 按最后修改时间排序的项目列表
 */
export const getAllSeriesProjects = async (): Promise<SeriesProject[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SP_STORE, 'readonly');
    const req = tx.objectStore(SP_STORE).getAll();
    req.onsuccess = () => {
      const items = (req.result as SeriesProject[]) || [];
      items.sort((a, b) => b.lastModified - a.lastModified);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 删除项目及其关联数据
 * 
 * 级联删除：项目 → 剧集系列 → 单集
 * 
 * @param {string} id - 项目ID
 * @returns {Promise<void>}
 */
export const deleteSeriesProject = async (id: string): Promise<void> => {
  const db = await openDB();

  const seriesList = await getSeriesByProject(id);
  const episodes = await getEpisodesByProject(id);

  return new Promise((resolve, reject) => {
    const stores = [SP_STORE, SERIES_STORE, EP_STORE];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(SP_STORE).delete(id);
    for (const s of seriesList) tx.objectStore(SERIES_STORE).delete(s.id);
    for (const ep of episodes) tx.objectStore(EP_STORE).delete(ep.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 创建新项目
 * 
 * 自动生成标题格式：新建项目 2024-01-01 12:00
 * 
 * @param {string} [title] - 可选自定义标题
 * @returns {SeriesProject} 新项目对象
 */
export const createNewSeriesProject = (title?: string): SeriesProject => {
  const now = new Date();
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const timePart = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const autoTitle = `新建项目 ${datePart} ${timePart}`;
  const finalTitle = title?.trim() || autoTitle;

  return {
    id: 'sproj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    title: finalTitle,
    createdAt: Date.now(),
    lastModified: Date.now(),
    visualStyle: '3d-animation',
    language: '中文',
    characterLibrary: [],
    sceneLibrary: [],
    propLibrary: [],
  };
};

// =============================================
// Series (剧集系列) CRUD
// =============================================

/**
 * 保存剧集系列
 * @param {Series} s - 剧集系列数据
 * @returns {Promise<void>}
 */
export const saveSeries = async (s: Series): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SERIES_STORE, 'readwrite');
    tx.objectStore(SERIES_STORE).put({ ...s, lastModified: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 获取项目的所有剧集系列
 * @param {string} projectId - 项目ID
 * @returns {Promise<Series[]>} 按排序顺序排列的剧集列表
 */
export const getSeriesByProject = async (projectId: string): Promise<Series[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SERIES_STORE, 'readonly');
    const idx = tx.objectStore(SERIES_STORE).index('projectId');
    const req = idx.getAll(projectId);
    req.onsuccess = () => {
      const items = (req.result as Series[]) || [];
      items.sort((a, b) => a.sortOrder - b.sortOrder);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 删除剧集系列及其单集
 * 
 * 级联删除：剧集系列 → 单集
 * 
 * @param {string} id - 剧集系列ID
 * @returns {Promise<void>}
 */
export const deleteSeries = async (id: string): Promise<void> => {
  const db = await openDB();
  const eps = await getEpisodesBySeries(id);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SERIES_STORE, EP_STORE], 'readwrite');
    tx.objectStore(SERIES_STORE).delete(id);
    for (const ep of eps) tx.objectStore(EP_STORE).delete(ep.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 创建新剧集系列
 * @param {string} projectId - 所属项目ID
 * @param {string} title - 剧集标题
 * @param {number} sortOrder - 排序顺序
 * @returns {Series} 新剧集系列对象
 */
export const createNewSeries = (projectId: string, title: string, sortOrder: number): Series => {
  return {
    id: 'series_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    projectId,
    title,
    sortOrder,
    createdAt: Date.now(),
    lastModified: Date.now(),
  };
};

// =============================================
// Episode (单集) CRUD
// =============================================

/**
 * 保存单集数据
 * 
 * 自动执行数据规范化和视频迁移。
 * 
 * @param {Episode} ep - 单集数据
 * @returns {Promise<void>}
 */
export const saveEpisode = async (ep: Episode): Promise<void> => {
  const normalized = await normalizeAndPersistEpisodeVideos(ep);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readwrite');
    tx.objectStore(EP_STORE).put({ ...normalized, lastModified: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 加载单集数据
 * 
 * 自动执行数据迁移检查和规范化。
 * 
 * @param {string} id - 单集ID
 * @returns {Promise<Episode>} 单集数据
 * @throws {Error} 单集不存在时抛出
 */
export const loadEpisode = async (id: string): Promise<Episode> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readonly');
    const req = tx.objectStore(EP_STORE).get(id);
    req.onsuccess = () => {
      if (req.result) {
        const normalized = normalizeEpisode(req.result as Episode);
        void (async () => {
          try {
            const { project: migrated, changed } = await migrateProjectVideosToOPFS(normalized);
            const migratedEpisode = migrated as Episode;
            if (changed) {
              void saveEpisode(migratedEpisode).catch(error => {
                console.warn('Persist OPFS migration for episode failed.', error);
              });
            }
            resolve(migratedEpisode);
          } catch (error) {
            console.warn('Episode OPFS migration failed, fallback to original episode data.', error);
            resolve(normalized);
          }
        })();
      } else reject(new Error('Episode not found'));
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 获取项目的所有单集
 * @param {string} projectId - 项目ID
 * @returns {Promise<Episode[]>} 按集数排序的单集列表
 */
export const getEpisodesByProject = async (projectId: string): Promise<Episode[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readonly');
    const idx = tx.objectStore(EP_STORE).index('projectId');
    const req = idx.getAll(projectId);
    req.onsuccess = () => {
      const items = ((req.result as Episode[]) || []).map(normalizeEpisode);
      items.sort((a, b) => a.episodeNumber - b.episodeNumber);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 获取剧集系列的所有单集
 * @param {string} seriesId - 剧集系列ID
 * @returns {Promise<Episode[]>} 按集数排序的单集列表
 */
export const getEpisodesBySeries = async (seriesId: string): Promise<Episode[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readonly');
    const idx = tx.objectStore(EP_STORE).index('seriesId');
    const req = idx.getAll(seriesId);
    req.onsuccess = () => {
      const items = ((req.result as Episode[]) || []).map(normalizeEpisode);
      items.sort((a, b) => a.episodeNumber - b.episodeNumber);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
};

/**
 * 删除单集
 * @param {string} id - 单集ID
 * @returns {Promise<void>}
 */
export const deleteEpisode = async (id: string): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readwrite');
    tx.objectStore(EP_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

/**
 * 创建新单集
 * 
 * 默认状态：stage='script', 时长='60s', 语言='中文'
 * 
 * @param {string} projectId - 所属项目ID
 * @param {string} seriesId - 所属剧集系列ID
 * @param {number} episodeNumber - 集数
 * @param {string} [title] - 可选标题
 * @returns {Episode} 新单集对象
 */
export const createNewEpisode = (projectId: string, seriesId: string, episodeNumber: number, title?: string): Episode => {
  return {
    id: 'ep_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    projectId,
    seriesId,
    episodeNumber,
    title: title || `第 ${episodeNumber} 集`,
    createdAt: Date.now(),
    lastModified: Date.now(),
    stage: 'script',
    rawScript: '',
    targetDuration: '60s',
    language: '中文',
    visualStyle: '3d-animation',
    shotGenerationModel: 'gpt-5.2',
    scriptData: null,
    shots: [],
    isParsingScript: false,
    renderLogs: [],
    characterRefs: [],
    sceneRefs: [],
    propRefs: [],
    promptTemplateOverrides: undefined,
    scriptGenerationCheckpoint: null,
  };
};

// =============================================
// Legacy ProjectState compat (episodes store)
// =============================================

export const saveProjectToDB = async (project: ProjectState): Promise<void> => {
  return saveEpisode(project);
};

export const loadProjectFromDB = async (id: string): Promise<ProjectState> => {
  return loadEpisode(id);
};

export const getAllProjectsMetadata = async (): Promise<ProjectState[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(EP_STORE, 'readonly');
    const req = tx.objectStore(EP_STORE).getAll();
    req.onsuccess = () => {
      const eps = ((req.result as ProjectState[]) || []).map(ep => normalizeEpisode(ep as Episode));
      eps.sort((a, b) => b.lastModified - a.lastModified);
      resolve(eps);
    };
    req.onerror = () => reject(req.error);
  });
};

export const deleteProjectFromDB = async (id: string): Promise<void> => {
  return deleteEpisode(id);
};

export const createNewProjectState = (): ProjectState => {
  return createNewEpisode('', '', 1, '未命名项目');
};

// =============================================
// Asset Library Operations (unchanged)
// =============================================

export const saveAssetToLibrary = async (item: AssetLibraryItem): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE_NAME, 'readwrite');
    tx.objectStore(ASSET_STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const getAllAssetLibraryItems = async (): Promise<AssetLibraryItem[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE_NAME, 'readonly');
    const req = tx.objectStore(ASSET_STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result as AssetLibraryItem[]) || [];
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
};

export const deleteAssetFromLibrary = async (id: string): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE_NAME, 'readwrite');
    tx.objectStore(ASSET_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

// =============================================
// Export / Import
// =============================================

export const exportIndexedDBData = async (): Promise<IndexedDBExportPayload> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const storeNames = [ASSET_STORE_NAME, SP_STORE, SERIES_STORE, EP_STORE];
    const tx = db.transaction(storeNames, 'readonly');
    const assetReq = tx.objectStore(ASSET_STORE_NAME).getAll();
    const spReq = tx.objectStore(SP_STORE).getAll();
    const seriesReq = tx.objectStore(SERIES_STORE).getAll();
    const epReq = tx.objectStore(EP_STORE).getAll();

    tx.oncomplete = () => {
      void (async () => {
        try {
          const episodes = (epReq.result as Episode[]) || [];
          const portableEpisodes = await Promise.all(
            episodes.map(ep => materializeProjectVideosForExport(normalizeEpisode(ep)))
          );

          resolve({
            schemaVersion: EXPORT_SCHEMA_VERSION,
            exportedAt: Date.now(),
            scope: 'all',
            dbName: DB_NAME,
            dbVersion: DB_VERSION,
            stores: {
              projects: [],
              assetLibrary: (assetReq.result as AssetLibraryItem[]) || [],
              seriesProjects: (spReq.result as SeriesProject[]) || [],
              series: (seriesReq.result as Series[]) || [],
              episodes: portableEpisodes as Episode[],
            },
          });
        } catch (error) {
          reject(error);
        }
      })();
    };
    tx.onerror = () => reject(tx.error);
  });
};

export const exportProjectData = async (project: ProjectState): Promise<IndexedDBExportPayload> => {
  const portableProject = await materializeProjectVideosForExport(project);
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: Date.now(),
    scope: 'episode',
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    stores: {
      projects: [portableProject],
      assetLibrary: [],
    },
  };
};

export const exportSeriesProjectData = async (projectId: string): Promise<IndexedDBExportPayload> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const storeNames = [SP_STORE, SERIES_STORE, EP_STORE];
    const tx = db.transaction(storeNames, 'readonly');
    const spReq = tx.objectStore(SP_STORE).get(projectId);
    const seriesReq = tx.objectStore(SERIES_STORE).index('projectId').getAll(projectId);
    const epReq = tx.objectStore(EP_STORE).index('projectId').getAll(projectId);

    tx.oncomplete = () => {
      void (async () => {
        const seriesProject = spReq.result as SeriesProject | undefined;
        if (!seriesProject) {
          reject(new Error('Project not found'));
          return;
        }

        try {
          const rawEpisodes = ((epReq.result as Episode[]) || []).map(normalizeEpisode);
          const portableEpisodes = await Promise.all(
            rawEpisodes.map(ep => materializeProjectVideosForExport(ep))
          );

          resolve({
            schemaVersion: EXPORT_SCHEMA_VERSION,
            exportedAt: Date.now(),
            scope: 'project',
            dbName: DB_NAME,
            dbVersion: DB_VERSION,
            stores: {
              projects: [],
              assetLibrary: [],
              seriesProjects: [seriesProject],
              series: (seriesReq.result as Series[]) || [],
              episodes: portableEpisodes as Episode[],
            },
          });
        } catch (error) {
          reject(error);
        }
      })();
    };
    tx.onerror = () => reject(tx.error);
  });
};

const isValidExportPayload = (data: unknown): data is IndexedDBExportPayload => {
  const p = data as IndexedDBExportPayload;
  return !!(p && p.stores);
};

export const importIndexedDBData = async (
  payload: unknown,
  options?: { mode?: 'merge' | 'replace' }
): Promise<{ projects: number; assets: number }> => {
  if (!isValidExportPayload(payload)) throw new Error('导入文件格式不正确');

  const mode = options?.mode || 'merge';
  const db = await openDB();
  const importedEpisodes = await Promise.all(
    ((payload.stores.episodes || []) as Episode[]).map(async (ep) => {
      try {
        return await normalizeAndPersistEpisodeVideos(ep);
      } catch (error) {
        console.warn('Failed to normalize imported episode video storage. Keep original payload.', error);
        return normalizeEpisode(ep);
      }
    })
  );

  const storeNames = [ASSET_STORE_NAME, SP_STORE, SERIES_STORE, EP_STORE];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, 'readwrite');

    if (mode === 'replace') {
      storeNames.forEach(s => tx.objectStore(s).clear());
    }

    let count = 0;
    const assetStore = tx.objectStore(ASSET_STORE_NAME);
    (payload.stores.assetLibrary || []).forEach((item: AssetLibraryItem) => {
      assetStore.put(item);
      count++;
    });

    const spStore = tx.objectStore(SP_STORE);
    (payload.stores.seriesProjects || []).forEach((sp: SeriesProject) => { spStore.put(sp); count++; });

    const seriesStr = tx.objectStore(SERIES_STORE);
    (payload.stores.series || []).forEach((s: Series) => { seriesStr.put(s); count++; });

    const epStore = tx.objectStore(EP_STORE);
    importedEpisodes.forEach((ep: Episode) => { epStore.put(ep); count++; });

    if (payload.stores.projects && payload.stores.projects.length > 0 && !(payload.stores.episodes && payload.stores.episodes.length > 0)) {
      payload.stores.projects.forEach((p: any) => {
        if (p.shots) {
          p.shots.forEach((s: any) => {
            if (s.videoModel === 'veo-r2v' || s.videoModel === 'veo') {
              s.videoModel = 'veo_3_1-fast';
            }
          });
        }
        if (!p.renderLogs) p.renderLogs = [];
        if (p.scriptData && !p.scriptData.props) p.scriptData.props = [];

        const genId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const projectId = genId('sproj');
        const seriesId = genId('series');
        const episodeId = genId('ep');

        const chars = p.scriptData?.characters || [];
        const scenes = p.scriptData?.scenes || [];
        const props = p.scriptData?.props || [];
        const episodeScenes = scenes.map((s: any) => ({ ...s, libraryId: s.id, libraryVersion: 1 }));
        const episodeProps = props.map((pr: any) => ({ ...pr, libraryId: pr.id, libraryVersion: 1 }));

        const sp: SeriesProject = {
          id: projectId, title: p.title, createdAt: p.createdAt || Date.now(), lastModified: p.lastModified || Date.now(),
          visualStyle: p.visualStyle || '3d-animation', language: p.language || '中文',
          artDirection: p.scriptData?.artDirection,
          characterLibrary: chars.map((c: any) => ({ ...c, version: 1 })),
          sceneLibrary: scenes.map((s: any) => ({ ...s, version: 1 })),
          propLibrary: props.map((pr: any) => ({ ...pr, version: 1 })),
        };
        spStore.put(sp);

        const s: Series = { id: seriesId, projectId, title: '第一季', sortOrder: 0, createdAt: Date.now(), lastModified: Date.now() };
        seriesStr.put(s);

        const ep: Episode = {
          id: episodeId, projectId, seriesId, episodeNumber: 1,
          title: `第 1 集`,
          createdAt: p.createdAt || Date.now(), lastModified: p.lastModified || Date.now(),
          stage: p.stage || 'script', rawScript: p.rawScript || '', targetDuration: p.targetDuration || '60s',
          language: p.language || '中文', visualStyle: p.visualStyle || '3d-animation',
          shotGenerationModel: normalizeChatModelId(p.shotGenerationModel) || 'gpt-5.2',
          scriptData: p.scriptData
            ? {
                ...p.scriptData,
                characters: chars.map((c: any) => ({ ...c, libraryId: c.id, libraryVersion: 1 })),
                scenes: episodeScenes,
                props: episodeProps,
              }
            : null,
          shots: p.shots || [], isParsingScript: false, renderLogs: p.renderLogs || [],
          characterRefs: chars.map((c: any) => ({ characterId: c.id, syncedVersion: 1, syncStatus: 'synced' as const })),
          sceneRefs: scenes.map((s: any) => ({ sceneId: s.id, syncedVersion: 1, syncStatus: 'synced' as const })),
          propRefs: props.map((pr: any) => ({ propId: pr.id, syncedVersion: 1, syncStatus: 'synced' as const })),
          promptTemplateOverrides: sanitizePromptTemplateOverrides(p.promptTemplateOverrides),
          scriptGenerationCheckpoint: null,
        };
        epStore.put(normalizeEpisode(ep));
        count += 3;
      });
    }

    tx.oncomplete = () => resolve({ projects: count, assets: (payload.stores.assetLibrary || []).length });
    tx.onerror = () => reject(tx.error);
  });
};

// =============================================
// Utilities
// =============================================

export const convertImageToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('只支持图片文件')); return; }
    if (file.size > 10 * 1024 * 1024) { reject(new Error('图片大小不能超过 10MB')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
};
