/**
 * @fileoverview Sidebar 组件 - 侧边导航
 * @module components/Sidebar
 * @author AI Director Team
 * 
 * @description
 * 项目编辑页面的侧边导航，提供：
 * 1. 五阶段导航（剧本/资产/导演/导出/提示词）
 * 2. 主题切换（亮色/暗色）
 * 3. 返回按钮（支持剧集模式）
 * 4. 帮助链接（用户手册、官网等）
 * 5. 移动端适配（汉堡菜单）
 * 
 * @navigationStages
 * - script: 剧本编辑
 * - assets: 资产管理
 * - director: 分镜导演
 * - export: 视频导出
 * - prompts: 提示词高级设置
 * 
 * @dependencies
 * - useTheme: 主题管理
 * - useMobileDetect: 移动端检测
 */

import React from 'react';
import { FileText, Users, Clapperboard, Film, ChevronLeft, ListTree, HelpCircle, Cpu, Sun, Moon, Loader2, FolderOpen, BookOpen, Globe, Palette, User, Menu, X } from 'lucide-react';
import logoImg from '../logo.png';
import { useTheme } from '../contexts/ThemeContext';
import { useMobileDetect } from '../hooks/useMobileDetect';
import { USER_MANUAL_URL, OFFICIAL_WEBSITE_URL, CREATIVE_HOME_URL, COPYRIGHT_TEXT } from '../constants/links';

