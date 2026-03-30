/**
 * @fileoverview 配音生成服务 - AI语音合成
 * @module services/ai/audioService
 * @author AI Director Team
 * 
 * @description
 * 提供AI配音/语音合成能力，支持：
 * 1. Chat Completions Audio - OpenAI风格的音频输出
 * 2. Speech API - /v1/audio/speech 端点
 * 
 * 配音模式：
 * - narration (旁白): 自然、克制、稳定的朗读风格
 * - dialogue (对白): 有情绪但不过度夸张的对话风格
 * 
 * @supportedFormats
 * - mp3 - MPEG格式，通用兼容
 * - wav - WAV格式，无损音质
 * - pcm - PCM原始音频
 * 
 * @dependencies
 * - apiCore: API核心工具
 * - types/model: AudioOutputFormat类型
 */

import { AudioOutputFormat } from '../../types/model';
import {
  retryOperation,
  checkApiKey,
  getApiBase,
  resolveModel,
  resolveRequestModel,
  parseHttpError,
} from './apiCore';

/** 配音模式类型 */
export type DubbingMode = 'narration' | 'dialogue';

/**
 * 配音生成选项
 */
export interface GenerateDubbingAudioOptions {
  /** 要配音的文本 */
  text: string;
  /** AI模型名称 */
  model?: string;
  /** 配音模式 */
  mode?: DubbingMode;
  /** 语言 */
  language?: string;
  /** 声音ID */
  voice?: string;
  /** 输出格式 */
  format?: AudioOutputFormat;
  /** 温度参数 (0-1) */
  temperature?: number;
  /** 超时时间 (毫秒) */
  timeoutMs?: number;
}

/**
 * 配音生成结果
 */
export interface GenerateDubbingAudioResult {
  /** 音频Data URL */
  audioDataUrl: string;
  /** 转录文本 */
  transcript: string;
  /** 实际使用的模型 */
  usedModel: string;
  /** 实际使用的声音 */
  usedVoice: string;
  /** 实际使用的格式 */
  usedFormat: AudioOutputFormat;
}

/** 默认音频模型 */
const DEFAULT_AUDIO_MODEL = 'gpt-audio-1.5';

/** 默认超时时间 (3分钟) */
const DEFAULT_TIMEOUT_MS = 180000;

/**
 * 获取音频MIME类型
 * 
 * @param {AudioOutputFormat} format - 音频格式
 * @returns {string} MIME类型
 */
const getMimeType = (format: AudioOutputFormat): string => {
  if (format === 'mp3') return 'audio/mpeg';
  return 'audio/wav';
};

/**
 * Blob转Data URL
 * 
 * @param {Blob} blob - Blob对象
 * @returns {Promise<string>} Data URL
 */
const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string) || '');
    reader.onerror = () => reject(new Error('配音结果读取失败'));
    reader.readAsDataURL(blob);
  });

/**
 * 构建配音提示词
 * 
 * 根据配音模式添加相应的风格指导。
 * 
 * @param {string} text - 原始文本
 * @param {DubbingMode} mode - 配音模式
 * @param {string} language - 语言
 * @returns {string} 完整的提示词
 */
const buildPromptText = (text: string, mode: DubbingMode, language: string): string => {
  const styleInstruction =
    mode === 'narration'
      ? `请使用自然、克制的${language}旁白语气朗读以下内容，保持节奏稳定，不要添加额外文本。`
      : `请使用有情绪但不过度夸张的${language}对白语气朗读以下内容，保持语义清晰，不要添加额外文本。`;
  return `${styleInstruction}\n\n${text}`;
};

/**
 * 从消息内容中提取文本
 * 
 * @param {any} content - 消息内容
 * @returns {string} 提取的文本
 */
