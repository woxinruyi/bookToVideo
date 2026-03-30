/**
 * @fileoverview 移动端检测 Hook
 * @module hooks/useMobileDetect
 * @author AI Director Team
 * 
 * @description
 * 检测当前窗口是否为移动端尺寸（宽度 < 1024px）。
 * 使用 1024px 作为断点，对应 iPad 宽度。
 * 
 * @returns {boolean} 是否为移动端
 * 
 * @example
 * ```tsx
 * function App() {
 *   const isMobile = useMobileDetect();
 *   return isMobile ? <MobileNav /> : <DesktopNav />;
 * }
 * ```
 */

import { useState, useEffect } from 'react';

/** 移动端断点宽度 (px) */
const MOBILE_BREAKPOINT = 1024;

/**
 * 移动端检测 Hook
 * 
 * @returns {boolean} 当前是否为移动端尺寸
 */
export function useMobileDetect(): boolean {
  const [isMobile, setIsMobile] = useState(window.innerWidth < MOBILE_BREAKPOINT);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return isMobile;
}

/**
 * @fileoverview 备份传输 Hook - 数据导入导出
 * @module hooks/useBackupTransfer
 * @author AI Director Team
 * 
 * @description
 * 提供项目/剧集/全局数据的备份导入导出功能：
 * 1. 导出数据为 JSON 文件下载
 * 2. 导入 JSON 备份文件（合并模式）
 * 3. 支持自定义消息提示
 * 4. 自动处理文件选择、解析、确认流程
 * 
 * @example
 * ```tsx
 * function Settings() {
 *   const { handleExportData, handleImportData, isDataExporting } = useBackupTransfer({
 *     exporter: () => exportProjectData(projectId),
 *     exportFileName: (ts) => `backup_${ts}.json`,
 *     showAlert,
 *     onImportSuccess: (result) => refreshProjects(),
 *   });
 *   
 *   return (
 *     <>
 *       <button onClick={handleExportData} disabled={isDataExporting}>
 *         导出
 *       </button>
 *       <button onClick={handleImportData}>导入</button>
 *     </>
 *   );
 * }
 * ```
 */

import React, { useRef, useState } from 'react';
import { importIndexedDBData } from '../services/storageService';

/** 提示类型 */
type AlertType = 'info' | 'success' | 'error' | 'warning';

/** 显示提示函数 */
type ShowAlert = (
  message: string,
  options?: {
    type?: AlertType;
    onConfirm?: () => void;
    showCancel?: boolean;
  }
) => void;

/** 导入结果 */
export type ImportResult = { projects: number; assets: number };

/**
 * 备份传输消息配置
 */
export interface BackupTransferMessages {
  /** 无效文件类型提示 */
  invalidFileType?: string;
  /** 导出成功提示 */
  exportSuccess?: string;
  /** 导出错误提示 */
  exportError?: (error: unknown) => string;
  /** 导入确认提示 */
  importConfirm?: (projectCount: number, assetCount: number) => string;
  /** 导入成功提示 */
  importSuccess?: (result: ImportResult) => string;
  /** 导入错误提示 */
  importError?: (error: unknown) => string;
}

/**
 * 备份传输选项
 */
interface UseBackupTransferOptions<TPayload = unknown> {
  /** 导出数据函数 */
  exporter: () => Promise<TPayload>;
  /** 生成导出文件名 */
  exportFileName: (timestamp: string) => string;
  /** 显示提示函数 */
  showAlert: ShowAlert;
  /** 导入成功回调 */
  onImportSuccess?: (result: ImportResult) => Promise<void> | void;
  /** 自定义消息 */
  messages?: BackupTransferMessages;
}

/** 解析后的消息配置 */
type ResolvedBackupTransferMessages = Required<BackupTransferMessages>;

/**
 * 获取错误消息
 * 
 * @param {unknown} error - 错误对象
 * @returns {string} 错误消息文本
 */
const getErrorMessage = (error: unknown): string => (error instanceof Error ? error.message : '未知错误');

/**
 * 默认消息配置
 */
export const DEFAULT_BACKUP_TRANSFER_MESSAGES: ResolvedBackupTransferMessages = {
  invalidFileType: '请选择 .json 备份文件。',
  exportSuccess: '导出完成，备份文件已下载。',
  exportError: (error) => `导出失败: ${getErrorMessage(error)}`,
  importConfirm: (projectCount, assetCount) =>
    `将导入 ${projectCount} 个项目和 ${assetCount} 个资产。若 ID 冲突将覆盖现有数据。是否继续？`,
  importSuccess: (result) => `导入完成：项目 ${result.projects} 个，资产 ${result.assets} 个。`,
  importError: (error) => `导入失败: ${getErrorMessage(error)}`,
};

