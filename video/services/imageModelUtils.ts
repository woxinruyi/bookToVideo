import { AspectRatio, ImageApiFormat, ImageModelDefinition } from '../types/model';

/**
 * @fileoverview 图像模型工具 - 图像API格式与端点管理
 * @module services/imageModelUtils
 * @author AI Director Team
 * 
 * @description
 * 提供图像生成模型的工具函数：
 * 1. API格式识别 - Gemini/OpenAI格式自动检测
 * 2. 端点管理 - 默认端点和OpenAI编辑端点处理
 * 3. 横竖屏映射 - 转换为OpenAI图像尺寸
 * 
 * @supportedFormats
 * - gemini - Google Gemini 图像生成格式
 * - openai - OpenAI DALL-E 图像生成格式
 */

/** Gemini默认图像端点模板 */
const DEFAULT_GEMINI_IMAGE_ENDPOINT_TEMPLATE = '/v1beta/models/{model}:generateContent';

/** OpenAI默认图像端点 */
const DEFAULT_OPENAI_IMAGE_ENDPOINT = '/v1/images/generations';

/**
 * 获取图像API格式
 * 
 * 根据模型配置或端点路径自动识别API格式。
 * 
 * @param {Partial<ImageModelDefinition>} [model] - 图像模型定义
 * @returns {ImageApiFormat} API格式 'gemini' 或 'openai'
 */
export const getImageApiFormat = (
  model?: Partial<ImageModelDefinition> | null
): ImageApiFormat => {
  const explicitFormat = model?.params?.apiFormat;
  if (explicitFormat === 'gemini' || explicitFormat === 'openai') {
    return explicitFormat;
  }

  const endpoint = (model?.endpoint || '').toLowerCase();
  if (endpoint.includes('/images/generations') || endpoint.includes('/images/edits')) {
    return 'openai';
  }

  const identity = `${model?.id || ''} ${model?.apiModel || ''} ${model?.name || ''}`.toLowerCase();
  if (identity.includes('gpt-image')) {
    return 'openai';
  }

  return 'gemini';
};

/**
 * 获取默认图像端点
 * 
 * @param {ImageApiFormat} apiFormat - API格式
 * @param {string} apiModel - 模型名称
 * @returns {string} 默认端点URL
 */
export const getDefaultImageEndpoint = (
  apiFormat: ImageApiFormat,
  apiModel: string
): string => {
  if (apiFormat === 'openai') {
    return DEFAULT_OPENAI_IMAGE_ENDPOINT;
  }

  return DEFAULT_GEMINI_IMAGE_ENDPOINT_TEMPLATE.replace('{model}', apiModel);
};

/**
 * 解析OpenAI图像端点
 * 
 * 根据是否有参考图决定使用 generations 还是 edits 端点。
 * 
 * @param {string} [endpoint] - 原始端点
 * @param {boolean} hasReferenceImages - 是否有参考图
 * @returns {string} 解析后的端点
 */
export const resolveOpenAiImageEndpoint = (
  endpoint: string | undefined,
  hasReferenceImages: boolean
): string => {
  const normalized = (endpoint || DEFAULT_OPENAI_IMAGE_ENDPOINT).trim() || DEFAULT_OPENAI_IMAGE_ENDPOINT;
  if (!hasReferenceImages) {
    return normalized;
  }

  if (normalized.includes('/images/edits')) {
    return normalized;
  }

  if (normalized.includes('/images/generations')) {
    return normalized.replace('/images/generations', '/images/edits');
  }

  return normalized;
};

/**
 * 映射横竖屏比例到OpenAI图像尺寸
 * 
 * @param {AspectRatio} aspectRatio - 横竖屏比例
 * @returns {string} OpenAI图像尺寸 (如 '1024x1536')
 */
export const mapAspectRatioToOpenAiImageSize = (aspectRatio: AspectRatio): string => {
  switch (aspectRatio) {
    case '9:16':
      return '1024x1536';
    case '1:1':
      return '1024x1024';
    case '16:9':
    default:
      return '1536x1024';
  }
};