const extractTextFromMessageContent = (content: any): string => {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => (typeof item?.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
};

/**
 * 调用Speech API端点
 * 
 * @param {string} apiBase - API基础URL
 * @param {string} endpoint - 端点路径
 * @param {string} apiKey - API密钥
 * @param {string} model - 模型名称
 * @param {string} promptText - 提示词文本
 * @param {string} voice - 声音ID
 * @param {AudioOutputFormat} format - 输出格式
 * @param {number} timeoutMs - 超时时间
 * @returns {Promise<string>} 音频Data URL
 */
const callSpeechEndpoint = async (
  apiBase: string,
  endpoint: string,
  apiKey: string,
  model: string,
  promptText: string,
  voice: string,
  format: AudioOutputFormat,
  timeoutMs: number
): Promise<string> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await retryOperation(async () => {
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          voice,
          input: promptText,
          response_format: format,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw await parseHttpError(res);
      }

      return res;
    });

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = await response.json();
      const base64Audio = payload?.audio || payload?.data || '';
      if (!base64Audio) {
        throw new Error('配音接口未返回音频数据');
      }
      return `data:${getMimeType(format)};base64,${base64Audio}`;
    }

    const audioBlob = await response.blob();
    return blobToDataUrl(audioBlob);
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(`配音请求超时 (${Math.floor(timeoutMs / 1000)} 秒)`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * 生成配音音频
 * 
 * 统一配音生成入口，支持两种模式：
 * 1. Speech API模式 (/v1/audio/speech)
 * 2. Chat Completions Audio模式
 * 
 * @param {GenerateDubbingAudioOptions} options - 配音选项
 * @param {string} options.text - 要配音的文本（必需）
 * @param {string} [options.model] - 模型名称，默认 'gpt-audio-1.5'
 * @param {DubbingMode} [options.mode='narration'] - 配音模式
 * @param {string} [options.language='中文'] - 语言
 * @param {string} [options.voice] - 声音ID，默认从模型配置获取
 * @param {AudioOutputFormat} [options.format] - 输出格式，默认从模型配置获取
 * @param {number} [options.temperature=0.6] - 温度参数
 * @param {number} [options.timeoutMs=180000] - 超时时间（毫秒）
 * @returns {Promise<GenerateDubbingAudioResult>} 配音结果
 * @throws {Error} 文本为空或生成失败时抛出
 * 
 * @example
 * ```typescript
 * const result = await generateDubbingAudio({
 *   text: '欢迎来到AI视频创作的世界',
 *   mode: 'narration',
 *   language: '中文',
 *   voice: 'alloy'
 * });
 * // result.audioDataUrl 包含音频数据
 * ```
 */
export const generateDubbingAudio = async (
  options: GenerateDubbingAudioOptions
): Promise<GenerateDubbingAudioResult> => {
  const rawText = String(options.text || '').trim();
  if (!rawText) {
    throw new Error('配音文本不能为空');
  }

  const requestedModel = options.model || DEFAULT_AUDIO_MODEL;
  const resolvedAudioModel = resolveModel('audio', requestedModel);
  const usedModel =
    resolveRequestModel('audio', requestedModel) ||
    resolvedAudioModel?.apiModel ||
    resolvedAudioModel?.id ||
    DEFAULT_AUDIO_MODEL;

  const params = (resolvedAudioModel?.params || {}) as any;
  const usedVoice = (options.voice || params.defaultVoice || 'alloy').trim() || 'alloy';
  const usedFormat = (options.format || params.outputFormat || 'wav') as AudioOutputFormat;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const mode = options.mode || 'narration';
  const language = options.language || '中文';
  const temperature = Number.isFinite(options.temperature) ? Number(options.temperature) : 0.6;
  const endpoint = resolvedAudioModel?.endpoint || '/v1/chat/completions';

  const apiKey = checkApiKey('audio', requestedModel);
  const apiBase = getApiBase('audio', requestedModel);
  const promptText = buildPromptText(rawText, mode, language);

  if (endpoint.includes('/audio/speech')) {
    const audioDataUrl = await callSpeechEndpoint(
      apiBase,
      endpoint,
      apiKey,
      usedModel,
      promptText,
      usedVoice,
      usedFormat,
      timeoutMs
    );

    return {
      audioDataUrl,
      transcript: rawText,
      usedModel,
      usedVoice,
      usedFormat,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await retryOperation(async () => {
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: usedModel,
          modalities: ['text', 'audio'],
          audio: {
            voice: usedVoice,
            format: usedFormat,
          },
          messages: [
            {
              role: 'user',
              content: promptText,
            },
          ],
          temperature,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw await parseHttpError(res);
      }
      return res;
    });

    const data = await response.json();
    const message = data?.choices?.[0]?.message;
    const audioPayload = message?.audio;
    const audioBase64 = audioPayload?.data;
    const transcript =
      audioPayload?.transcript ||
      extractTextFromMessageContent(message?.content) ||
      rawText;

    if (!audioBase64) {
      throw new Error('模型未返回音频数据，请检查当前模型是否支持音频输出');
    }

    return {
      audioDataUrl: `data:${getMimeType(usedFormat)};base64,${audioBase64}`,
      transcript,
      usedModel,
      usedVoice,
      usedFormat,
    };
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(`配音请求超时 (${Math.floor(timeoutMs / 1000)} 秒)`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

