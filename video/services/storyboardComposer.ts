/**
 * 6宫格合成服务
 */

/** 6宫格合成配置 */
const SIX_GRID_CONFIG = {
  gridWidth: 1920,
  gridHeight: 1080,
  cellWidth: 640,
  cellHeight: 540,
  backgroundColor: '#000000'
};

/**
 * 加载图片
 */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * 合成6宫格图 (1920×1080)
 * 布局: 3列×2行，第一格(左上)留黑，其余5格放置5张帧图片
 */
export async function composeSixGrid(frameImages: string[]): Promise<string> {
  if (frameImages.length !== 5) {
    throw new Error(`需要5张帧图片，当前只有${frameImages.length}张`);
  }
  
  const validFrames = frameImages.filter(f => f && f.length > 0);
  if (validFrames.length !== 5) {
    throw new Error(`存在空的帧图片，有效图片数量: ${validFrames.length}`);
  }
  
  const cfg = SIX_GRID_CONFIG;
  
  const canvas = document.createElement('canvas');
  canvas.width = cfg.gridWidth;
  canvas.height = cfg.gridHeight;
  const ctx = canvas.getContext('2d');
  
  if (!ctx) {
    throw new Error('无法创建Canvas上下文');
  }
  
  // 填充黑色背景
  ctx.fillStyle = cfg.backgroundColor;
  ctx.fillRect(0, 0, cfg.gridWidth, cfg.gridHeight);
  
  // 6宫格位置映射 (跳过第一格)
  const positions = [
    { x: cfg.cellWidth, y: 0 },
    { x: cfg.cellWidth * 2, y: 0 },
    { x: 0, y: cfg.cellHeight },
    { x: cfg.cellWidth, y: cfg.cellHeight },
    { x: cfg.cellWidth * 2, y: cfg.cellHeight }
  ];
  
  // 加载并绘制5张图片
  for (let i = 0; i < 5; i++) {
    try {
      const img = await loadImage(frameImages[i]);
      const pos = positions[i];
      ctx.drawImage(img, pos.x, pos.y, cfg.cellWidth, cfg.cellHeight);
    } catch (error) {
      console.error(`加载第${i + 1}张图片失败:`, error);
      ctx.fillStyle = '#333333';
      ctx.fillRect(positions[i].x, positions[i].y, cfg.cellWidth, cfg.cellHeight);
      ctx.fillStyle = '#ffffff';
      ctx.font = '24px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(`Frame ${i + 1} Error`, positions[i].x + cfg.cellWidth / 2, positions[i].y + cfg.cellHeight / 2);
    }
  }
  
  return canvas.toDataURL('image/png');
}

/**
 * 检查6宫格的5帧是否全部生成完成
 */
export function areAllFramesReady(frames: { imageUrl?: string; status: string }[]): boolean {
  return frames.length === 5 && frames.every(f => f.imageUrl && f.status === 'completed');
}
