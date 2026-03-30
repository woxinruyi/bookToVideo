import { AssetLibraryItem, Character, ProjectState, Prop, Scene, SeriesProject, Episode, EpisodeCharacterRef } from '../types';

/**
 * @fileoverview 资产库服务 - 资产库管理与项目导入
 * @module services/assetLibraryService
 * @author AI Director Team
 * 
 * @description
 * 管理资产库的创建、克隆和导入：
 * 1. 从角色/场景/道具创建资产库项
 * 2. 为项目克隆资产（生成新ID）
 * 3. 从资产库导入到项目
 * 4. 角色与资产库的链接/解链
 * 
 * @assetFlow
 * ```
 * 项目资产 → createLibraryItem → 资产库
 * 资产库 → cloneForProject → 新项目资产
 * 资产库 → applyLibraryItemToProject → 合并到项目
 * 系列角色 ↔ link/unlink → 资产库
 * ```
 * 
 * @dependencies
 * - types: AssetLibraryItem, Character, Scene, Prop等
 */

/**
 * 生成ID
 * 
 * @param {string} prefix - ID前缀
 * @returns {string} 生成的唯一ID
 */
const generateId = (prefix: string): string => {
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
};

/**
 * 克隆角色变体
 * 
 * 为变体生成新ID并设置状态。
 * 
 * @param {Character['variations'][number]} variation - 角色变体
 * @returns {Character['variations'][number]} 克隆后的变体
 */
const cloneCharacterVariation = (variation: Character['variations'][number]) => ({
  ...variation,
  id: generateId('var'),
  status: (variation.referenceImage ? 'completed' : 'pending') as 'pending' | 'generating' | 'completed' | 'failed',
});

/**
 * 从角色创建资产库项
 * 
 * @param {Character} character - 角色数据
 * @param {Pick<ProjectState, 'id'|'title'>} [project] - 来源项目信息
 * @returns {AssetLibraryItem} 资产库项
 */
export const createLibraryItemFromCharacter = (
  character: Character,
  project?: Pick<ProjectState, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'character',
    name: character.name,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: {
      ...character,
      variations: (character.variations || []).map((v) => ({ ...v }))
    }
  };
};

/**
 * 从场景创建资产库项
 * 
 * @param {Scene} scene - 场景数据
 * @param {Pick<ProjectState, 'id'|'title'>} [project] - 来源项目信息
 * @returns {AssetLibraryItem} 资产库项
 */
export const createLibraryItemFromScene = (
  scene: Scene,
  project?: Pick<ProjectState, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'scene',
    name: scene.location,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: { ...scene }
  };
};

/**
 * 为项目克隆角色
 * 
 * 生成新ID并克隆所有变体。
 * 
 * @param {Character} character - 角色数据
 * @returns {Character} 克隆后的角色
 */
export const cloneCharacterForProject = (character: Character): Character => {
  return {
    ...character,
    id: generateId('char'),
    variations: (character.variations || []).map(cloneCharacterVariation),
    status: character.referenceImage ? 'completed' : 'pending'
  };
};

/**
 * 为项目克隆场景
 * 
 * @param {Scene} scene - 场景数据
 * @returns {Scene} 克隆后的场景
 */
export const cloneSceneForProject = (scene: Scene): Scene => {
  return {
    ...scene,
    id: generateId('scene'),
    status: scene.referenceImage ? 'completed' : 'pending'
  };
};

/**
 * 从道具创建资产库项
 * 
 * @param {Prop} prop - 道具数据
 * @param {Pick<ProjectState, 'id'|'title'>} [project] - 来源项目信息
 * @returns {AssetLibraryItem} 资产库项
 */
export const createLibraryItemFromProp = (
  prop: Prop,
  project?: Pick<ProjectState, 'id' | 'title'>
): AssetLibraryItem => {
  const now = Date.now();
  return {
    id: generateId('asset'),
    type: 'prop',
    name: prop.name,
    projectId: project?.id,
    projectName: project?.title,
    createdAt: now,
    updatedAt: now,
    data: { ...prop }
  };
};

/**
 * 为项目克隆道具
 * 
 * @param {Prop} prop - 道具数据
 * @returns {Prop} 克隆后的道具
 */
export const clonePropForProject = (prop: Prop): Prop => {
  return {
    ...prop,
    id: generateId('prop'),
    status: prop.referenceImage ? 'completed' : 'pending'
  };
};

/**
 * 将资产库项应用到项目
 * 
 * 将资产库中的角色/场景/道具克隆并添加到项目。
 * 
 * @param {ProjectState} project - 项目状态
 * @param {AssetLibraryItem} item - 资产库项
 * @returns {ProjectState} 更新后的项目状态
 * @throws {Error} 项目无scriptData时抛出
 */
export const applyLibraryItemToProject = (project: ProjectState, item: AssetLibraryItem): ProjectState => {
  if (!project.scriptData) {
    throw new Error('项目尚未生成角色和场景，无法导入资产。');
  }

  const newData = { ...project.scriptData };

  if (item.type === 'character') {
    const character = cloneCharacterForProject(item.data as Character);
    newData.characters = [...newData.characters, character];
  } else if (item.type === 'scene') {
    const scene = cloneSceneForProject(item.data as Scene);
    newData.scenes = [...newData.scenes, scene];
  } else if (item.type === 'prop') {
    const prop = clonePropForProject(item.data as Prop);
    newData.props = [...(newData.props || []), prop];
  }

  return {
    ...project,
    scriptData: newData
  };
};

/**
 * 从资产库链接角色到剧集
 * 
 * 建立角色与资产库的关联关系。
 * 
 * @param {Episode} episode - 剧集数据
 * @param {Character} libraryChar - 资产库中的角色
 * @returns {Episode} 更新后的剧集
 * @throws {Error} 剧集无scriptData时抛出
 */
export const linkCharacterFromLibrary = (
  episode: Episode,
  libraryChar: Character
): Episode => {
  if (!episode.scriptData) throw new Error('Episode has no scriptData');

  const newChar: Character = {
    ...libraryChar,
    id: generateId('char'),
    libraryId: libraryChar.id,
    libraryVersion: libraryChar.version || 1,
    variations: (libraryChar.variations || []).map(v => ({ ...v })),
  };

  const newRef: EpisodeCharacterRef = {
    characterId: libraryChar.id,
    syncedVersion: libraryChar.version || 1,
    syncStatus: 'synced',
  };

  return {
    ...episode,
    scriptData: {
      ...episode.scriptData,
      characters: [...episode.scriptData.characters, newChar],
    },
    characterRefs: [...(episode.characterRefs || []), newRef],
  };
};

/**
 * 从剧集解链角色
 * 
 * 移除角色与资产库的关联。
 * 
 * @param {Character} character - 角色数据
 * @returns {Character} 解链后的角色
 */
export const unlinkCharacterFromLibrary = (
  character: Character
): Character => {
  return {
    ...character,
    libraryId: undefined,
    libraryVersion: undefined,
  };
};
