/**
 * @fileoverview 视频URL解析 Hook - OPFS视频引用转Blob URL
 * @module hooks/useResolvedVideoUrl
 * @author AI Director Team
 * 
 * @description
 * 解析视频URL，将OPFS（Origin Private File System）引用转换为可播放的Blob URL。
 * 用于处理存储在浏览器私有文件系统中的视频文件。
 * 
 * @features
 * - 支持OPFS引用解析（以 opfs:/// 开头的自定义协议）
 * - 支持普通URL直接返回
 * - 自动内存管理和URL释放
 * 
 * @param {string} [videoUrl] - 视频URL或OPFS引用
 * @returns {string | undefined} 解析后的可播放URL
 * 
 * @example
 * ```tsx
 * function VideoPlayer({ videoUrl }: { videoUrl?: string }) {
 *   const resolvedUrl = useResolvedVideoUrl(videoUrl);
 *   return resolvedUrl ? <video src={resolvedUrl} controls /> : <div>加载中...</div>;
 * }
 * ```
 */

import { useEffect, useState } from 'react';
import { isOpfsVideoRef, resolveVideoPlaybackSrc } from '../services/videoStorageService';

export const useResolvedVideoUrl = (videoUrl?: string): string | undefined => {
  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(() => {
    if (!videoUrl || isOpfsVideoRef(videoUrl)) return undefined;
    return videoUrl;
  });

  useEffect(() => {
    let cancelled = false;
    let revoke: (() => void) | undefined;

    if (!videoUrl) {
      setResolvedUrl(undefined);
      return () => undefined;
    }

    if (!isOpfsVideoRef(videoUrl)) {
      setResolvedUrl(videoUrl);
      return () => undefined;
    }

    // Avoid binding custom OPFS scheme to <video src> before resolving.
    setResolvedUrl(undefined);

    resolveVideoPlaybackSrc(videoUrl)
      .then(result => {
        if (cancelled) {
          result.revoke?.();
          return;
        }
        revoke = result.revoke;
        setResolvedUrl(result.src || undefined);
      })
      .catch(error => {
        console.warn('Failed to resolve video playback source.', error);
        if (!cancelled) {
          setResolvedUrl(undefined);
        }
      });

    return () => {
      cancelled = true;
      if (revoke) {
        revoke();
      }
    };
  }, [videoUrl]);

  return resolvedUrl;
};
