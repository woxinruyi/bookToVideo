import { RenderLog } from '../types';

/**
 * @fileoverview 渲染日志服务 - API调用追踪与成本记录
 * @module services/renderLogService
 * @author AI Director Team
 * 
 * @description
 * 管理AI API调用的日志记录，用于：
 * 1. 追踪生成历史 - 记录每次API调用的详情
 * 2. 成本统计 - 记录Token使用量和调用时长
 * 3. 调试分析 - 记录成功/失败状态和错误信息
 * 4. 性能监控 - 追踪API响应时间
 * 
 * @architecture
 * 采用回调模式解耦：
 * - 服务层通过 setLogCallback 注册回调
 * - 业务代码调用 addRenderLog 创建日志
 * - 回调将日志写入项目状态持久化
 * 
 * @example
 * ```typescript
 * // 注册回调
 * setLogCallback((log) => {
 *   project.renderLogs.push(log);
 * });
 * 
 * // 直接记录日志
 * addRenderLog({
 *   type: 'keyframe',
 *   resourceId: 'shot-001',
 *   resourceName: 'Shot 1',
 *   status: 'success',
 *   model: 'gpt-5.2',
 *   duration: 3000
 * });
 * 
 * // 使用包装器自动记录
 * const result = await withLogging(
 *   () => generateImage(prompt),
 *   { type: 'keyframe', resourceId: 'img-001', resourceName: 'Image', model: 'dall-e-3' }
 * );
 * ```
 */

/** 日志创建回调类型 - 用于将日志保存到项目状态 */
type LogCallback = (log: RenderLog) => void;

/** 日志回调实例 */
let logCallback: LogCallback | null = null;

/**
 * 设置日志回调函数
 * 
 * 注册回调函数，当新日志创建时会被调用。
 * 回调函数应将日志保存到项目状态中。
 * 
 * @param {LogCallback} callback - 日志回调函数
 */
export const setLogCallback = (callback: LogCallback) => {
  logCallback = callback;
};

/**
 * 清除日志回调
 * 
 * 注销已注册的日志回调函数。
 */
export const clearLogCallback = () => {
  logCallback = null;
};

/**
 * 添加渲染日志条目
 * 
 * 记录一次API调用的完整元数据。
 * 
 * @param {Omit<RenderLog, 'id' | 'timestamp'>} log - 日志数据（不含ID和时间戳）
 */
export const addRenderLog = (log: Omit<RenderLog, 'id' | 'timestamp'>): void => {
  const fullLog: RenderLog = {
    ...log,
    id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    timestamp: Date.now()
  };

  if (logCallback) {
    logCallback(fullLog);
  } else {
    console.warn('[RenderLog] No callback set - log not saved:', fullLog);
  }
};

/**
 * 包装API操作为自动日志记录
 * 
 * 捕获API调用的执行时间、成功/失败状态和错误信息。
 * 
 * @template T - 操作返回值类型
 * @param {() => Promise<T>} operation - 异步操作函数
 * @param {Object} logInfo - 日志信息
 * @param {RenderLog['type']} logInfo.type - 资源类型
 * @param {string} logInfo.resourceId - 资源ID
 * @param {string} logInfo.resourceName - 资源名称
 * @param {string} logInfo.model - 使用的AI模型
 * @param {string} [logInfo.prompt] - 提示词（可选）
 * @returns {Promise<T>} 操作结果
 * @throws {Error} 操作失败时抛出，错误已被记录
 */
export const withLogging = async <T>(
  operation: () => Promise<T>,
  logInfo: {
    type: RenderLog['type'];
    resourceId: string;
    resourceName: string;
    model: string;
    prompt?: string;
  }
): Promise<T> => {
  const startTime = Date.now();
  
  try {
    const result = await operation();
    const duration = Date.now() - startTime;
    
    addRenderLog({
      ...logInfo,
      status: 'success',
      duration
    });
    
    return result;
  } catch (error: any) {
    const duration = Date.now() - startTime;
    
    addRenderLog({
      ...logInfo,
      status: 'failed',
      error: error.message || String(error),
      duration
    });
    
    throw error;
  }
};

/**
 * 添加带Token信息的渲染日志
 * 
 * 当API响应包含Token使用量时使用此函数记录。
 * 
 * @param {Omit<RenderLog, 'id' | 'timestamp'> & {inputTokens?: number; outputTokens?: number; totalTokens?: number}} logInfo - 日志数据
 */
export const addRenderLogWithTokens = (
  logInfo: Omit<RenderLog, 'id' | 'timestamp'> & {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }
): void => {
  addRenderLog(logInfo);
};
