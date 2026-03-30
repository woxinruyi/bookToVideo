/**
 * 6宫格5帧方案 - 提示词增强服务
 */

import { MultiFrame } from '../../types';

/**
 * 6宫格帧内容结构
 */
export interface FrameContent {
  position: 1 | 2 | 3 | 4 | 5;
  timeRange: string;
  sceneDescription: string;
  characterAction: string;
  cameraAngle: string;
  emotion: string;
}

/**
 * 将动作描述拆分为5帧内容
 */
export function splitActionTo5Frames(
  actionSummary: string,
  nextActionSummary?: string,
  cameraMovement?: string
): FrameContent[] {
  const timeRanges = ['0-2s', '2-4s', '4-6s', '6-8s', '8-10s'];
  const cameraAngles = ['中景', '中景', '中近景', '近景', '中景'];
  
  // 根据cameraMovement调整镜头角度
  if (cameraMovement) {
    const movement = cameraMovement.toLowerCase();
    if (movement.includes('推') || movement.includes('zoom in') || movement.includes('dolly in')) {
      cameraAngles[0] = '远景';
      cameraAngles[1] = '中景';
      cameraAngles[2] = '中近景';
      cameraAngles[3] = '近景';
      cameraAngles[4] = '特写';
    } else if (movement.includes('拉') || movement.includes('zoom out') || movement.includes('dolly out')) {
      cameraAngles[0] = '特写';
      cameraAngles[1] = '近景';
      cameraAngles[2] = '中近景';
      cameraAngles[3] = '中景';
      cameraAngles[4] = '远景';
    }
  }
  
  // 将动作描述拆分为5个阶段
  const actionParts = splitActionIntoParts(actionSummary, 5);
  
  return [1, 2, 3, 4, 5].map((pos, idx) => {
    const position = pos as 1 | 2 | 3 | 4 | 5;
    
    let sceneDescription: string;
    let characterAction: string;
    
    if (position === 5 && nextActionSummary) {
      sceneDescription = actionParts[4] || actionSummary;
      characterAction = `过渡：${nextActionSummary.slice(0, 50)}...`;
    } else {
      sceneDescription = actionParts[idx] || actionSummary;
      characterAction = `动作阶段${position}`;
    }
    
    return {
      position,
      timeRange: timeRanges[idx],
      sceneDescription,
      characterAction,
      cameraAngle: cameraAngles[idx],
      emotion: getEmotionForFrame(position)
    };
  });
}

function splitActionIntoParts(action: string, parts: number): string[] {
  if (!action) return [];
  
  const sentences = action.split(/[，。！？,\.!?]+/).filter(s => s.trim());
  
  if (sentences.length >= parts) {
    return sentences.slice(0, parts);
  }
  
  const result = [...sentences];
  while (result.length < parts) {
    result.push(sentences[sentences.length - 1] || action);
  }
  
  return result;
}

function getEmotionForFrame(position: number): string {
  const emotions: Record<number, string> = {
    1: '期待',
    2: '自然',
    3: '专注',
    4: '情绪高点',
    5: '过渡/收尾'
  };
  return emotions[position] || '自然';
}

/**
 * 构建单帧图片生成提示词
 */
export function buildFrameImagePrompt(
  frame: FrameContent,
  characterPrompt: string,
  scenePrompt: string,
  visualStyle?: string
): string {
  const parts = [
    frame.sceneDescription,
    characterPrompt && `角色: ${characterPrompt}`,
    scenePrompt && `场景: ${scenePrompt}`,
    `镜头: ${frame.cameraAngle}`,
    `情绪: ${frame.emotion}`,
    visualStyle && `风格: ${visualStyle}`
  ].filter(Boolean);
  
  return parts.join(', ');
}

/**
 * 构建6宫格视频提示词
 */
export function buildSixGridVideoPrompt(
  frames: MultiFrame[],
  cameraMovement?: string,
  visualStyle?: string
): string {
  const frameDescriptions = frames.map(f => 
    `[${f.timeRange}] ${f.sceneDescription} (${f.cameraAngle})`
  ).join('\n');
  
  return `6宫格分镜视频生成:
${frameDescriptions}

镜头运动: ${cameraMovement || '平移'}
${visualStyle ? `视觉风格: ${visualStyle}` : ''}

请按照6宫格布局生成10秒视频，每帧对应2秒时间段。`;
}
