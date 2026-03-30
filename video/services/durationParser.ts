/**
 * @fileoverview 时长解析工具 - 用户输入时长字符串转秒数
 * @module services/durationParser
 * @author AI Director Team
 * 
 * @description
 * 解析用户友好的时长字符串为秒数，支持多种格式：
 * - 纯数字: 90 (默认秒)
 * - 秒单位: 90s, 90sec, 90seconds, 90秒
 * - 分钟单位: 3m, 3min, 3minutes, 3分钟
 * - 组合格式: 1m30s, 1min30sec
 * - 时分格式: 02:30 (mm:ss)
 * 
 * @examples
 * ```typescript
 * parseDurationToSeconds('90')      // 90
 * parseDurationToSeconds('90s')     // 90
 * parseDurationToSeconds('3m')      // 180
 * parseDurationToSeconds('1m30s')    // 90
 * parseDurationToSeconds('02:30')    // 150
 * parseDurationToSeconds('1.5m')     // 90
 * ```
 * 
 * @returns {number|null} 解析成功返回秒数，失败返回null
 */

/**
 * 解析时长字符串为秒数
 * 
 * 支持多种输入格式，自动识别单位并转换为秒。
 * 中文单位支持：小时、分钟、秒钟、秒
 * 
 * @param {string|number|null|undefined} input - 时长输入
 * @returns {number|null} 秒数或null（解析失败）
 */
export const parseDurationToSeconds = (
  input: string | number | null | undefined
): number | null => {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    return Math.max(1, Math.round(input));
  }

  const raw = String(input || '').trim();
  if (!raw) return null;

  const normalized = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/：/g, ':')
    .replace(/小时|小時/g, 'h')
    .replace(/分钟|分鐘/g, 'm')
    .replace(/秒钟|秒/g, 's');

  const mmss = normalized.match(/^(\d{1,3}):(\d{1,2})$/);
  if (mmss) {
    const minutes = Number(mmss[1]);
    const seconds = Number(mmss[2]);
    if (Number.isFinite(minutes) && Number.isFinite(seconds) && seconds < 60) {
      return Math.max(1, Math.round(minutes * 60 + seconds));
    }
    return null;
  }

  if (/^\d+(?:\.\d+)?$/.test(normalized)) {
    return Math.max(1, Math.round(Number(normalized)));
  }

  const unitSeconds: Record<string, number> = {
    h: 3600,
    hr: 3600,
    hrs: 3600,
    hour: 3600,
    hours: 3600,
    m: 60,
    min: 60,
    mins: 60,
    minute: 60,
    minutes: 60,
    s: 1,
    sec: 1,
    secs: 1,
    second: 1,
    seconds: 1
  };

  const segmentRegex = /(\d+(?:\.\d+)?)(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)/g;
  let total = 0;
  let consumed = 0;
  let hasSegment = false;

  let match: RegExpExecArray | null;
  while ((match = segmentRegex.exec(normalized)) !== null) {
    const value = Number(match[1]);
    const unit = match[2];
    if (!Number.isFinite(value) || value < 0) return null;
    total += value * unitSeconds[unit];
    consumed += match[0].length;
    hasSegment = true;
  }

  if (hasSegment && consumed === normalized.length) {
    return Math.max(1, Math.round(total));
  }

  return null;
};
