/**
 * @fileoverview AI API 核心服务 - 模型调用与数据处理
 * @module services/ai/apiCore
 * @author AI Director Team
 * 
 * @description
 * 提供 AI 服务的核心能力：
 * 1. API Key 管理与路由
 * 2. 指数退避重试机制
 * 3. 聊天完成 API (同步/流式)
 * 4. JSON 响应解析与修复
 * 5. 媒体转换辅助 (视频转 base64, 图片缩放)
 * 6. 视频模型参数解析
 * 
 * @flow
 * 
 * AI 请求处理流程:
 * ```
 * chatCompletion(prompt, model)
 *     ├── checkApiKey(type, modelId)
 *     │   ├── resolveModel(type, modelId)    - 从注册表解析模型
 *     │   ├── 获取模型级/全局/运行时 API Key
 *     │   └── 返回有效 API Key
 *     ├── getApiBase(type, modelId)            - 获取 API 基础 URL
 *     ├── resolveRequestModel(type, modelId) - 获取请求模型名称
 *     └── retryOperation(request, 3)          - 最多重试3次
 *         ├── 发送 fetch 请求
 *         ├── 检测可重试错误 (429, 5xx, 超时等)
 *         └── 指数退避等待 (2s, 4s, 8s)
 * ```
 * 
 * JSON 响应解析流程:
 * ```
 * parseJsonWithRecovery(raw)
 *     ├── stripThinkTags()          - 去除 <think> 标签
 *     ├── stripMarkdownJsonFences() - 去除 markdown 代码块
 *     ├── extractBalancedJsonBlock() - 提取平衡 JSON 块
 *     ├── repairCommonJsonIssues()  - 修复常见问题
 *     │   ├── 中文引号替换为英文
 *     │   ├── 单引号转双引号
 *     │   └── 去除尾随逗号
 *     └── 尝试解析多个候选
 * ```
 * 
 * @dependencies
 * - modelRegistry: 模型注册管理
 * - mediaFetchService: 媒体获取 (CORS 代理)
 * - modelIdUtils: 模型 ID 标准化
 * 
 * @external
 * - OpenAI API: 聊天完成端点 /v1/chat/completions
 * - 豆包/Volcengine: 专用 API Key 要求
 */

import { AspectRatio } from "../../types";
import {
  getGlobalApiKey as getRegistryApiKey,
  setGlobalApiKey as setRegistryApiKey,
  getApiBaseUrlForModel,
  getApiKeyForModel,
  getProviderById,
  getModelById,
  getModels,
  getActiveModel,
  getActiveChatModel,
  getActiveVideoModel,
  getActiveImageModel,
  getActiveAudioModel,
} from '../modelRegistry';
import { fetchMediaWithCorsFallback } from '../mediaFetchService';
import { DEFAULT_CHAT_VERIFY_MODEL, normalizeChatModelId } from '../modelIdUtils';

// ============================================
// 脚本进度回调管理
// ============================================

/** 脚本日志回调函数类型 */
type ScriptLogCallback = (message: string) => void;

/** 当前脚本日志回调实例 */
let scriptLogCallback: ScriptLogCallback | null = null;

/**
 * 设置脚本日志回调
 * @param {ScriptLogCallback} callback - 回调函数
 */
export const setScriptLogCallback = (callback: ScriptLogCallback) => {
  scriptLogCallback = callback;
};

/**
 * 清除脚本日志回调
 */
export const clearScriptLogCallback = () => {
  scriptLogCallback = null;
};

/**
 * 记录脚本进度
 * @param {string} message - 日志消息
 */
export const logScriptProgress = (message: string) => {
  if (scriptLogCallback) {
    scriptLogCallback(message);
  }
};

// ============================================
// API Key 管理
// ============================================

/** API Key 错误类 */
export class ApiKeyError extends Error {
  /**
   * @param {string} message - 错误消息
   */
  constructor(message: string) {
    super(message);
    this.name = 'ApiKeyError';
  }
}

/** 运行时 API Key 回退 (向后兼容) */
let runtimeApiKey: string = process.env.API_KEY || '';

