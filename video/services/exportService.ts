import { ProjectState } from '../types';
import { dataUrlToBlob, isOpfsVideoRef, isVideoDataUrl, resolveVideoToBlob } from './videoStorageService';
import { fetchMediaWithCorsFallback } from './mediaFetchService';

/**
 * @fileoverview 导出服务 - 主视频和分镜导出
 * @module services/exportService
 * @author AI Director Team
 * 
 * @description
 * 提供视频导出功能：
 * 1. 主视频导出 - 将所有分镜视频合并为一个完整视频
 * 2. 分镜ZIP导出 - 导出所有分镜视频和配音的压缩包
 * 
 * @exportModes
 * - 'master-video': 导出完整视频（支持浏览器端拼接）
 * - 'segments-zip': 导出分镜片段压缩包
 * 
 * @videoQualityPresets
 * - economy: 24fps, 4Mbps - 快速导出，较小文件
 * - balanced: 30fps, 8Mbps - 平衡质量（默认）
 * - pro: 30fps, 14Mbps - 专业质量
 * 
 * @dependencies
 * - videoStorageService: 视频存储和Blob转换
 * - mediaFetchService: 媒体获取和CORS回退
 */

/** 进度报告回调 */
type ProgressReporter = (phase: string, progress: number) => void;

/** 主视频格式定义 */
interface MasterVideoFormat {
  mimeType: string;
  extension: string;
}

/** 主视频导出模式 */
export type MasterExportMode = 'master-video' | 'segments-zip';

/** 主视频质量级别 */
export type MasterVideoQuality = 'economy' | 'balanced' | 'pro';

/** 主视频质量预设 */
interface MasterQualityPreset {
  fps: number;
  videoBitsPerSecond: number;
  label: string;
}

/**
 * 主视频导出选项
 */
export interface MasterExportOptions {
  /** 导出模式 */
  mode?: MasterExportMode;
  /** 视频质量 */
  quality?: MasterVideoQuality;
}

/**
 * 质量预设配置
 * 
 * 不同质量级别的编码参数。
 */
const MASTER_QUALITY_PRESETS: Record<MasterVideoQuality, MasterQualityPreset> = {
  economy: {
    fps: 24,
    videoBitsPerSecond: 4_000_000,
    label: 'Economy',
  },
  balanced: {
    fps: 30,
    videoBitsPerSecond: 8_000_000,
    label: 'Balanced',
  },
  pro: {
    fps: 30,
    videoBitsPerSecond: 14_000_000,
    label: 'Pro',
  },
};

