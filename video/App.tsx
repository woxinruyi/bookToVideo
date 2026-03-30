/**
 * @fileoverview 应用主入口组件 - 路由配置与全局状态管理
 * @module App
 * @author AI Director Team
 * 
 * @description
 * 本文件是应用的根组件，负责：
 * 1. 全局路由配置 (Dashboard → Project → EpisodeWorkspace)
 * 2. API Key 全局状态管理
 * 3. 错误处理与引导流程控制
 * 
 * @flow
 * 
 * 应用启动流程:
 * ```
 * App
 * └── AppRoutes
 *     ├── 初始化: 加载API Key, 检查引导
 *     ├── 路由匹配
 *     │   ├── "/" → Dashboard (项目列表)
 *     │   ├── "/project/:id" → ProjectOverview (剧集管理)
 *     │   ├── "/project/:id/characters" → CharacterLibrary (角色库)
 *     │   └── "/project/:id/episode/:epId" → EpisodeWorkspace (工作区)
 *     └── EpisodeWorkspace
 *         ├── 加载剧集数据 (loadEpisode)
 *         ├── 初始化日志回调
 *         ├── 自动保存机制 (防抖1秒)
 *         └── 渲染当前Stage (script/assets/director/export/prompts)
 * ```
 * 
 * @dependencies
 * - react-router-dom: 路由管理
 * - ProjectContext: 项目状态全局共享
 * - storageService: 数据持久化
 * - useMobileDetect: 移动端适配
 */

import React, { useState, useEffect, useRef } from 'react';
import { Routes, Route, useNavigate, useParams } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import { useMobileDetect } from './hooks/useMobileDetect';
import StageScript from './components/StageScript';
import StageAssets from './components/StageAssets';
import StageDirector from './components/StageDirector';
import StageExport from './components/StageExport';
import StagePrompts from './components/StagePrompts';
import Dashboard from './components/Dashboard';
import ProjectOverview from './components/ProjectOverview';
import CharacterLibraryPage from './components/CharacterLibrary';
import NewApiConsole from './components/NewApiConsole';
import Onboarding, { shouldShowOnboarding, resetOnboarding } from './components/Onboarding';
import ModelConfigModal from './components/ModelConfig';
import { ProjectState } from './types';
import { Save, CheckCircle } from 'lucide-react';
import { saveEpisode, loadEpisode } from './services/storageService';
import { setGlobalApiKey } from './services/aiService';
import { setLogCallback, clearLogCallback } from './services/renderLogService';
import { useAlert } from './components/GlobalAlert';
import { ProjectProvider, useProjectContext } from './contexts/ProjectContext';
import { checkCharacterSync, checkSceneSync, checkPropSync } from './services/characterSyncService';
import AssetSyncBanner from './components/CharacterLibrary/AssetSyncBanner';
import logoImg from './logo.png';

// ============================================
// 工具函数
// ============================================

/**
 * 检查九宫格是否正在生成中
 * @param {string} status - 九宫格状态
 * @returns {boolean} 是否正在生成
 */
const isNineGridGenerating = (status?: string): boolean =>
  status === 'generating_panels' ||
  status === 'generating_image' ||
  status === 'generating';

/**
 * 清理进行中的生成状态
 * 
 * 页面刷新或异常退出时，将所有标记为 'generating' 的状态改为 'failed'，
 * 避免状态不一致。
 * 
 * @param {ProjectState} episode - 当前剧集状态
 * @returns {ProjectState} 清理后的状态
 */
const clearInFlightGenerationStates = (episode: ProjectState): ProjectState => {
  const scriptData = episode.scriptData
    ? {
        ...episode.scriptData,
        characters: episode.scriptData.characters.map(char => ({
          ...char,
          status: char.status === 'generating' ? 'failed' : char.status,
          turnaround: char.turnaround && (char.turnaround.status === 'generating_panels' || char.turnaround.status === 'generating_image')
            ? { ...char.turnaround, status: 'failed' as const }
            : char.turnaround,
          variations: char.variations.map(variation => ({
            ...variation,
            status: variation.status === 'generating' ? 'failed' : variation.status
          }))
        })),
        scenes: episode.scriptData.scenes.map(scene => ({
          ...scene,
          status: scene.status === 'generating' ? 'failed' : scene.status
        })),
        props: episode.scriptData.props.map(prop => ({
          ...prop,
          status: prop.status === 'generating' ? 'failed' : prop.status
        })),
      }
    : null;

  return {
    ...episode,
    isParsingScript: false,
    scriptGenerationCheckpoint: null,
    scriptData,
    shots: episode.shots.map(shot => ({
      ...shot,
      keyframes: shot.keyframes?.map(kf => (
        kf.status === 'generating' ? { ...kf, status: 'failed' as const } : kf
      )),
      interval: shot.interval?.status === 'generating'
        ? { ...shot.interval, status: 'failed' as const }
        : shot.interval,
      nineGrid: shot.nineGrid && isNineGridGenerating(shot.nineGrid.status)
        ? { ...shot.nineGrid, status: 'failed' as const }
        : shot.nineGrid,
    }))
  };
};

