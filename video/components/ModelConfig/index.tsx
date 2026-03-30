/**
 * 模型配置弹窗
 * 独立的模型管理界面
 */

import React, { useRef, useState, useEffect } from 'react';
import { X, Settings, MessageSquare, Image, Video, Mic, Key, ExternalLink, Gift, Sparkles } from 'lucide-react';
import { ModelType, ModelDefinition } from '../../types/model';
import { useMobileDetect } from '../../hooks/useMobileDetect';
import {
  getRegistryState,
  getModels,
  getActiveModelsConfig,
  setActiveModel,
  updateModel,
  registerModel,
  removeModel,
  getGlobalApiKey,
  setGlobalApiKey,
} from '../../services/modelRegistry';
import { verifyApiKey } from '../../services/modelService';
import ModelList from './ModelList';
import GlobalSettings from './GlobalSettings';

interface ModelConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'global' | 'chat' | 'image' | 'video' | 'audio';

const ModelConfigModal: React.FC<ModelConfigModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<TabType>('global');
  const [refreshKey, setRefreshKey] = useState(0);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const pointerDownOutsideRef = useRef(false);
  const isMobile = useMobileDetect();

  const refresh = () => setRefreshKey(k => k + 1);

  if (!isOpen) return null;

  const tabs: { id: TabType; label: string; icon: React.ReactNode }[] = [
    { id: 'global', label: '全局配置', icon: <Key className="w-4 h-4" /> },
    { id: 'chat', label: '对话模型', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'image', label: '图片模型', icon: <Image className="w-4 h-4" /> },
    { id: 'video', label: '视频模型', icon: <Video className="w-4 h-4" /> },
    { id: 'audio', label: '配音模型', icon: <Mic className="w-4 h-4" /> },
  ];

  return (
    <div 
      className="fixed inset-0 z-[200] flex items-center justify-center"
      onPointerDown={(e) => {
        // 仅当按下发生在弹窗外部时，才允许后续抬起关闭。
        const targetNode = e.target as Node;
        pointerDownOutsideRef.current = modalRef.current ? !modalRef.current.contains(targetNode) : true;
      }}
      onPointerUp={(e) => {
        // 避免在弹窗内选中文本/拖拽到外部抬起时误触发关闭
        if (!pointerDownOutsideRef.current) return;
        const targetNode = e.target as Node;
        const isOutside = modalRef.current ? !modalRef.current.contains(targetNode) : true;
        pointerDownOutsideRef.current = false;
        if (isOutside) onClose();
      }}
      onPointerCancel={() => {
        pointerDownOutsideRef.current = false;
      }}
    >
      {/* 背景遮罩 */}
      <div className="absolute inset-0 bg-[var(--bg-base)]/80 backdrop-blur-sm" />

      {/* 弹窗 */}
      <div 
        className={`relative z-10 w-full bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-xl shadow-2xl animate-in zoom-in-95 fade-in duration-200 max-h-[85vh] flex flex-col ${isMobile ? 'mx-2 max-w-full' : 'mx-4 max-w-2xl'}`}
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className={`flex items-center justify-between border-b border-[var(--border-subtle)] flex-shrink-0 ${isMobile ? 'p-4' : 'p-6'}`}>
          <div className="flex items-center gap-3">
            <div className={`rounded-lg bg-[var(--accent-bg)] border border-[var(--accent-border)] flex items-center justify-center ${isMobile ? 'w-8 h-8' : 'w-10 h-10'}`}>
              <Settings className={`text-[var(--accent-text)] ${isMobile ? 'w-4 h-4' : 'w-5 h-5'}`} />
            </div>
            <div>
              <h2 className={`font-bold text-[var(--text-primary)] ${isMobile ? 'text-base' : 'text-lg'}`}>模型配置</h2>
              <p className={`text-[var(--text-tertiary)] uppercase tracking-widest font-mono ${isMobile ? 'text-[9px]' : 'text-[10px]'}`}>MODEL CONFIG</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className={`flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors rounded-full hover:bg-[var(--bg-hover)] ${isMobile ? 'w-7 h-7' : 'w-8 h-8'}`}
          >
            <X className={isMobile ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          </button>
        </div>

        {/* Tab 切换 */}
        <div className="flex border-b border-[var(--border-subtle)] flex-shrink-0 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-3 font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 border-b-2 whitespace-nowrap ${
                isMobile ? 'text-[10px] px-2' : 'text-xs'
              } ${
                activeTab === tab.id
                  ? 'text-[var(--text-primary)] border-[var(--accent)] bg-[var(--bg-elevated)]/30'
                  : 'text-[var(--text-tertiary)] border-transparent hover:text-[var(--text-secondary)]'
              }`}
            >
              {tab.icon}
              <span className={isMobile ? 'hidden sm:inline' : ''}>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* 内容区域 */}
        <div className={`flex-1 overflow-y-auto ${isMobile ? 'p-4' : 'p-6'}`} key={refreshKey}>
          {activeTab === 'global' ? (
            <GlobalSettings onRefresh={refresh} />
          ) : (
            <ModelList 
              type={activeTab as ModelType} 
              onRefresh={refresh}
            />
          )}
        </div>

        {/* 底部 */}
        <div className={`border-t border-[var(--border-subtle)] bg-[var(--bg-sunken)] rounded-b-xl flex-shrink-0 flex items-center justify-between ${isMobile ? 'px-4 py-3' : 'px-6 py-4'}`}>
          <p className={`text-[var(--text-muted)] font-mono ${isMobile ? 'text-[9px]' : 'text-[10px]'}`}>
            配置仅保存在本地浏览器
          </p>
          <button
            onClick={onClose}
            className={`bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] font-bold rounded-lg hover:bg-[var(--btn-primary-hover)] transition-colors ${isMobile ? 'px-3 py-1.5 text-[10px]' : 'px-4 py-2 text-xs'}`}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModelConfigModal;