/** 视频格式优先级列表 */
const MASTER_VIDEO_FORMATS: MasterVideoFormat[] = [
  { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

/**
 * 检查是否支持视频拼接
 * 
 * 检测浏览器是否支持 Canvas captureStream 和 MediaRecorder。
 * 
 * @returns {boolean} 是否支持
 */
const canStitchMasterVideo = (): boolean => {
  if (typeof window === 'undefined') return false;
  if (typeof document === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  const canvas = document.createElement('canvas');
  return typeof canvas.captureStream === 'function';
};

/**
 * 选择支持的视频格式
 * 
 * 根据浏览器 MediaRecorder 支持情况选择合适的格式。
 * 
 * @returns {MasterVideoFormat|null} 支持的格式或null
 */
const pickMasterVideoFormat = (): MasterVideoFormat | null => {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const format of MASTER_VIDEO_FORMATS) {
    if (MediaRecorder.isTypeSupported(format.mimeType)) {
      return format;
    }
  }
  return null;
};

/**
 * 创建项目标题（文件名用）
 * 
 * @param {ProjectState} project - 项目状态
 * @returns {string} 项目标题
 */
const createProjectTitle = (project: ProjectState): string => (
  project.scriptData?.title || project.title || 'master'
);

/**
 * 推断配音文件扩展名
 * 
 * @param {ProjectState['shots'][number]} shot - 分镜数据
 * @returns {'wav'|'mp3'} 文件扩展名
 */
const inferDubbingExtension = (shot: ProjectState['shots'][number]): 'wav' | 'mp3' => {
  const configured = shot.dubbing?.outputFormat;
  if (configured === 'wav' || configured === 'mp3') {
    return configured;
  }

  const audioUrl = shot.dubbing?.audioUrl || '';
  const lower = audioUrl.toLowerCase();
  if (lower.startsWith('data:audio/mpeg') || lower.startsWith('data:audio/mp3')) {
    return 'mp3';
  }
  if (lower.startsWith('data:audio/wav') || lower.startsWith('data:audio/x-wav')) {
    return 'wav';
  }

  const extMatch = lower.match(/\.([a-z0-9]{2,4})(?:$|\?)/);
  if (extMatch?.[1] === 'mp3') return 'mp3';
  if (extMatch?.[1] === 'wav') return 'wav';

  return 'wav';
};

/**
 * 下载单个媒体文件
 * 
 * 支持远程URL、Data URL和OPFS存储的视频。
 * 
 * @param {string} urlOrBase64 - URL或base64数据
 * @returns {Promise<Blob>} 文件Blob
 */
async function downloadFile(urlOrBase64: string): Promise<Blob> {
  if (isVideoDataUrl(urlOrBase64) || isOpfsVideoRef(urlOrBase64)) {
    return resolveVideoToBlob(urlOrBase64);
  }
  if (urlOrBase64.startsWith('data:')) {
    try {
      return dataUrlToBlob(urlOrBase64);
    } catch {
      const fallbackResponse = await fetch(urlOrBase64);
      if (!fallbackResponse.ok) {
        throw new Error(`Download failed: ${fallbackResponse.statusText}`);
      }
      return await fallbackResponse.blob();
    }
  }
  // Download from remote URL (with dev-time CORS fallback).
  const response = await fetchMediaWithCorsFallback(urlOrBase64);
  if (!response.ok) {
    throw new Error(`Download failed: ${response.statusText}`);
  }
  return await response.blob();
}

const loadVideoElement = (blob: Blob): Promise<{ video: HTMLVideoElement; revoke: () => void }> => {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const objectUrl = URL.createObjectURL(blob);
    let settled = false;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
    };

    video.preload = 'auto';
    video.muted = false;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        video,
        revoke: () => URL.revokeObjectURL(objectUrl),
      });
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to read video segment metadata'));
    };

    video.src = objectUrl;
  });
};

type VideoAudioAttach = (video: HTMLVideoElement) => (() => void) | void;