interface SidebarProps {
  currentStage: string;
  setStage: (stage: 'script' | 'assets' | 'director' | 'export' | 'prompts') => void;
  onExit: () => void;
  projectName?: string;
  onShowOnboarding?: () => void;
  onShowModelConfig?: () => void;
  isNavigationLocked?: boolean;
  episodeInfo?: { projectId: string; projectTitle: string; episodeTitle: string };
  onGoToProject?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ currentStage, setStage, onExit, projectName, onShowOnboarding, onShowModelConfig, isNavigationLocked, episodeInfo, onGoToProject }) => {
  const { theme, toggleTheme } = useTheme();
  const { isMobile } = useMobileDetect();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const navItems = [
    { id: 'script', label: '剧本', icon: FileText, sub: '01' },
    { id: 'assets', label: '资产', icon: Users, sub: '02' },
    { id: 'director', label: '导演', icon: Clapperboard, sub: '03' },
    { id: 'export', label: '导出', icon: Film, sub: '04' },
    { id: 'prompts', label: '提示词', icon: ListTree, sub: '高级' },
  ];

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className={`w-72 bg-[var(--bg-base)] border-r border-[var(--border-primary)] h-screen fixed left-0 top-0 flex flex-col z-50 select-none ${isMobile ? 'hidden' : ''}`}>
      <div className="p-6 border-b border-[var(--border-subtle)]">
        <a href="https://yiweiwangluo.online/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 mb-6 group cursor-pointer">
          <img src={logoImg} alt="Logo" className="w-8 h-8 flex-shrink-0 transition-transform group-hover:scale-110" />
          <div className="overflow-hidden">
            <h1 className="text-sm font-bold text-[var(--text-primary)] tracking-wider group-hover:text-[var(--text-secondary)] transition-colors">动漫创作</h1>
            <p className="text-[10px] text-[var(--text-tertiary)] tracking-widest group-hover:text-[var(--text-secondary)] transition-colors">专业版</p>
          </div>
        </a>
        <button
          onClick={onExit}
          className={`flex items-center gap-2 transition-colors text-xs font-mono uppercase tracking-wide group ${isNavigationLocked ? 'text-[var(--text-muted)] opacity-50 cursor-not-allowed' : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'}`}
          title={isNavigationLocked ? '生成任务进行中，退出将导致数据丢失' : undefined}
        >
          <ChevronLeft className="w-3 h-3 group-hover:-translate-x-1 transition-transform" />
          {episodeInfo ? '返回项目概览' : '返回项目列表'}
        </button>
      </div>

      <div className="px-6 py-4 border-b border-[var(--border-subtle)]">
        {episodeInfo ? (
          <>
            <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-widest mb-1">当前项目</div>
            <button onClick={onGoToProject} className="text-xs text-[var(--accent-text)] hover:underline truncate block mb-2 text-left">
              <FolderOpen className="w-3 h-3 inline mr-1" />{episodeInfo.projectTitle}
            </button>
            <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-widest mb-1">当前集数</div>
            <div className="text-sm font-medium text-[var(--text-secondary)] truncate font-mono">{episodeInfo.episodeTitle}</div>
          </>
        ) : (
          <>
            <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-widest mb-1">当前项目</div>
            <div className="text-sm font-medium text-[var(--text-secondary)] truncate font-mono">{projectName || '未命名项目'}</div>
          </>
        )}
      </div>

      {isNavigationLocked && (
        <div className="mx-4 mt-4 px-3 py-2.5 rounded-lg bg-[var(--warning)]/10 border border-[var(--warning)]/30">
          <div className="flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 text-[var(--warning)] animate-spin flex-shrink-0" />
            <span className="text-[10px] font-medium text-[var(--warning)] uppercase tracking-wide">生成任务进行中</span>
          </div>
          <p className="text-[10px] text-[var(--text-muted)] mt-1 leading-relaxed">切换页面将导致数据丢失</p>
        </div>
      )}

      <nav className="flex-1 py-6 space-y-1">
        {navItems.map((item) => {
          const isActive = currentStage === item.id;
          const isLocked = isNavigationLocked && !isActive;
          return (
            <button key={item.id} onClick={() => setStage(item.id as any)}
              className={`w-full flex items-center justify-between px-6 py-4 transition-all duration-200 group relative border-l-2 ${
                isActive ? 'border-[var(--text-primary)] bg-[var(--nav-active-bg)] text-[var(--text-primary)]'
                : isLocked ? 'border-transparent text-[var(--text-muted)] opacity-50 cursor-not-allowed'
                : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--nav-hover-bg)]'
              }`}
              title={isLocked ? '生成任务进行中，切换页面将导致数据丢失' : undefined}
            >
              <div className="flex items-center gap-3">
                <item.icon className={`w-4 h-4 ${isActive ? 'text-[var(--text-primary)]' : isLocked ? 'text-[var(--text-muted)]' : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'}`} />
                <span className="font-medium text-xs tracking-wider uppercase">{item.label}</span>
              </div>
              <span className={`text-[10px] font-mono ${isActive ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-muted)]'}`}>{item.sub}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-6 border-t border-[var(--border-subtle)] space-y-4">
        <button onClick={toggleTheme} className="w-full flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors" title={theme === 'dark' ? '切换亮色主题' : '切换暗色主题'}>
          <span className="font-mono text-[10px] uppercase tracking-widest">{theme === 'dark' ? '亮色主题' : '暗色主题'}</span>
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        {onShowOnboarding && (
          <button onClick={onShowOnboarding} className="w-full flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors">
            <span className="font-mono text-[10px] uppercase tracking-widest">新手引导</span>
            <HelpCircle className="w-4 h-4" />
          </button>
        )}
        <a
          href={USER_MANUAL_URL}
          target="_blank"
          rel="noreferrer"
          className="w-full flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          <span className="font-mono text-[10px] uppercase tracking-widest">使用手册</span>
          <BookOpen className="w-4 h-4" />
        </a>
        {onShowModelConfig && (
          <button onClick={onShowModelConfig} className="w-full flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors">
            <span className="font-mono text-[10px] uppercase tracking-widest">模型配置</span>
            <Cpu className="w-4 h-4" />
          </button>
        )}
        {/* 暂时屏蔽账号中心
        <a
          href="/account"
          className="w-full flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          <span className="font-mono text-[10px] uppercase tracking-widest">账号中心</span>
          <User className="w-4 h-4" />
        </a>
        */}
        <div className="flex gap-3 pt-2">
          <a href={OFFICIAL_WEBSITE_URL} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
            title="深圳亦为官网"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px] tracking-wide">官网</span>
          </a>
          <span className="text-[var(--border-secondary)]">|</span>
          <a href={CREATIVE_HOME_URL} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
            title="动漫创作 创作主页"
          >
            <Palette className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px] tracking-wide">创作主页</span>
          </a>
        </div>
        <div className="text-[9px] text-[var(--text-muted)] font-mono tracking-wide opacity-60 pt-1">
          {COPYRIGHT_TEXT}
        </div>
      </div>
    </aside>

    {/* Mobile Bottom Navigation */}
    {isMobile && (
      <nav className="fixed bottom-0 left-0 right-0 bg-[var(--bg-base)] border-t border-[var(--border-primary)] z-50 flex items-center justify-around px-2 py-2">
        {navItems.slice(0, 4).map((item) => {
          const isActive = currentStage === item.id;
          const isLocked = isNavigationLocked && !isActive;
          return (
            <button
              key={item.id}
              onClick={() => !isLocked && setStage(item.id as any)}
              disabled={isLocked}
              className={`flex flex-col items-center gap-1 px-3 py-2 rounded-lg transition-colors ${
                isActive 
                  ? 'text-[var(--accent-text)] bg-[var(--accent-bg)]' 
                  : isLocked 
                    ? 'text-[var(--text-muted)] opacity-50'
                    : 'text-[var(--text-tertiary)]'
              }`}
            >
              <item.icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>
    )}
  </>
  );
};

export default Sidebar;