/**
 * 设置全局 API Key
 * 
 * 同时更新运行时和模型注册表。
 * 
 * @param {string} key - API Key
 */
export const setGlobalApiKey = (key: string) => {
  runtimeApiKey = key;
  setRegistryApiKey(key);
};

/** 默认 API 基础 URL 回退 */
const DEFAULT_API_BASE = 'https://aiyiwei.vip';

/**
 * 解析模型
 * 
 * 根据类型和可选模型 ID 从注册表解析模型配置。
 * 
 * @param {'chat' | 'image' | 'video' | 'audio'} type - 模型类型
 * @param {string} [modelId] - 可选模型 ID
 * @returns {Model | undefined} 模型配置对象
 */
export const resolveModel = (type: 'chat' | 'image' | 'video' | 'audio', modelId?: string) => {
  if (modelId) {
    const normalizedModelId = modelId.toLowerCase();
    const compatModelId = type === 'chat' ? (normalizeChatModelId(modelId) || modelId) : modelId;
    // Keep alias compatibility for model registry lookup.
    const lookupId = normalizedModelId === 'veo_3_1-fast-4k' ? 'veo_3_1-fast' : compatModelId;
    const model = getModelById(lookupId);
    if (model && model.type === type) return model;

    const candidates = getModels(type).filter(m => m.apiModel === lookupId);
    if (candidates.length === 1) return candidates[0];
  }

  return getActiveModel(type);
};

/**
 * 解析请求体中的模型名称
 * 
 * 保持 4K 视频模型的显式命名。
 * 
 * @param {'chat' | 'image' | 'video' | 'audio'} type - 模型类型
 * @param {string} [modelId] - 可选模型 ID
 * @returns {string} 请求模型名称
 */
export const resolveRequestModel = (type: 'chat' | 'image' | 'video' | 'audio', modelId?: string): string => {
  // Preserve explicit 4k request model naming.
  if (modelId && modelId.toLowerCase() === 'veo_3_1-fast-4k') {
    return modelId;
  }

  const compatModelId = type === 'chat' ? normalizeChatModelId(modelId) : modelId;
  const resolved = resolveModel(type, compatModelId);
  return resolved?.apiModel || resolved?.id || compatModelId || '';
};

/**
 * 获取 API Key
 * 
 * 优先级：
 * 1. 模型级 Key (如果配置了)
 * 2. 注册表全局 Key
 * 3. 运行时回退 Key
 * 
 * 特殊处理：豆包/Volcengine 模型需要专用 Key。
 * 
 * @param {'chat' | 'image' | 'video' | 'audio'} [type='chat'] - 模型类型
 * @param {string} [modelId] - 可选模型 ID
 * @returns {string} API Key
 * @throws {ApiKeyError} 未配置 Key 时抛出
 */
export const checkApiKey = (type: 'chat' | 'image' | 'video' | 'audio' = 'chat', modelId?: string): string => {
  const resolvedModel = resolveModel(type, modelId);
  console.log('[checkApiKey] type/model/resolved:', type, modelId, resolvedModel?.id, resolvedModel?.providerId);

  if (resolvedModel) {
    const provider = getProviderById(resolvedModel.providerId);
    const isVolcengineProvider =
      resolvedModel.providerId === 'volcengine' ||
      !!provider?.baseUrl?.toLowerCase().includes('volces.com');

    if (isVolcengineProvider) {
      const dedicatedKey = resolvedModel.apiKey || provider?.apiKey;
      if (dedicatedKey) return dedicatedKey;
      throw new ApiKeyError('Volcengine models require a dedicated API key at model/provider level.');
    }

    const modelApiKey = getApiKeyForModel(resolvedModel.id);
    if (modelApiKey) return modelApiKey;
  }

  const registryKey = getRegistryApiKey();
  if (registryKey) return registryKey;

  if (!runtimeApiKey) {
    throw new ApiKeyError('API Key is missing. Please configure it in model settings.');
  }

  return runtimeApiKey;
};