/**
 * 项目备份专用消息
 */
export const PROJECT_BACKUP_TRANSFER_MESSAGES: BackupTransferMessages = {
  exportSuccess: '当前项目已导出，备份文件已下载。',
};

/**
 * 剧集备份专用消息
 */
export const EPISODE_BACKUP_TRANSFER_MESSAGES: BackupTransferMessages = {
  exportSuccess: '当前剧集已导出，备份文件已下载。',
};

/**
 * 生成全局备份文件名
 * 
 * @param {string} timestamp - 时间戳
 * @returns {string} 文件名
 */
export const globalBackupFileName = (timestamp: string): string => `动漫创作_backup_${timestamp}.json`;

/**
 * 生成项目备份文件名
 * 
 * @param {string} projectId - 项目ID
 * @param {string} timestamp - 时间戳
 * @returns {string} 文件名
 */
export const projectBackupFileName = (projectId: string, timestamp: string): string =>
  `动漫创作_project_${projectId}_${timestamp}.json`;

/**
 * 生成剧集备份文件名
 * 
 * @param {string} episodeId - 剧集ID
 * @param {string} timestamp - 时间戳
 * @returns {string} 文件名
 */
export const episodeBackupFileName = (episodeId: string, timestamp: string): string =>
  `动漫创作_episode_${episodeId}_${timestamp}.json`;

/**
 * 合并消息配置
 * 
 * @param {BackupTransferMessages} [messages] - 自定义消息
 * @returns {ResolvedBackupTransferMessages} 合并后的消息配置
 */
const resolveMessages = (messages?: BackupTransferMessages): ResolvedBackupTransferMessages => ({
  ...DEFAULT_BACKUP_TRANSFER_MESSAGES,
  ...messages,
});

/**
 * 备份传输 Hook
 * 
 * 提供导入导出功能和状态管理。
 * 
 * @template TPayload - 导出数据类型
 * @param {UseBackupTransferOptions<TPayload>} options - 选项
 * @returns {object} Hook 返回值
 * @property {React.RefObject<HTMLInputElement>} importInputRef - 文件输入引用
 * @property {boolean} isDataExporting - 是否正在导出
 * @property {boolean} isDataImporting - 是否正在导入
 * @property {() => Promise<void>} handleExportData - 导出数据
 * @property {() => void} handleImportData - 触发导入（打开文件选择）
 * @property {(e: React.ChangeEvent<HTMLInputElement>) => Promise<void>} handleImportFileChange - 处理导入文件
 */
export function useBackupTransfer<TPayload = unknown>({
  exporter,
  exportFileName,
  showAlert,
  onImportSuccess,
  messages,
}: UseBackupTransferOptions<TPayload>) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [isDataExporting, setIsDataExporting] = useState(false);
  const [isDataImporting, setIsDataImporting] = useState(false);
  const resolvedMessages = resolveMessages(messages);

  const handleExportData = async () => {
    if (isDataExporting) return;

    setIsDataExporting(true);
    try {
      const payload = await exporter();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(timestamp);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showAlert(resolvedMessages.exportSuccess, { type: 'success' });
    } catch (error) {
      console.error('Export failed:', error);
      showAlert(resolvedMessages.exportError(error), { type: 'error' });
    } finally {
      setIsDataExporting(false);
    }
  };

  const handleImportData = () => {
    if (isDataImporting) return;
    importInputRef.current?.click();
  };

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!file.name.endsWith('.json')) {
      showAlert(resolvedMessages.invalidFileType, { type: 'warning' });
      return;
    }

    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const projectCount = payload?.stores?.seriesProjects?.length || payload?.stores?.projects?.length || 0;
      const assetCount = payload?.stores?.assetLibrary?.length || 0;
      const confirmMessage = resolvedMessages.importConfirm(projectCount, assetCount);

      showAlert(confirmMessage, {
        type: 'warning',
        showCancel: true,
        onConfirm: async () => {
          try {
            setIsDataImporting(true);
            const result = await importIndexedDBData(payload, { mode: 'merge' });
            await onImportSuccess?.(result);
            showAlert(resolvedMessages.importSuccess(result), { type: 'success' });
          } catch (error) {
            console.error('Import failed:', error);
            showAlert(resolvedMessages.importError(error), { type: 'error' });
          } finally {
            setIsDataImporting(false);
          }
        },
      });
    } catch (error) {
      console.error('Import failed:', error);
      showAlert(resolvedMessages.importError(error), { type: 'error' });
    }
  };

  return {
    importInputRef,
    isDataExporting,
    isDataImporting,
    handleExportData,
    handleImportData,
    handleImportFileChange,
  };
}