const renderVideoSegmentToCanvas = async (
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  attachAudio?: VideoAudioAttach
): Promise<void> => {
  const detachAudio = attachAudio?.(video);
  try {
    await video.play();
  } catch (error) {
    if (typeof detachAudio === 'function') {
      detachAudio();
    }
    throw error;
  }

  return new Promise<void>((resolve, reject) => {
    let rafId = 0;

    const cleanup = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      video.onended = null;
      video.onerror = null;
    };

    const drawFrame = () => {
      if (video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    video.onended = () => {
      cleanup();
      if (typeof detachAudio === 'function') {
        detachAudio();
      }
      resolve();
    };

    video.onerror = () => {
      cleanup();
      if (typeof detachAudio === 'function') {
        detachAudio();
      }
      reject(new Error('Failed to render video segment'));
    };

    drawFrame();
  });
};

const stitchVideoBlobsToMaster = async (
  videoBlobs: Blob[],
  quality: MasterVideoQuality = 'balanced',
  onProgress?: ProgressReporter
): Promise<{ blob: Blob; extension: string }> => {
  const format = pickMasterVideoFormat();
  if (!format) {
    throw new Error('Browser does not support master video encoding. Please export segments ZIP instead.');
  }
  if (videoBlobs.length === 0) {
    throw new Error('No video segments available for stitching.');
  }

  const qualityPreset = MASTER_QUALITY_PRESETS[quality] || MASTER_QUALITY_PRESETS.balanced;
  onProgress?.(`Initializing stitcher (${qualityPreset.label})...`, 50);

  const firstSegment = await loadVideoElement(videoBlobs[0]);
  const firstVideo = firstSegment.video;
  const width = Math.max(1, Math.round(firstVideo.videoWidth || 1280));
  const height = Math.max(1, Math.round(firstVideo.videoHeight || 720));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    firstSegment.revoke();
    throw new Error('Failed to create canvas for stitching.');
  }

  const canvasStream = canvas.captureStream(qualityPreset.fps);
  const recorderStream = new MediaStream();
  canvasStream.getVideoTracks().forEach((track) => recorderStream.addTrack(track));

  const AudioContextCtor =
    (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error('AudioContext is unavailable. Cannot export audio-preserving master in this browser.');
  }
  let audioContext: AudioContext | null = null;
  let audioDestination: MediaStreamAudioDestinationNode | null = null;

  try {
    audioContext = new AudioContextCtor() as AudioContext;
    audioDestination = audioContext.createMediaStreamDestination();
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    const [audioTrack] = audioDestination.stream.getAudioTracks();
    if (!audioTrack) {
      throw new Error('Audio destination did not provide a track.');
    }
    recorderStream.addTrack(audioTrack);
  } catch (error) {
    throw new Error(`Failed to initialize audio pipeline for master export: ${String((error as any)?.message || error)}`);
  }

  const attachAudio: VideoAudioAttach = (video) => {
    if (!audioContext || !audioDestination) {
      throw new Error('Audio pipeline is not ready.');
    }
    try {
      const source = audioContext.createMediaElementSource(video);
      const gainNode = audioContext.createGain();
      gainNode.gain.value = 1;
      source.connect(gainNode);
      gainNode.connect(audioDestination);
      return () => {
        source.disconnect();
        gainNode.disconnect();
      };
    } catch (error) {
      throw new Error(`Failed to attach segment audio: ${String((error as any)?.message || error)}`);
    }
  };

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(recorderStream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: qualityPreset.videoBitsPerSecond,
  });

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('Master video encoding failed'));
  });

  try {
    recorder.start(1000);
    for (let i = 0; i < videoBlobs.length; i++) {
      onProgress?.(
        `Stitching segment (${i + 1}/${videoBlobs.length})...`,
        50 + Math.round(((i + 1) / videoBlobs.length) * 40)
      );

      const segment = i === 0 ? firstSegment : await loadVideoElement(videoBlobs[i]);
      const video = segment.video;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        await renderVideoSegmentToCanvas(video, canvas, ctx, attachAudio);
      } finally {
        segment.revoke();
      }
    }
  } catch (error) {
    firstSegment.revoke();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    recorderStream.getTracks().forEach((track) => track.stop());
    if (audioContext) {
      void audioContext.close().catch(() => undefined);
    }
    throw error;
  }

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  await stopped;
  recorderStream.getTracks().forEach((track) => track.stop());
  if (audioContext) {
    await audioContext.close().catch(() => undefined);
  }

  const masterBlob = new Blob(chunks, { type: format.mimeType });
  if (masterBlob.size === 0) {
    throw new Error('Master video generation failed: empty output.');
  }

  return {
    blob: masterBlob,
    extension: format.extension,
  };
};

/**
 * 导出主视频
 * 
 * 将所有分镜视频拼接为一个完整的MP4文件。
 * 使用 Canvas + MediaRecorder 在浏览器端完成拼接。
 * 
 * @param {ProjectState} project - 项目状态
 * @param {MasterVideoQuality} [quality='balanced'] - 视频质量
 * @param {ProgressReporter} [onProgress] - 进度回调
 * @returns {Promise<Blob>} 视频Blob
 * @throws {Error} 浏览器不支持或导出失败时抛出
 */