/**
 * 获取 API 基础 URL
 * 
 * @param {'chat' | 'image' | 'video' | 'audio'} [type='chat'] - 模型类型
 * @param {string} [modelId] - 可选模型 ID
 * @returns {string} API 基础 URL
 */
export const getApiBase = (type: 'chat' | 'image' | 'video' | 'audio' = 'chat', modelId?: string): string => {
  try {
    const resolvedModel = resolveModel(type, modelId);
    if (resolvedModel) {
      return getApiBaseUrlForModel(resolvedModel.id);
    }
    return DEFAULT_API_BASE;
  } catch {
    return DEFAULT_API_BASE;
  }
};

/**
 * 获取活跃聊天模型名称 (用于日志/默认行为)
 * @returns {string} 模型名称，默认 'gpt-5.2'
 */
export const getActiveChatModelName = (): string => {
  try {
    const model = getActiveChatModel();
    return model?.apiModel || model?.id || 'gpt-5.2';
  } catch {
    return 'gpt-5.2';
  }
};

// Re-export helpers from modelRegistry
export { getActiveModel, getActiveChatModel, getActiveVideoModel, getActiveImageModel, getActiveAudioModel };

// ============================================
// 通用辅助函数
// ============================================

/**
 * 带指数退避的重试操作
 * 
 * 可重试错误包括：429 (速率限制)、5xx 服务器错误、网络超时等。
 * 等待时间：baseDelay * 2^retryCount
 * 
 * @template T - 返回值类型
 * @param {() => Promise<T>} operation - 要执行的操作
 * @param {number} [maxRetries=3] - 最大重试次数
 * @param {number} [baseDelay=2000] - 基础延迟(毫秒)
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<T>} 操作结果
 * @throws {Error} 重试耗尽或中止时抛出
 */
export const retryOperation = async <T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 2000,
  abortSignal?: AbortSignal
): Promise<T> => {
  let lastError: any;

  const isAbortError = (error: any): boolean =>
    error?.name === 'AbortError' ||
    error?.message?.includes('Request cancelled') ||
    error?.message?.includes('请求已取消') ||
    error?.message?.includes('aborted');

  for (let i = 0; i < maxRetries; i += 1) {
    if (abortSignal?.aborted) {
      throw new Error('Request cancelled');
    }

    try {
      return await operation();
    } catch (e: any) {
      lastError = e;

      if (isAbortError(e) || abortSignal?.aborted) {
        throw new Error('Request cancelled');
      }

      const isRetryableError =
        e.status === 429 ||
        e.code === 429 ||
        e.status === 504 ||
        e.message?.includes('429') ||
        e.message?.includes('quota') ||
        e.message?.includes('RESOURCE_EXHAUSTED') ||
        e.message?.includes('timed out') ||
        e.message?.includes('timeout') ||
        e.message?.includes('超时') ||
        e.message?.includes('Gateway Timeout') ||
        e.message?.includes('504') ||
        e.message?.includes('ECONNRESET') ||
        e.message?.includes('ETIMEDOUT') ||
        e.message?.includes('network') ||
        e.message?.includes('openai_error') ||
        e.status >= 500;

      if (isRetryableError && i < maxRetries - 1) {
        const delay = baseDelay * Math.pow(2, i);
        console.warn(`Request failed, retrying (${i + 1}/${maxRetries}) in ${delay}ms`, e.message);

        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            if (abortSignal) {
              abortSignal.removeEventListener('abort', handleAbort);
            }
            resolve();
          }, delay);

          const handleAbort = () => {
            clearTimeout(timer);
            abortSignal?.removeEventListener('abort', handleAbort);
            reject(new Error('Request cancelled'));
          };

          if (abortSignal) {
            abortSignal.addEventListener('abort', handleAbort);
          }
        });

        continue;
      }

      throw e;
    }
  }

  throw lastError;
};

// ============================================
// JSON 解析与修复
// ============================================

