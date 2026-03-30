/**
 * @fileoverview 错误消息服务 - AI内容审核错误本地化
 * @module services/errorMessageService
 * @author AI Director Team
 * 
 * @description
 * 将AI内容审核系统返回的英文错误消息转换为中文友好提示。
 * 支持解析审核原因并提供具体的修改建议。
 * 
 * @moderationReasons
 * - violence - 暴力或伤害内容
 * - graphic-violence - 明显血腥或重度暴力
 * - sexual - 成人、裸露或性暗示
 * - people-in-user-uploads - 参考图包含人物/人脸
 * 
 * @example
 * ```typescript
 * const friendlyMessage = toFriendlyModerationMessage(
 *   'blocked by our moderation system. Possible reasons: violence, sexual'
 * );
 * // 返回：
 * // 内容审核未通过，请调整提示词或参考图后重试。
 * // 你可以这样修改：
 * // - 涉及暴力或伤害内容：请弱化打斗、攻击、受伤、血腥、武器等描述。
 * // - 涉及成人、裸露或性暗示内容：请改成非裸露、非挑逗、非性暗示的中性表达。
 * ```
 */

/** 友好审核选项 */
interface FriendlyModerationOptions {
  /** 是否在未知原因中包含原因代码 */
  includeUnknownReasonCode?: boolean;
}

/** 审核原因文案 */
interface ModerationReasonCopy {
  /** 原因标签 */
  label: string;
  /** 修改建议 */
  suggestion: string;
}

/** 审核原因到文案的映射 */
const MODERATION_REASON_COPY: Record<string, ModerationReasonCopy> = {
  violence: {
    label: '涉及暴力或伤害内容',
    suggestion: '请弱化打斗、攻击、受伤、血腥、武器等描述。',
  },
  'graphic-violence': {
    label: '涉及明显血腥或重度暴力内容',
    suggestion: '请删除血浆、伤口特写、残肢等过于刺激的描述。',
  },
  sexual: {
    label: '涉及成人、裸露或性暗示内容',
    suggestion: '请改成非裸露、非挑逗、非性暗示的中性表达。',
  },
  'people-in-user-uploads': {
    label: '上传的参考图中包含人物或清晰人脸',
    suggestion: '请尽量改用不含人物主体的参考图，或先移除参考图后重试。',
  },
};

/**
 * 规范化审核原因
 * 
 * @param {string} reason - 原始原因
 * @returns {string} 规范化后的小写短横线格式
 */
const normalizeModerationReason = (reason: string): string =>
  reason.trim().toLowerCase().replace(/_/g, '-');

/**
 * 从消息中提取审核原因
 * 
 * @param {string} message - 原始错误消息
 * @returns {string[]} 审核原因数组
 */
const extractModerationReasons = (message: string): string[] => {
  const matched = message.match(/Possible reasons:\s*([^\n]+)/i);
  if (!matched?.[1]) return [];

  const reasonSegment = matched[1].trim().replace(/[.。]+$/, '');
  return Array.from(
    new Set(
      reasonSegment
        .split(',')
        .map(normalizeModerationReason)
        .filter(Boolean)
    )
  );
};

/**
 * 构建未知原因的文案
 * 
 * @param {string} reason - 原因代码
 * @param {boolean} includeUnknownReasonCode - 是否包含原因代码
 * @returns {string} 提示文案
 */
const buildUnknownReasonCopy = (
  reason: string,
  includeUnknownReasonCode: boolean
): string => {
  if (!includeUnknownReasonCode) {
    return '触发了内容安全策略，请删减相关敏感描述或参考图后重试。';
  }

  return `触发了内容安全策略（${reason}），请删减相关敏感描述或参考图后重试。`;
};

/**
 * 转换为友好的审核错误消息
 * 
 * 将英文审核错误转换为中文友好提示，包含具体的修改建议。
 * 
 * @param {string|null|undefined} message - 原始错误消息
 * @param {FriendlyModerationOptions} [options] - 选项
 * @param {boolean} [options.includeUnknownReasonCode] - 是否在未知原因中包含代码
 * @returns {string|null} 友好提示或null（非审核错误）
 */
export const toFriendlyModerationMessage = (
  message?: string | null,
  options: FriendlyModerationOptions = {}
): string | null => {
  if (!message) return null;
  if (!/blocked by our moderation system/i.test(message) && !/Possible reasons:/i.test(message)) {
    return null;
  }

  const reasons = extractModerationReasons(message);
  const lines = ['内容审核未通过，请调整提示词或参考图后重试。'];

  if (reasons.length === 0) {
    lines.push('建议避免血腥暴力、成人性暗示内容；如上传了参考图，尽量不要包含人物或清晰人脸。');
    return lines.join('\n');
  }

  lines.push('你可以这样修改：');
  reasons.forEach((reason) => {
    const copy = MODERATION_REASON_COPY[reason];
    lines.push(
      copy
        ? `- ${copy.label}：${copy.suggestion}`
        : `- ${buildUnknownReasonCopy(reason, !!options.includeUnknownReasonCode)}`
    );
  });

  return lines.join('\n');
};