// ============================================
// EpisodeWorkspace - 剧集创作工作区
// ============================================

/**
 * 剧集工作区组件
 * 
 * 核心功能：
 * 1. 剧集数据加载与自动保存
 * 2. 多阶段导航 (script → assets → director → export → prompts)
 * 3. 资产同步检查 (characters/scenes/props)
 * 4. 生成任务状态管理
 * 
 * @component EpisodeWorkspace
 * @returns {React.ReactElement} 工作区界面
 */
function EpisodeWorkspace() {
  const { episodeId } = useParams<{ episodeId: string }>();
  const isMobile = useMobileDetect();
  const navigate = useNavigate();
  const { showAlert } = useAlert();
  const {
    project,
    currentEpisode,
    setCurrentEpisode,
    updateProject: updateSeriesProject,
    updateEpisode,
    syncAllCharactersToEpisode,
    syncAllScenesToEpisode,
    syncAllPropsToEpisode,
  } = useProjectContext();
  const [isGenerating, setIsGenerating] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [showSaveStatus, setShowSaveStatus] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showModelConfig, setShowModelConfig] = useState(false);
  const saveTimeoutRef = useRef<any>(null);
  const hideStatusTimeoutRef = useRef<any>(null);

  // ============================================
  // Effect 1: 加载剧集数据
  // ============================================
  useEffect(() => {
    if (!episodeId) return;
    loadEpisode(episodeId).then(ep => setCurrentEpisode(ep)).catch(() => navigate('/'));
    return () => setCurrentEpisode(null);
  }, [episodeId]);

  // ============================================
  // Effect 2: 设置日志回调
  // ============================================
  useEffect(() => {
    if (currentEpisode) {
      setLogCallback((log) => {
        updateEpisode(prev => ({
          ...prev,
          renderLogs: [...(prev.renderLogs || []), log]
        }));
      });
    } else {
      clearLogCallback();
    }
    return () => clearLogCallback();
  }, [currentEpisode?.id]);

  // ============================================
  // Effect 3: 自动保存 (防抖1秒)
  // ============================================
  useEffect(() => {
    if (!currentEpisode) return;
    setSaveStatus('unsaved');
    setShowSaveStatus(true);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(async () => {
      setSaveStatus('saving');
      try {
        await saveEpisode(currentEpisode);
        setSaveStatus('saved');
      } catch (e) {
        console.error("Auto-save failed", e);
      }
    }, 1000);
    return () => { if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current); };
  }, [currentEpisode]);

  // ============================================
  // Effect 4: 保存状态提示控制
  // ============================================
  useEffect(() => {
    if (saveStatus === 'saved') {
      if (hideStatusTimeoutRef.current) clearTimeout(hideStatusTimeoutRef.current);
      hideStatusTimeoutRef.current = setTimeout(() => setShowSaveStatus(false), 2000);
    } else if (saveStatus === 'saving') {
      setShowSaveStatus(true);
      if (hideStatusTimeoutRef.current) clearTimeout(hideStatusTimeoutRef.current);
    }
    return () => { if (hideStatusTimeoutRef.current) clearTimeout(hideStatusTimeoutRef.current); };
  }, [saveStatus]);

  // ============================================
  // Effect 5: 项目标题自动同步
  // ============================================
  useEffect(() => {
    if (!project || !currentEpisode) return;
    if (currentEpisode.episodeNumber !== 1) return;

    const projectTitle = (project.title || '').trim();
    const isProjectPlaceholder =
      !projectTitle ||
      projectTitle === '未命名项目' ||
      /^新建项目\s\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/.test(projectTitle);

    if (!isProjectPlaceholder) return;

    const candidateTitle = (currentEpisode.scriptData?.title || currentEpisode.title || '').trim();
    if (!candidateTitle) return;
    if (/^第\s*\d+\s*集$/u.test(candidateTitle)) return;
    if (candidateTitle === projectTitle) return;

    updateSeriesProject({ title: candidateTitle });
  }, [project, currentEpisode, updateSeriesProject]);

  // ============================================
  // 处理函数: 更新剧集
  // ============================================
  const handleUpdateProject = (updates: Partial<ProjectState> | ((prev: ProjectState) => ProjectState)) => {
    updateEpisode(updates);
  };

  // ============================================
  // 处理函数: 切换工作阶段
  // ============================================
  const setStage = (stage: 'script' | 'assets' | 'director' | 'export' | 'prompts') => {
    if (isGenerating) {
      showAlert('当前正在执行生成任务，切换页面会导致生成数据丢失。\n\n确定要离开当前页面吗？', {
        title: '生成任务进行中', type: 'warning', showCancel: true, confirmText: '确定离开', cancelText: '继续等待',
        onConfirm: () => {
          setIsGenerating(false);
          updateEpisode(prev => ({ ...clearInFlightGenerationStates(prev), stage }));
        }
      });
      return;
    }
    handleUpdateProject({ stage });
  };

  const handleExit = async () => {
    if (isGenerating) {
      showAlert('当前正在执行生成任务，退出会导致数据丢失。\n\n确定要退出吗？', {
        title: '生成任务进行中', type: 'warning', showCancel: true, confirmText: '确定退出', cancelText: '继续等待',
        onConfirm: async () => {
          setIsGenerating(false);
          if (currentEpisode) {
            const cleanedEpisode = clearInFlightGenerationStates(currentEpisode);
            await saveEpisode(cleanedEpisode);
          }
          navigate(`/project/${currentEpisode?.projectId || ''}`);
        }
      });
      return;
    }
    if (currentEpisode) await saveEpisode(currentEpisode);
    navigate(`/project/${currentEpisode?.projectId || ''}`);
  };

  // ============================================
  // 渲染: 加载中
  // ============================================
  if (!currentEpisode) {
    return <div className="h-screen flex items-center justify-center text-[var(--text-muted)]">加载中...</div>;
  }

  const renderStage = () => {
    switch (currentEpisode.stage) {
      case 'script':
        return <StageScript project={currentEpisode} updateProject={handleUpdateProject} onShowModelConfig={() => setShowModelConfig(true)} onGeneratingChange={setIsGenerating} />;
      case 'assets':
        return <StageAssets project={currentEpisode} updateProject={handleUpdateProject} onGeneratingChange={setIsGenerating} />;
      case 'director':
        return <StageDirector project={currentEpisode} updateProject={handleUpdateProject} onGeneratingChange={setIsGenerating} />;
      case 'export':
        return <StageExport project={currentEpisode} />;
      case 'prompts':
        return <StagePrompts project={currentEpisode} updateProject={handleUpdateProject} />;
      default:
        return <div className="text-[var(--text-primary)]">未知阶段</div>;
    }
  };

  const displayEpisodeTitle =
    project &&
    currentEpisode.episodeNumber === 1 &&
    currentEpisode.title?.trim() === project.title?.trim()
      ? `第 ${currentEpisode.episodeNumber} 集`
      : currentEpisode.title;
  const episodeLabel = project ? `${project.title} / ${displayEpisodeTitle}` : displayEpisodeTitle;

  return (
    <div className={`flex h-screen bg-[var(--bg-secondary)] font-sans text-[var(--text-secondary)] selection:bg-[var(--accent-bg)] ${isMobile ? 'app-container-mobile' : ''}`}>
      {!isMobile && (
        <Sidebar
          currentStage={currentEpisode.stage}
          setStage={setStage}
          onExit={handleExit}
          projectName={episodeLabel}
          onShowOnboarding={() => { resetOnboarding(); setShowOnboarding(true); }}
          onShowModelConfig={() => setShowModelConfig(true)}
          isNavigationLocked={isGenerating}
          episodeInfo={project ? { projectId: project.id, projectTitle: project.title, episodeTitle: displayEpisodeTitle } : undefined}
          onGoToProject={project ? () => navigate(`/project/${project.id}`) : undefined}
        />
      )}
      <main className={`flex-1 h-screen overflow-hidden relative ${isMobile ? 'main-content-mobile workspace-mobile' : 'ml-72'}`}>
        {project && currentEpisode && (() => {
          const { outdatedRefs: outdatedCharacters } = checkCharacterSync(currentEpisode, project);
          const { outdatedRefs: outdatedScenes } = checkSceneSync(currentEpisode, project);
          const { outdatedRefs: outdatedProps } = checkPropSync(currentEpisode, project);

          return (
            <>
              <AssetSyncBanner
                title="Characters"
                outdatedRefs={outdatedCharacters.map(ref => ({ assetId: ref.characterId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.characterLibrary.find(ch => ch.id === assetId)?.name || assetId}
                onSyncAll={syncAllCharactersToEpisode}
              />
              <AssetSyncBanner
                title="Scenes"
                outdatedRefs={outdatedScenes.map(ref => ({ assetId: ref.sceneId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.sceneLibrary.find(sc => sc.id === assetId)?.location || assetId}
                onSyncAll={syncAllScenesToEpisode}
              />
              <AssetSyncBanner
                title="Props"
                outdatedRefs={outdatedProps.map(ref => ({ assetId: ref.propId, syncedVersion: ref.syncedVersion }))}
                resolveName={(assetId) => project.propLibrary.find(pr => pr.id === assetId)?.name || assetId}
                onSyncAll={syncAllPropsToEpisode}
              />
            </>
          );
        })()}
        {renderStage()}
        {showSaveStatus && (
          <div className="absolute top-4 right-6 pointer-events-none flex items-center gap-2 text-xs font-mono text-[var(--text-tertiary)] bg-[var(--overlay-medium)] px-2 py-1 rounded-full backdrop-blur-sm z-50">
            {saveStatus === 'saving' ? (<><Save className="w-3 h-3 animate-pulse" />保存中...</>) : (<><CheckCircle className="w-3 h-3 text-[var(--success)]" />已保存</>)}
          </div>
        )}
      </main>
      {showOnboarding && <Onboarding onComplete={() => setShowOnboarding(false)} onQuickStart={() => setShowOnboarding(false)} currentApiKey="" onSaveApiKey={() => {}} />}
      <ModelConfigModal isOpen={showModelConfig} onClose={() => setShowModelConfig(false)} />
      {isMobile && <MobileNav />}
    </div>
  );
}

// ============================================
// AppRoutes - 路由配置
// ============================================

/**
 * 应用路由组件
 * 
 * 路由表:
 * - /                 → Dashboard (项目列表)
 * - /project/:id      → ProjectOverview (剧集管理)
 * - /project/:id/characters → CharacterLibrary (角色库)
 * - /project/:id/episode/:epId → EpisodeWorkspace (创作工作区)
 * - /account          → NewApiConsole (账户中心)
 * 
 * @component AppRoutes
 * @returns {React.ReactElement} 路由界面
 */
function AppRoutes() {
  const navigate = useNavigate();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showModelConfig, setShowModelConfig] = useState(false);
  const [apiKey, setApiKeyState] = useState('');

  useEffect(() => {
    const storedKey = localStorage.getItem('antsk_api_key');
    if (storedKey) { setApiKeyState(storedKey); setGlobalApiKey(storedKey); }
    if (shouldShowOnboarding()) setShowOnboarding(true);
  }, []);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      if (event.error?.message?.includes('API Key missing') || event.error?.message?.includes('AntSK API Key')) {
        setShowModelConfig(true); event.preventDefault();
      }
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      if (event.reason?.message?.includes('API Key missing') || event.reason?.message?.includes('AntSK API Key')) {
        setShowModelConfig(true); event.preventDefault();
      }
    };
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => { window.removeEventListener('error', handleError); window.removeEventListener('unhandledrejection', handleRejection); };
  }, []);

  const handleSaveApiKey = (key: string) => {
    if (key) { setApiKeyState(key); setGlobalApiKey(key); localStorage.setItem('antsk_api_key', key); }
    else { setApiKeyState(''); setGlobalApiKey(''); localStorage.removeItem('antsk_api_key'); }
  };

  return (
    <>
      <Routes>
        <Route path="/" element={
          <Dashboard
            onOpenProject={(proj) => {
              if (proj.projectId) navigate(`/project/${proj.projectId}`);
              else navigate(`/project/${proj.id}/episode/${proj.id}`);
            }}
            onShowOnboarding={() => { resetOnboarding(); setShowOnboarding(true); }}
            onShowModelConfig={() => setShowModelConfig(true)}
          />
        } />
        <Route path="/project/:projectId" element={
          <ProjectProvider>
            <ProjectOverview />
          </ProjectProvider>
        } />
        <Route path="/project/:projectId/characters" element={
          <ProjectProvider>
            <CharacterLibraryPage />
          </ProjectProvider>
        } />
        <Route path="/project/:projectId/episode/:episodeId" element={
          <ProjectProvider>
            <EpisodeWorkspace />
          </ProjectProvider>
        } />
        <Route path="/account" element={<NewApiConsole />} />
      </Routes>
      {showOnboarding && <Onboarding onComplete={() => setShowOnboarding(false)} onQuickStart={() => setShowOnboarding(false)} currentApiKey={apiKey} onSaveApiKey={handleSaveApiKey} />}
      <ModelConfigModal isOpen={showModelConfig} onClose={() => setShowModelConfig(false)} />
    </>
  );
}

// ============================================
// App - 根组件
// ============================================

/**
 * 应用根组件
 * @component App
 * @returns {React.ReactElement} 应用界面
 */
function App() {
  return <AppRoutes />;
}

export default App;