/** JSON 输出护栏提示词常量 */
const JSON_OUTPUT_GUARDRAILS = `

STRICT JSON OUTPUT RULES:
- Return exactly one valid JSON object or array, and nothing else.
- Do not wrap the JSON in markdown code fences.
- Do not output explanations, comments, <think> tags, or extra prose.
- Use double quotes for every key and every string value.
- Do not use trailing commas.
`.trim();

/**
 * 去除  标签
 * 
 * 从原始文本中移除  标签。
 * 
 * @param {string} text - 原始文本
 * @returns {string} 清理后的文本
 */
const stripThinkTags = (text: string): string =>
  String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/**
 * 去除 Markdown JSON 代码围栏
 * 
 * 从原始文本中移除 Markdown JSON 代码围栏。
 * 
 * @param {string} text - 原始文本
 * @returns {string} 清理后的文本
 */
const stripMarkdownJsonFences = (text: string): string => {
  let cleaned = String(text || '').trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch) {
    cleaned = fencedMatch[1];
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '');
    cleaned = cleaned.replace(/```\s*$/i, '');
  }
  return cleaned.trim();
};

/**
 * 检测文本是否看起来像 JSON
 * @param {string} text - 待检测文本
 * @returns {boolean} 是否像 JSON
 */
const looksLikeJson = (text: string): boolean => {
  const trimmed = String(text || '').trim();
  return (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  );
};

/**
 * 提取平衡的 JSON 块
 * 
 * 处理嵌套结构，考虑引号内的字符。
 * 
 * @param {string} text - 原始文本
 * @returns {string | null} 提取的 JSON 块，失败时返回 null
 */
const extractBalancedJsonBlock = (text: string): string | null => {
  const input = String(text || '');
  let startIndex = -1;
  const stack: string[] = [];
  let quoteChar: '"' | "'" | null = null;
  let escaped = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    if (quoteChar) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (char === quoteChar) {
        quoteChar = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quoteChar = char;
      continue;
    }

    if (char === '{' || char === '[') {
      if (stack.length === 0) {
        startIndex = index;
      }
      stack.push(char);
      continue;
    }

    if (char === '}' || char === ']') {
      if (stack.length === 0) continue;
      const expected = char === '}' ? '{' : '[';
      if (stack[stack.length - 1] !== expected) continue;
      stack.pop();
      if (stack.length === 0 && startIndex >= 0) {
        return input.slice(startIndex, index + 1).trim();
      }
    }
  }

  return null;
};

/**
 * 修复常见 JSON 问题
 * 
 * 处理：
 * - 中文引号替换
 * - BOM 字符去除
 * - 注释去除
 * - 单引号转双引号
 * - 尾随逗号去除
 * 
 * @param {string} text - 原始 JSON 文本
 * @returns {string} 修复后的文本
 */
const repairCommonJsonIssues = (text: string): string => {
  let fixed = stripMarkdownJsonFences(stripThinkTags(String(text || '')))
    .replace(/^\uFEFF/, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

  fixed = fixed.replace(/\/\/.*?$/gm, '');
  fixed = fixed.replace(/\/\*[\s\S]*?\*\//g, '');
  fixed = fixed.replace(/([{,]\s*)'([^'\\]*(?:\\.[^'\\]*)*)'(\s*:)/g, '$1"$2"$3');
  fixed = fixed.replace(/([{,]\s*)([A-Za-z_\u4e00-\u9fa5][A-Za-z0-9_\-\u4e00-\u9fa5]*)(\s*:)/g, '$1"$2"$3');
  fixed = fixed.replace(/:\s*'([^'\\]*(?:\\.[^'\\]*)*)'/g, ': "$1"');
  fixed = fixed.replace(/,\s*([}\]])/g, '$1');

  return fixed.trim();
};

/**
 * 构建 JSON 解析候选列表
 * @param {string} raw - 原始响应文本
 * @returns {string[]} 候选文本列表
 */
const buildJsonParseCandidates = (raw: string): string[] => {
  const cleaned = stripMarkdownJsonFences(stripThinkTags(raw));
  const extracted = extractBalancedJsonBlock(cleaned) || extractBalancedJsonBlock(raw);
  const candidates = [
    cleaned,
    extracted || '',
    repairCommonJsonIssues(cleaned),
    extracted ? repairCommonJsonIssues(extracted) : '',
  ];

  return candidates.filter((candidate, index) => {
    const trimmed = candidate.trim();
    return trimmed.length > 0 && candidates.findIndex(item => item.trim() === trimmed) === index;
  });
};

/**
 * 解析嵌套 JSON 字符串
 * 
 * 处理模型返回的嵌套 JSON 字符串情况。
 * 
 * @param {unknown} value - 待解析值
 * @returns {unknown} 解析后的值
 */
const parseNestedJsonString = (value: unknown): unknown => {
  let current = value;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (typeof current !== 'string') {
      return current;
    }
    const next = repairCommonJsonIssues(current);
    if (!looksLikeJson(next)) {
      return current;
    }
    current = JSON.parse(next);
  }
  return current;
};

/**
 * 带恢复的 JSON 解析
 * 
 * 尝试多种候选解析方式，支持容错解析 AI 返回的 JSON。
 * 
 * @template T - 期望的返回类型
 * @param {string} raw - 原始响应文本
 * @param {T} [defaultValue] - 解析失败时的默认值
 * @returns {T} 解析后的 JSON 对象
 * @throws {Error} 无默认值且解析失败时抛出
 */
export const parseJsonWithRecovery = <T = any>(raw: string, defaultValue?: T): T => {
  const candidates = buildJsonParseCandidates(raw);

  for (const candidate of candidates) {
    try {
      return parseNestedJsonString(JSON.parse(candidate)) as T;
    } catch {
      // Continue trying more tolerant candidates.
    }
  }

  if (defaultValue !== undefined) {
    return defaultValue;
  }

  throw new Error('Failed to parse JSON response');
};

/**
 * 清理 JSON 字符串
 * 
 * 去除 markdown 代码块围栏并提取 JSON 主体。
 * 
 * @param {string} str - 原始字符串
 * @returns {string} 清理后的 JSON 字符串
 */
export const cleanJsonString = (str: string): string => {
  if (!str) return '{}';

  const cleaned = stripMarkdownJsonFences(stripThinkTags(str));
  const extracted = extractBalancedJsonBlock(cleaned);
  return (extracted || cleaned).trim();
};

/**
 * 检测模型是否支持原生 JSON Object 响应格式
 * 
 * Claude 和 Gemini 不支持原生 JSON 格式参数。
 * 
 * @param {string} modelId - 模型 ID
 * @returns {boolean} 是否支持
 */
export const supportsNativeJsonObjectResponseFormat = (modelId: string): boolean => {
  const model = String(modelId || '').toLowerCase();
  return !(/claude|gemini/.test(model));
};

/**
 * 检测是否为 JSON 响应格式不支持错误
 * @param {unknown} error - 错误对象
 * @returns {boolean} 是否为 JSON 格式不支持错误
 */
const isJsonResponseFormatUnsupportedError = (error: unknown): boolean => {
  const message = String((error as any)?.message || error || '').toLowerCase();
  return (
    message.includes('response_format') ||
    message.includes('json_object') ||
    message.includes('unsupported') ||
    message.includes('not support') ||
    message.includes('invalid parameter') ||
    message.includes('invalid param')
  );
};

/**
 * 添加 JSON 输出护栏到提示词
 * @param {string} prompt - 原始提示词
 * @returns {string} 添加护栏后的提示词
 */
const withJsonOutputGuardrails = (prompt: string): string => {
  const normalizedPrompt = String(prompt || '').trim();
  if (normalizedPrompt.includes('STRICT JSON OUTPUT RULES')) {
    return normalizedPrompt;
  }
  return `${normalizedPrompt}\n\n${JSON_OUTPUT_GUARDRAILS}`.trim();
};

/**
 * 解析 HTTP 错误响应
 * 
 * 从 Response 中提取错误信息并转换为带 status 字段的 Error。
 * 
 * @param {Response} response - fetch Response 对象
 * @returns {Promise<Error>} 带 status 的错误对象
 */
export const parseHttpError = async (response: Response): Promise<Error> => {
  const httpStatus = response.status;
  let errorMessage = `HTTP error: ${httpStatus}`;

  try {
    const errorData = await response.json();
    errorMessage = errorData.error?.message || errorMessage;
  } catch {
    try {
      const errorText = await response.text();
      if (errorText) errorMessage = errorText;
    } catch {
      // ignore
    }
  }

  const err: any = new Error(errorMessage);
  err.status = httpStatus;
  return err;
};

// ============================================
// 聊天完成 API
// ============================================

/**
 * 非流式聊天完成
 * 
 * 发送单轮对话请求，返回完整响应。
 * 支持 JSON 格式响应请求，自动处理不支持原生 JSON 格式的模型。
 * 
 * @param {string} prompt - 用户提示词
 * @param {string} [model='gpt-5.2'] - 模型 ID
 * @param {number} [temperature=0.7] - 温度参数
 * @param {number} [maxTokens=8192] - 最大 Token 数
 * @param {'json_object'} [responseFormat] - 响应格式
 * @param {number} [timeout=600000] - 超时时间(毫秒)
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<string>} 模型响应文本
 * @throws {Error} 请求失败或超时
 * 
 * @example
 * ```ts
 * const response = await chatCompletion('Hello', 'gpt-5.2');
 * const json = await chatCompletion('Return JSON', 'gpt-5.2', 0.7, 4096, 'json_object');
 * ```
 */
export const chatCompletion = async (
  prompt: string,
  model: string = 'gpt-5.2',
  temperature: number = 0.7,
  maxTokens: number = 8192,
  responseFormat?: 'json_object',
  timeout: number = 600000,
  abortSignal?: AbortSignal
): Promise<string> => {
  const apiKey = checkApiKey('chat', model);
  const requestModel = resolveRequestModel('chat', model);
  const wantsJson = responseFormat === 'json_object';
  const canUseNativeJsonObject = wantsJson && supportsNativeJsonObjectResponseFormat(requestModel);
  const effectivePrompt = wantsJson && !canUseNativeJsonObject
    ? withJsonOutputGuardrails(prompt)
    : prompt;

  const requestBody: any = {
    model: requestModel,
    messages: [{ role: 'user', content: effectivePrompt }],
    temperature,
  };

  if (Number.isFinite(maxTokens) && maxTokens > 0) {
    requestBody.max_tokens = maxTokens;
  }

  if (canUseNativeJsonObject) {
    requestBody.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const handleExternalAbort = () => controller.abort();

  if (abortSignal) {
    if (abortSignal.aborted) {
      controller.abort();
    } else {
      abortSignal.addEventListener('abort', handleExternalAbort);
    }
  }

  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const apiBase = getApiBase('chat', model);
    const resolved = resolveModel('chat', model);
    const endpoint = resolved?.endpoint || '/v1/chat/completions';

    const executeRequest = async (body: any): Promise<Response> => {
      const response = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw await parseHttpError(response);
      }

      return response;
    };

    let response: Response;
    try {
      response = await executeRequest(requestBody);
    } catch (error) {
      if (wantsJson && canUseNativeJsonObject && isJsonResponseFormatUnsupportedError(error)) {
        delete requestBody.response_format;
        requestBody.messages = [{ role: 'user', content: withJsonOutputGuardrails(prompt) }];
        response = await executeRequest(requestBody);
      } else {
        throw error;
      }
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    if (wantsJson) {
      return cleanJsonString(content);
    }
    return content;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      if (abortSignal?.aborted) {
        throw new Error('Request cancelled');
      }
      throw new Error(`Request timed out (${timeout}ms)`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (abortSignal) {
      abortSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
};

/**
 * 流式聊天完成 (SSE)
 * 
 * 发送流式对话请求，通过回调接收增量内容。
 * 支持自动降级处理 JSON 格式不支持的情况。
 * 
 * @param {string} prompt - 用户提示词
 * @param {string} [model='gpt-5.2'] - 模型 ID
 * @param {number} [temperature=0.7] - 温度参数
 * @param {'json_object'} [responseFormat] - 响应格式
 * @param {number} [timeout=600000] - 超时时间(毫秒)
 * @param {(delta: string) => void} [onDelta] - 增量内容回调
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<string>} 完整响应文本
 * @throws {Error} 请求失败或超时
 */
export const chatCompletionStream = async (
  prompt: string,
  model: string = 'gpt-5.2',
  temperature: number = 0.7,
  responseFormat: 'json_object' | undefined,
  timeout: number = 600000,
  onDelta?: (delta: string) => void,
  abortSignal?: AbortSignal
): Promise<string> => {
  const apiKey = checkApiKey('chat', model);
  const requestModel = resolveRequestModel('chat', model);
  const wantsJson = responseFormat === 'json_object';
  const canUseNativeJsonObject = wantsJson && supportsNativeJsonObjectResponseFormat(requestModel);
  const effectivePrompt = wantsJson && !canUseNativeJsonObject
    ? withJsonOutputGuardrails(prompt)
    : prompt;

  const requestBody: any = {
    model: requestModel,
    messages: [{ role: 'user', content: effectivePrompt }],
    temperature,
    stream: true,
  };

  if (canUseNativeJsonObject) {
    requestBody.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const handleExternalAbort = () => controller.abort();

  if (abortSignal) {
    if (abortSignal.aborted) {
      controller.abort();
    } else {
      abortSignal.addEventListener('abort', handleExternalAbort);
    }
  }

  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const apiBase = getApiBase('chat', model);
    const resolved = resolveModel('chat', model);
    const endpoint = resolved?.endpoint || '/v1/chat/completions';

    const executeRequest = async (body: any): Promise<Response> => {
      const response = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw await parseHttpError(response);
      }

      return response;
    };

    let response: Response;
    try {
      response = await executeRequest(requestBody);
    } catch (error) {
      if (wantsJson && canUseNativeJsonObject && isJsonResponseFormatUnsupportedError(error)) {
        delete requestBody.response_format;
        requestBody.messages = [{ role: 'user', content: withJsonOutputGuardrails(prompt) }];
        response = await executeRequest(requestBody);
      } else {
        throw error;
      }
    }

    if (!response.body) {
      throw new Error('Response body is empty; cannot process stream response.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let boundaryIndex = buffer.indexOf('\n\n');
      while (boundaryIndex !== -1) {
        const chunk = buffer.slice(0, boundaryIndex).trim();
        buffer = buffer.slice(boundaryIndex + 2);

        if (chunk) {
          const lines = chunk.split('\n');
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const dataStr = line.replace(/^data:\s*/, '');

            if (dataStr === '[DONE]') {
              clearTimeout(timeoutId);
              if (wantsJson) {
                return cleanJsonString(fullText);
              }
              return fullText;
            }

            try {
              const payload = JSON.parse(dataStr);
              const delta = payload?.choices?.[0]?.delta?.content || payload?.choices?.[0]?.message?.content || '';
              if (delta) {
                fullText += delta;
                onDelta?.(delta);
              }
            } catch {
              // Ignore malformed SSE JSON line.
            }
          }
        }

        boundaryIndex = buffer.indexOf('\n\n');
      }
    }

    clearTimeout(timeoutId);
    if (wantsJson) {
      return cleanJsonString(fullText);
    }
    return fullText;
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      if (abortSignal?.aborted) {
        throw new Error('Request cancelled');
      }
      throw new Error(`Request timed out (${timeout}ms)`);
    }
    throw error;
  } finally {
    if (abortSignal) {
      abortSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
};

// ============================================
// API Key 验证
// ============================================

/**
 * 验证 API Key 是否有效
 * 
 * 通过发送简短对话请求验证 Key 的可用性。
 * 
 * @param {string} key - 要验证的 API Key
 * @returns {Promise<{success: boolean; message: string}>} 验证结果
 */
export const verifyApiKey = async (key: string): Promise<{ success: boolean; message: string }> => {
  try {
    const apiBase = getApiBase('chat');
    const response = await fetch(`${apiBase}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: DEFAULT_CHAT_VERIFY_MODEL,
        messages: [{ role: 'user', content: 'Return 1 only.' }],
        temperature: 0.1,
        max_tokens: 5,
      }),
    });

    if (!response.ok) {
      let errorMessage = `Verification failed: ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error?.message || errorMessage;
      } catch {
        // ignore
      }
      return { success: false, message: errorMessage };
    }

    const data = await response.json();
    if (data.choices?.[0]?.message?.content !== undefined) {
      return { success: true, message: 'API Key 验证成功' };
    }

    return { success: false, message: '返回格式异常' };
  } catch (error: any) {
    return { success: false, message: error.message || '网络错误' };
  }
};

// ============================================
// 媒体转换辅助
// ============================================

/**
 * 将远程视频 URL 转换为 Base64 Data URL
 * 
 * 支持 CORS 代理回退。
 * 
 * @param {string} url - 视频 URL
 * @returns {Promise<string>} Base64 Data URL
 * @throws {Error} 获取或转换失败时抛出
 */
export const convertVideoUrlToBase64 = async (url: string): Promise<string> => {
  try {
    const response = await fetchMediaWithCorsFallback(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch video: HTTP ${response.status}`);
    }

    const blob = await response.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        resolve(base64String);
      };
      reader.onerror = () => {
        reject(new Error('Failed to convert video to base64'));
      };
      reader.readAsDataURL(blob);
    });
  } catch (error: any) {
    console.error('convertVideoUrlToBase64 failed:', error);
    throw new Error(`Failed to convert video to base64: ${error.message}`);
  }
};