export async function exportMasterVideo(
  project: ProjectState,
  quality: MasterVideoQuality = 'balanced',
  onProgress?: ProgressReporter
): Promise<Blob> {
  try {
    const mode = 'master-video';
    const completedShots = project.shots.filter(shot => shot.interval?.videoUrl);
    
    if (completedShots.length === 0) {
      throw new Error('No video segments available for export');
    }

    onProgress?.('Downloading video segments...', 5);
    const videoBlobs: Blob[] = [];
    for (let i = 0; i < completedShots.length; i++) {
      const shot = completedShots[i];
      const videoUrl = shot.interval!.videoUrl!;
      const videoBlob = await downloadFile(videoUrl);
      videoBlobs.push(videoBlob);

      const progress = 5 + Math.round(((i + 1) / completedShots.length) * 40);
      onProgress?.(`Downloading (${i + 1}/${completedShots.length})...`, progress);
    }

    if (!canStitchMasterVideo()) {
      await downloadMasterVideoAsZip(project, completedShots, onProgress);
      onProgress?.('Completed (exported segments ZIP)', 100);
      return;
    }

    try {
      const stitched = await stitchVideoBlobsToMaster(videoBlobs, quality, onProgress);
      onProgress?.('Building master file...', 95);

      const url = URL.createObjectURL(stitched.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${createProjectTitle(project)}_master.${stitched.extension}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      onProgress?.('Completed!', 100);
      return stitched.blob;
    } catch (stitchError) {
      console.warn('Master stitch failed, fallback to segments ZIP export:', stitchError);
      await downloadMasterVideoAsZip(project, completedShots, onProgress);
      onProgress?.('Completed (exported segments ZIP)', 100);
    }
  } catch (error) {
    console.error('Master export failed:', error);
    throw error;
  }
}

/**
 * 导出分镜片段ZIP
 * 
 * 下载所有分镜视频、配音和关键帧图片，打包为ZIP。
 * 
 * @param {ProjectState} project - 项目状态
 * @param {ProgressReporter} [onProgress] - 进度回调
 * @returns {Promise<void>}
 * @throws {Error} 无可用资源或下载失败时抛出
 */
export async function downloadMasterVideoAsZip(
  project: ProjectState,
  completedShots: ProjectState['shots'],
  onProgress?: ProgressReporter
): Promise<void> {
  onProgress?.('Environment does not support single-file stitch. Exporting segments ZIP...', 50);

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  for (let i = 0; i < completedShots.length; i++) {
    const shot = completedShots[i];
    const videoUrl = shot.interval!.videoUrl!;
    const shotNum = String(i + 1).padStart(3, '0');
    const fileName = `shot_${shotNum}.mp4`;

    try {
      const videoBlob = await downloadFile(videoUrl);
      zip.file(fileName, videoBlob);
    } catch (err) {
      console.error(`Failed to download segment ${i + 1}:`, err);
    }

    const progress = 50 + Math.round(((i + 1) / completedShots.length) * 35);
    onProgress?.(`Downloading (${i + 1}/${completedShots.length})...`, progress);
  }

  onProgress?.('Generating ZIP file...', 88);

  const zipBlob = await zip.generateAsync(
    { type: 'blob' },
    (metadata) => {
      const progress = 88 + Math.round(metadata.percent / 8);
      onProgress?.('Compressing...', progress);
    }
  );

  onProgress?.('Preparing download...', 98);

  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${createProjectTitle(project)}_segments.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * 估算项目总时长（秒）
 * 
 * 如果分镜没有设置时长，则使用默认值10秒。
 * 
 * @param {ProjectState} project - 项目状态
 * @returns {number} 总时长（秒）
 */
export function estimateTotalDuration(project: ProjectState): number {
  return project.shots.reduce((acc, shot) => {
    return acc + (shot.interval?.duration || 10);
  }, 0);
}

/**
 * 导出源素材（角色/场景/关键帧/视频文件）为ZIP
 * 
 * 下载所有可用的源素材，并打包为ZIP文件。
 * 
 * @param {ProjectState} project - 项目状态
 * @param {ProgressReporter} [onProgress] - 进度回调
 * @returns {Promise<void>}
 * @throws {Error} 无可用资源或下载失败时抛出
 */
export async function downloadSourceAssets(
  project: ProjectState,
  onProgress?: ProgressReporter
): Promise<void> {
  try {
    // Lazy-load JSZip.
    onProgress?.('Loading ZIP library...', 0);
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();

    // Collect all downloadable assets.
    const assets: { url: string; path: string }[] = [];

    // 1. Character reference images.
    if (project.scriptData?.characters) {
      for (const char of project.scriptData.characters) {
        if (char.referenceImage) {
          assets.push({
            url: char.referenceImage,
            path: `characters/${char.name.replace(/[\/\\?%*:|"<>]/g, '_')}_base.jpg`
          });
        }
        // Character variation images.
        if (char.variations) {
          for (const variation of char.variations) {
            if (variation.referenceImage) {
              assets.push({
                url: variation.referenceImage,
                path: `characters/${char.name.replace(/[\/\\?%*:|"<>]/g, '_')}_${variation.name.replace(/[\/\\?%*:|"<>]/g, '_')}.jpg`
              });
            }
          }
        }
      }
    }

    // 2. Scene reference images.
    if (project.scriptData?.scenes) {
      for (const scene of project.scriptData.scenes) {
        if (scene.referenceImage) {
          assets.push({
            url: scene.referenceImage,
            path: `scenes/${scene.location.replace(/[\/\\?%*:|"<>]/g, '_')}.jpg`
          });
        }
      }
    }

    // 3. Shot keyframe images.
    if (project.shots) {
      for (let i = 0; i < project.shots.length; i++) {
        const shot = project.shots[i];
        const shotNum = String(i + 1).padStart(3, '0');
        
        if (shot.keyframes) {
          for (const keyframe of shot.keyframes) {
            if (keyframe.imageUrl) {
              assets.push({
                url: keyframe.imageUrl,
                path: `shots/shot_${shotNum}_${keyframe.type}_frame.jpg`
              });
            }
          }
        }

        // 4. Shot video segments.
        if (shot.interval?.videoUrl) {
          assets.push({
            url: shot.interval.videoUrl,
            path: `videos/shot_${shotNum}.mp4`
          });
        }

        // 5. Shot dubbing audio.
        if (shot.dubbing?.audioUrl) {
          const audioExt = inferDubbingExtension(shot);
          assets.push({
            url: shot.dubbing.audioUrl,
            path: `dubbing/shot_${shotNum}.${audioExt}`
          });
        }
      }
    }

    if (assets.length === 0) {
      throw new Error('No downloadable assets found');
    }

    onProgress?.('Downloading assets...', 5);

    // Download assets and add them to ZIP.
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      try {
        const blob = await downloadFile(asset.url);
        zip.file(asset.path, blob);
        
        const progress = 5 + Math.round((i + 1) / assets.length * 80);
        onProgress?.(`Downloading (${i + 1}/${assets.length})...`, progress);
      } catch (error) {
        console.error(`Failed to download asset: ${asset.path}`, error);
        // Continue with remaining files instead of aborting the whole export.
      }
    }

    onProgress?.('Generating ZIP file...', 90);

    // Build ZIP blob.
    const zipBlob = await zip.generateAsync(
      { type: 'blob' },
      (metadata) => {
        const progress = 90 + Math.round(metadata.percent / 10);
        onProgress?.('Compressing...', progress);
      }
    );

    // Trigger browser download.
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.scriptData?.title || project.title || 'project'}_source_assets.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    onProgress?.('Completed!', 100);
  } catch (error) {
    console.error('Source assets download failed:', error);
    throw error;
  }
}