/**
 * 调整图片尺寸
 * 
 * 使用 cover 策略将图片缩放到目标尺寸。
 * 返回不带 data URI 前缀的纯 base64。
 * 
 * @param {string} base64Data - 原始 base64 图片数据
 * @param {number} targetWidth - 目标宽度
 * @param {number} targetHeight - 目标高度
 * @returns {Promise<string>} 缩放后的 base64 数据
 */
export const resizeImageToSize = async (base64Data: string, targetWidth: number, targetHeight: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to create canvas context'));
        return;
      }

      const scale = Math.max(targetWidth / img.width, targetHeight / img.height);
      const scaledWidth = img.width * scale;
      const scaledHeight = img.height * scale;
      const offsetX = (targetWidth - scaledWidth) / 2;
      const offsetY = (targetHeight - scaledHeight) / 2;

      ctx.drawImage(img, offsetX, offsetY, scaledWidth, scaledHeight);

      const result = canvas
        .toDataURL('image/png')
        .replace(/^data:image\/png;base64,/, '');
      resolve(result);
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = `data:image/png;base64,${base64Data}`;
  });
};

// ============================================
// 视频模型辅助
// ============================================

/**
 * 获取 Veo 模型名称
 * 
 * 根据是否有参考图片和长宽比返回正确的模型名称。
 * 
 * @param {boolean} hasReferenceImage - 是否有参考图片
 * @param {AspectRatio} aspectRatio - 长宽比
 * @returns {string} Veo 模型名称
 */
export const getVeoModelName = (hasReferenceImage: boolean, aspectRatio: AspectRatio): string => {
  const orientation = aspectRatio === '9:16' ? 'portrait' : 'landscape';
  if (hasReferenceImage) {
    return `veo_3_1_i2v_s_fast_fl_${orientation}`;
  }
  return `veo_3_1_t2v_fast_${orientation}`;
};

/**
 * 获取 Sora 视频尺寸
 * 
 * 将长宽比映射为 Sora 支持的尺寸字符串。
 * 
 * @param {AspectRatio} aspectRatio - 长宽比
 * @returns {string} 尺寸字符串 (如 "1280x720")
 */
export const getSoraVideoSize = (aspectRatio: AspectRatio): string => {
  const sizeMap: Record<AspectRatio, string> = {
    '16:9': '1280x720',
    '9:16': '720x1280',
    '1:1': '720x720',
  };
  return sizeMap[aspectRatio];
};
