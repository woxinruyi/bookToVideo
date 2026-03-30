/**
 * @fileoverview 视觉资产生成服务 - Agent 2 视觉增强核心
 * @module services/ai/visualService
 * @author AI Director Team
 * 
 * @description
 * 提供视觉资产的AI生成和增强服务：
 * 1. 美术指导文档生成 (Art Direction) - 建立项目视觉风格基准
 * 2. 角色视觉提示词生成 - 包括视觉提示词和负向提示词
 * 3. 场景视觉提示词生成 - 根据美术指导生成场景描述
 * 4. 道具视觉提示词生成 - 道具的视觉描述
 * 5. 批量角色提示词生成 - 支持并发批量生成
 * 6. 图像生成 - 调用AI API生成图像
 * 7. 提示词压缩 - 优化超长提示词
 * 8. 角色九宫格生成 - 多角度角色描述
 * 
 * @flow
 * 
 * 美术指导文档生成流程:
 * ```
 * generateArtDirection(title, genre, characters, scenes, visualStyle)
 *     ├── 构建系统提示词 (包含项目信息)
 *     ├── chatCompletion() - AI生成美术指导JSON
 *     ├── parseJsonWithRecovery() - 解析JSON响应
 *     └── 返回 ArtDirection 对象
 * ```
 * 
 * 角色提示词生成流程:
 * ```
 * generateCharacterPrompts(character, genre, model, visualStyle, language, artDirection)
 *     ├── resolveModel() - 解析实际使用的模型
 *     ├── 构建角色提示词 (含美术指导约束)
 *     ├── chatCompletion() - AI生成提示词
 *     └── 返回 { visualPrompt, negativePrompt }
 * ```
 * 
 * @dependencies
 * - apiCore: AI API核心服务
 * - promptConstants: 风格提示词常量
 * - promptCompressionService: 提示词压缩
 * - imageModelUtils: 图像模型工具
 * 
 * @external
 * - OpenAI/Gemini API: 视觉提示词生成
 * - Image Generation API: 图像生成
 */

import { Character, Scene, Prop, AspectRatio, ArtDirection, CharacterTurnaroundPanel } from "../../types";
import { addRenderLogWithTokens } from '../renderLogService';
import {
  retryOperation,
  chatCompletion,
  checkApiKey,
  getApiBase,
  getActiveModel,
  resolveModel,
  logScriptProgress,
  parseHttpError,
  parseJsonWithRecovery,
} from './apiCore';
import {
  getStylePrompt,
  getNegativePrompt,
  getSceneNegativePrompt,
} from './promptConstants';
import { compressPromptWithLLM } from './promptCompressionService';
import {
  getImageApiFormat,
  getDefaultImageEndpoint,
  resolveOpenAiImageEndpoint,
  mapAspectRatioToOpenAiImageSize,
} from '../imageModelUtils';

// ============================================
// 美术指导文档生成
// ============================================

/**
 * 生成全局美术指导文档 (Art Direction Brief)
 * 
 * Agent 2 核心功能：在生成任何角色/场景提示词之前调用，
 * 为整个项目建立统一的视觉风格基准。
 * 
 * 生成的文档将注入到所有后续视觉提示词中，确保：
 * - 色彩方案统一
 * - 角色设计风格一致
 * - 光影处理方式统一
 * - 材质/质感风格统一
 * 
 * @param {string} title - 项目标题
 * @param {string} genre - 剧本类型/题材
 * @param {string} logline - 一句话剧情简介
 * @param {Object[]} characters - 角色基本信息数组
 * @param {Object[]} scenes - 场景基本信息数组
 * @param {string} visualStyle - 视觉风格预设
 * @param {string} [language='中文'] - 输出语言
 * @param {string} [model='gpt-5.2'] - 使用的AI模型
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<ArtDirection>} 美术指导文档
 * @throws {Error} 生成失败或中止
 */
export const generateArtDirection = async (
  title: string,
  genre: string,
  logline: string,
  characters: { name: string; gender: string; age: string; personality: string }[],
  scenes: { location: string; time: string; atmosphere: string }[],
  visualStyle: string,
  language: string = '中文',
  model: string = 'gpt-5.2',
  abortSignal?: AbortSignal
): Promise<ArtDirection> => {
  console.log('🎨 generateArtDirection 调用 - 生成全局美术指导文档');
  logScriptProgress('正在生成全局美术指导文档（Art Direction）...');

  const stylePrompt = getStylePrompt(visualStyle);

  const prompt = `You are a world-class Art Director for ${visualStyle} productions. 
Your job is to create a unified Art Direction Brief that will guide ALL visual prompt generation for characters, scenes, and shots in a single project. This document ensures perfect visual consistency across every generated image.

## Project Info
- Title: ${title}
- Genre: ${genre}
- Logline: ${logline}
- Visual Style: ${visualStyle} (${stylePrompt})
- Language: ${language}

## Characters
${characters.map((c, i) => `${i + 1}. ${c.name} (${c.gender}, ${c.age}, ${c.personality})`).join('\n')}

## Scenes
${scenes.map((s, i) => `${i + 1}. ${s.location} - ${s.time} - ${s.atmosphere}`).join('\n')}

## Your Task
Create a comprehensive Art Direction Brief in JSON format. This brief will be injected into EVERY subsequent visual prompt to ensure all characters and scenes share a unified look and feel.

CRITICAL RULES:
- All descriptions must be specific, concrete, and actionable for image generation AI
- The brief must define a COHESIVE visual world - characters and scenes must look like they belong to the SAME production
- Color palette must be harmonious and genre-appropriate
- Character design rules must ensure all characters share the same art style while being visually distinct from each other
- Output all descriptive text in ${language}

Output ONLY valid JSON with this exact structure:
{
  "colorPalette": {
    "primary": "primary color tone description (e.g., 'deep navy blue with slight purple undertones')",
    "secondary": "secondary color description",
    "accent": "accent/highlight color",
    "skinTones": "skin tone range for characters in this style (e.g., 'warm ivory to golden tan, with soft peach undertones')",
    "saturation": "overall saturation tendency (e.g., 'medium-high, slightly desaturated for cinematic feel')",
    "temperature": "overall color temperature (e.g., 'cool-leaning with warm accent lighting')"
  },
  "characterDesignRules": {
    "proportions": "body proportion style (e.g., '7.5 head-to-body ratio, athletic builds, realistic proportions' or '6 head ratio, stylized anime proportions')",
    "eyeStyle": "unified eye rendering approach (e.g., 'large expressive anime eyes with detailed iris reflections' or 'realistic eye proportions with cinematic catchlights')",
    "lineWeight": "line/edge style (e.g., 'clean sharp outlines with 2px weight' or 'soft edges with no visible outlines, photorealistic blending')",
    "detailLevel": "detail density (e.g., 'high detail on faces and hands, medium on clothing textures, stylized backgrounds')"
  },
  "lightingStyle": "unified lighting approach (e.g., 'three-point cinematic lighting with strong rim light, warm key light from 45-degree angle, cool fill')",
  "textureStyle": "material/texture rendering style (e.g., 'smooth cel-shaded with subtle gradient shading' or 'photorealistic with visible skin pores and fabric weave')",
  "moodKeywords": ["keyword1", "keyword2", "keyword3", "keyword4", "keyword5"],
  "consistencyAnchors": "A single comprehensive paragraph (80-120 words) that serves as the MASTER STYLE REFERENCE. This paragraph will be prepended to every character and scene prompt to anchor the visual style. It should describe: the overall rendering quality, the specific art style fingerprint, color grading approach, lighting philosophy, and the emotional tone of the visuals. Write it as direct instructions to an image generation AI."
}`;

  try {
    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    const parsed = parseJsonWithRecovery<any>(responseText, {});

    const artDirection: ArtDirection = {
      colorPalette: {
        primary: parsed.colorPalette?.primary || '',
        secondary: parsed.colorPalette?.secondary || '',
        accent: parsed.colorPalette?.accent || '',
        skinTones: parsed.colorPalette?.skinTones || '',
        saturation: parsed.colorPalette?.saturation || '',
        temperature: parsed.colorPalette?.temperature || '',
      },
      characterDesignRules: {
        proportions: parsed.characterDesignRules?.proportions || '',
        eyeStyle: parsed.characterDesignRules?.eyeStyle || '',
        lineWeight: parsed.characterDesignRules?.lineWeight || '',
        detailLevel: parsed.characterDesignRules?.detailLevel || '',
      },
      lightingStyle: parsed.lightingStyle || '',
      textureStyle: parsed.textureStyle || '',
      moodKeywords: Array.isArray(parsed.moodKeywords) ? parsed.moodKeywords : [],
      consistencyAnchors: parsed.consistencyAnchors || '',
    };

    console.log('✅ 全局美术指导文档生成完成:', artDirection.moodKeywords.join(', '));
    logScriptProgress('全局美术指导文档生成完成');
    return artDirection;
  } catch (error: any) {
    console.error('❌ 全局美术指导文档生成失败:', error);
    logScriptProgress('美术指导文档生成失败，将使用默认风格');
    return {
      colorPalette: { primary: '', secondary: '', accent: '', skinTones: '', saturation: '', temperature: '' },
      characterDesignRules: { proportions: '', eyeStyle: '', lineWeight: '', detailLevel: '' },
      lightingStyle: '',
      textureStyle: '',
      moodKeywords: [],
      consistencyAnchors: stylePrompt,
    };
  }
};

// ============================================
// 角色视觉提示词批量生成
// ============================================

/**
 * 批量生成所有角色的视觉提示词 (Batch-Aware Generation)
 * 
 * Agent 2 批量处理优化：一次性为所有角色生成提示词，
 * 通过美术指导约束确保所有角色风格统一且视觉可区分。
 * 
 * @param {Character[]} characters - 角色数组
 * @param {ArtDirection} artDirection - 美术指导文档
 * @param {string} genre - 剧本类型
 * @param {string} visualStyle - 视觉风格
 * @param {string} [language='中文'] - 输出语言
 * @param {string} [model='gpt-5.2'] - AI模型
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<{visualPrompt: string; negativePrompt: string}[]>} 各角色的提示词数组
 */
export const generateAllCharacterPrompts = async (
  characters: Character[],
  artDirection: ArtDirection,
  genre: string,
  visualStyle: string,
  language: string = '中文',
  model: string = 'gpt-5.2',
  abortSignal?: AbortSignal
): Promise<{ visualPrompt: string; negativePrompt: string }[]> => {
  console.log(`🎭 generateAllCharacterPrompts 调用 - 批量生成 ${characters.length} 个角色的视觉提示词`);
  logScriptProgress(`正在批量生成 ${characters.length} 个角色的视觉提示词（风格统一模式）...`);

  const stylePrompt = getStylePrompt(visualStyle);
  const negativePrompt = getNegativePrompt(visualStyle);

  if (characters.length === 0) return [];

  const characterList = characters.map((c, i) =>
    `Character ${i + 1} (ID: ${c.id}):
  - Name: ${c.name}
  - Gender: ${c.gender}
  - Age: ${c.age}
  - Personality: ${c.personality}`
  ).join('\n\n');

  const prompt = `You are an expert Art Director and AI prompt engineer for ${visualStyle} style image generation.
You must generate visual prompts for ALL ${characters.length} characters in a SINGLE response, ensuring they share a UNIFIED visual style while being visually distinct from each other.

## GLOBAL ART DIRECTION (MANDATORY - ALL characters MUST follow this)
${artDirection.consistencyAnchors}

### Color Palette
- Primary: ${artDirection.colorPalette.primary}
- Secondary: ${artDirection.colorPalette.secondary}
- Accent: ${artDirection.colorPalette.accent}
- Skin Tones: ${artDirection.colorPalette.skinTones}
- Saturation: ${artDirection.colorPalette.saturation}
- Temperature: ${artDirection.colorPalette.temperature}

### Character Design Rules (APPLY TO ALL)
- Proportions: ${artDirection.characterDesignRules.proportions}
- Eye Style: ${artDirection.characterDesignRules.eyeStyle}
- Line Weight: ${artDirection.characterDesignRules.lineWeight}
- Detail Level: ${artDirection.characterDesignRules.detailLevel}

### Rendering
- Lighting: ${artDirection.lightingStyle}
- Texture: ${artDirection.textureStyle}
- Mood Keywords: ${artDirection.moodKeywords.join(', ')}

## Genre: ${genre}
## Technical Quality: ${stylePrompt}

## Characters to Generate
${characterList}

## REQUIRED PROMPT STRUCTURE (for EACH character, output in ${language}):
1. Core Identity: [ethnicity, age, gender, body type - MUST follow proportions rule above]
2. Facial Features: [specific distinguishing features - eyes MUST follow eye style rule, nose, face shape, skin tone MUST use palette skin tones]
3. Hairstyle: [detailed hair description - color, length, style]
4. Clothing: [detailed outfit appropriate for ${genre} genre, colors MUST harmonize with palette]
5. Pose & Expression: [body language and facial expression matching personality]
6. Technical Quality: ${stylePrompt}

## CRITICAL CONSISTENCY RULES:
1. ALL characters MUST share the SAME art style as defined by the Art Direction above.
2. ALL characters' color schemes MUST harmonize within the defined color palette.
3. ALL characters MUST use the SAME proportions: ${artDirection.characterDesignRules.proportions}
4. ALL characters MUST use the SAME line/edge style: ${artDirection.characterDesignRules.lineWeight}
5. ALL characters MUST have the SAME detail density: ${artDirection.characterDesignRules.detailLevel}
6. Each character should be VISUALLY DISTINCT from others through clothing, hair color, accessories, and body language
   - but STYLISTICALLY UNIFIED in rendering quality, detail density, color harmony, and art style.
7. Skin tone descriptions must be from the same tonal family: ${artDirection.colorPalette.skinTones}
8. Sections 1-3 (Core Identity, Facial Features, Hairstyle) are FIXED features for each character for consistency across all variations.

## OUTPUT FORMAT
Output ONLY valid JSON with this structure:
{
  "characters": [
    {
      "id": "character_id",
      "visualPrompt": "single paragraph, comma-separated, 60-90 words, MUST include ${visualStyle} style keywords"
    }
  ]
}

The "characters" array MUST have exactly ${characters.length} items, in the SAME ORDER as the input.
Output ONLY the JSON, no explanations.`;

  try {
    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    const parsed = parseJsonWithRecovery<any>(responseText, {});

    const results: { visualPrompt: string; negativePrompt: string }[] = [];
    const charResults = Array.isArray(parsed.characters) ? parsed.characters : [];

    for (let i = 0; i < characters.length; i++) {
      const charResult = charResults[i];
      if (charResult && charResult.visualPrompt) {
        results.push({
          visualPrompt: charResult.visualPrompt.trim(),
          negativePrompt: negativePrompt,
        });
        console.log(`  ✅ 角色 ${characters[i].name} 提示词生成成功`);
      } else {
        console.warn(`  ⚠️ 角色 ${characters[i].name} 在批量结果中缺失，将使用后备方案`);
        results.push({
          visualPrompt: '',
          negativePrompt: negativePrompt,
        });
      }
    }

    console.log(`✅ 批量角色视觉提示词生成完成: ${results.filter(r => r.visualPrompt).length}/${characters.length} 成功`);
    logScriptProgress(`角色视觉提示词批量生成完成 (${results.filter(r => r.visualPrompt).length}/${characters.length})`);
    return results;
  } catch (error: any) {
    console.error('❌ 批量角色视觉提示词生成失败:', error);
    logScriptProgress('批量角色提示词生成失败，将回退到逐个生成模式');
    return characters.map(() => ({ visualPrompt: '', negativePrompt: negativePrompt }));
  }
};

// ============================================
// 单个角色/场景视觉提示词生成
// ============================================

/**
 * 生成单个角色/场景/道具的视觉提示词
 * 
 * 根据美术指导文档生成符合项目整体风格的视觉描述。
 * 
 * @param {'character'|'scene'|'prop'} type - 资产类型
 * @param {Character|Scene|Prop} data - 资产数据
 * @param {string} genre - 剧本类型
 * @param {string} [model='gpt-5.2'] - AI模型
 * @param {string} [visualStyle='live-action'] - 视觉风格
 * @param {string} [language='中文'] - 输出语言
 * @param {ArtDirection} [artDirection] - 美术指导文档
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<{visualPrompt: string; negativePrompt: string}>} 正负向提示词
 */
export const generateVisualPrompts = async (
  type: 'character' | 'scene' | 'prop',
  data: Character | Scene | Prop,
  genre: string,
  model: string = 'gpt-5.2',
  visualStyle: string = 'live-action',
  language: string = '中文',
  artDirection?: ArtDirection,
  abortSignal?: AbortSignal
): Promise<{ visualPrompt: string; negativePrompt: string }> => {
  const stylePrompt = getStylePrompt(visualStyle);
  const negativePrompt = type === 'scene'
    ? getSceneNegativePrompt(visualStyle)
    : getNegativePrompt(visualStyle);

  // 构建 Art Direction 注入段落
  const artDirectionBlock = artDirection ? `
## GLOBAL ART DIRECTION (MANDATORY - MUST follow this for visual consistency)
${artDirection.consistencyAnchors}

Color Palette: Primary=${artDirection.colorPalette.primary}, Secondary=${artDirection.colorPalette.secondary}, Accent=${artDirection.colorPalette.accent}
Color Temperature: ${artDirection.colorPalette.temperature}, Saturation: ${artDirection.colorPalette.saturation}
Lighting: ${artDirection.lightingStyle}
Texture: ${artDirection.textureStyle}
Mood Keywords: ${artDirection.moodKeywords.join(', ')}
` : '';

  let prompt: string;

  if (type === 'character') {
    const char = data as Character;
    prompt = `You are an expert AI prompt engineer for ${visualStyle} style image generation.
${artDirectionBlock}
Create a detailed visual prompt for a character with the following structure:

Character Data:
- Name: ${char.name}
- Gender: ${char.gender}
- Age: ${char.age}
- Personality: ${char.personality}

REQUIRED STRUCTURE (output in ${language}):
1. Core Identity: [ethnicity, age, gender, body type${artDirection ? ` - MUST follow proportions: ${artDirection.characterDesignRules.proportions}` : ''}]
2. Facial Features: [specific distinguishing features - eyes${artDirection ? ` (MUST follow eye style: ${artDirection.characterDesignRules.eyeStyle})` : ''}, nose, face shape, skin tone${artDirection ? ` (MUST use skin tones from: ${artDirection.colorPalette.skinTones})` : ''}]
3. Hairstyle: [detailed hair description - color, length, style]
4. Clothing: [detailed outfit appropriate for ${genre} genre${artDirection ? `, colors MUST harmonize with palette: ${artDirection.colorPalette.primary}, ${artDirection.colorPalette.secondary}` : ''}]
5. Pose & Expression: [body language and facial expression matching personality]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- Sections 1-3 are FIXED features for consistency across all variations${artDirection ? `
- MUST follow the Global Art Direction above for style consistency
- Line/edge style: ${artDirection.characterDesignRules.lineWeight}
- Detail density: ${artDirection.characterDesignRules.detailLevel}` : ''}
- Use specific, concrete visual details
- Output as single paragraph, comma-separated
- MUST include style keywords: ${visualStyle}
- Length: 60-90 words
- Focus on visual details that can be rendered in images

Output ONLY the visual prompt text, no explanations.`;
  } else if (type === 'scene') {
    const scene = data as Scene;
    prompt = `You are an expert cinematographer and AI prompt engineer for ${visualStyle} productions.
${artDirectionBlock}
Create a cinematic scene/environment prompt with this structure:

Scene Data:
- Location: ${scene.location}
- Time: ${scene.time}
- Atmosphere: ${scene.atmosphere}
- Genre: ${genre}

REQUIRED STRUCTURE (output in ${language}):
1. Environment: [detailed location description with architectural/natural elements, props, furniture, vehicles, or objects that tell the story of the space]
2. Lighting: [specific lighting setup${artDirection ? ` - MUST follow project lighting style: ${artDirection.lightingStyle}` : ' - direction, color temperature, quality (soft/hard), key light source'}]
3. Composition: [camera angle (eye-level/low/high), framing rules (rule of thirds/symmetry), depth layers]
4. Atmosphere: [mood, weather, particles in air (fog/dust/rain), environmental effects]
5. Color Palette: [${artDirection ? `MUST use project palette - Primary: ${artDirection.colorPalette.primary}, Secondary: ${artDirection.colorPalette.secondary}, Accent: ${artDirection.colorPalette.accent}, Temperature: ${artDirection.colorPalette.temperature}` : 'dominant colors, color temperature (warm/cool), saturation level'}]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- ⚠️ ABSOLUTELY NO PEOPLE, CHARACTERS, HUMAN FIGURES, OR SILHOUETTES in the scene - this is a PURE ENVIRONMENT/BACKGROUND shot
- The scene must be an EMPTY environment - no humans, no crowds, no pedestrians, no figures in the distance${artDirection ? `
- ⚠️ MUST follow the Global Art Direction above - this scene must visually match the same project as all characters
- Texture/material rendering: ${artDirection.textureStyle}
- Mood: ${artDirection.moodKeywords.join(', ')}` : ''}
- Use professional cinematography terminology
- Specify light sources and direction (e.g., "golden hour backlight from right")
- Include composition guidelines (rule of thirds, leading lines, depth of field)
- You may include environmental storytelling elements (e.g., an abandoned coffee cup, footprints in snow, a parked car) to make the scene feel lived-in without showing people
- Output as single paragraph, comma-separated
- MUST emphasize ${visualStyle} style throughout
- Length: 70-110 words
- Focus on elements that establish mood and cinematic quality

Output ONLY the visual prompt text, no explanations.`;
  } else {
    const prop = data as Prop;
    prompt = `You are an expert prop/product prompt engineer for ${visualStyle} style image generation.
${artDirectionBlock}
Create a cinematic visual prompt for a standalone prop/item.

Prop Data:
- Name: ${prop.name}
- Category: ${prop.category}
- Description: ${prop.description}
- Genre Context: ${genre}

REQUIRED STRUCTURE (output in ${language}):
1. Form & Silhouette: [overall shape, scale cues, distinctive outline]
2. Material & Texture: [material type, micro texture, wear/age details]
3. Color & Finish: [primary/secondary/accent colors, finish level]
4. Craft & Details: [logos, engravings, seams, patterns, moving parts]
5. Presentation: [clean product-shot framing, controlled studio/cinematic lighting]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- Object-only shot, absolutely NO people, NO characters, NO hands
- Keep identity-defining details concrete and renderable
- Output as single paragraph, comma-separated
- MUST emphasize ${visualStyle} style
- Length: 55-95 words

Output ONLY the visual prompt text, no explanations.`;
  }

  const visualPrompt = await retryOperation(
    () => chatCompletion(prompt, model, 0.5, 1024, undefined, 600000, abortSignal),
    3,
    2000,
    abortSignal
  );

  return {
    visualPrompt: visualPrompt.trim(),
    negativePrompt: negativePrompt
  };
};

// ============================================
// 图像生成
// ============================================

/** 参考图类型 */
type ReferencePackType = 'shot' | 'character' | 'scene' | 'prop' | 'shape';

/** 图像模型路由家族 */
type ImageModelRoutingFamily = 'nano-banana' | 'generic';

/**
 * 解析图像模型路由家族
 * 
 * 根据模型ID/名称识别是否为 Nano Banana 系列。
 * 
 * @param {any} model - 模型定义
 * @returns {ImageModelRoutingFamily} 路由家族类型
 */
const resolveImageModelRoutingFamily = (model: any): ImageModelRoutingFamily => {
  const identity = `${model?.id || ''} ${model?.apiModel || ''} ${model?.name || ''}`.toLowerCase();
  const isNanoBanana =
    identity.includes('gemini-3-pro-image-preview') ||
    identity.includes('gemini-3.1-flash-image-preview') ||
    identity.includes('nano banana') ||
    identity.includes('gemini 3 pro image') ||
    identity.includes('gemini 3.1 flash image');
  return isNanoBanana ? 'nano-banana' : 'generic';
};

const buildImageRoutingPrefix = (
  family: ImageModelRoutingFamily,
  context: {
    hasAnyReference: boolean;
    referencePackType: ReferencePackType;
    isVariation: boolean;
  }
): string => {
  if (family !== 'nano-banana') {
    return '';
  }

  if (context.isVariation) {
    return `MODEL ROUTING: Nano Banana Pro - character variation mode.
- Lock face identity from references first.
- Apply outfit change from text prompt while preserving identity, body proportions, and style consistency.`;
  }

  if (!context.hasAnyReference) {
    return `MODEL ROUTING: Nano Banana Pro - text-driven generation mode.
- Follow the textual prompt precisely for subject, camera, and composition.
- Avoid introducing extra characters or objects not required by the prompt.`;
  }

  if (context.referencePackType === 'character') {
    return `MODEL ROUTING: Nano Banana Pro - character reference mode.
- Treat provided references as the primary identity anchor.
- Keep face, hair, outfit materials, and body proportions consistent across outputs.`;
  }

  if (context.referencePackType === 'scene') {
    return `MODEL ROUTING: Nano Banana Pro - scene reference mode.
- Preserve environment layout, lighting logic, atmosphere, and style continuity from references.
- Keep composition coherent with prompt instructions.`;
  }

  if (context.referencePackType === 'prop') {
    return `MODEL ROUTING: Nano Banana Pro - prop reference mode.
- Preserve prop shape, materials, color, and distinguishing details.
- Do not redesign key prop identity.`;
  }

  if (context.referencePackType === 'shape') {
    return `MODEL ROUTING: Nano Banana Pro - shape reference mode.
- Use references only for silhouette, proportions, and major geometry.
- Do not copy rendering style, color grading, textures, or lighting from references.`;
  }

  return `MODEL ROUTING: Nano Banana Pro - shot reference mode.
- Prioritize reference continuity for scene, character identity, and prop details.
- Then apply the textual action and camera intent.`;
};

/**
 * 构建图像生成错误
 * 
 * @param {number} status - HTTP状态码
 * @param {string} [backendMessage] - 后端错误信息
 * @returns {Error} 格式化后的错误对象
 */
const buildImageApiError = (status: number, backendMessage?: string): Error => {
  const detail = backendMessage?.trim();
  const withDetail = (message: string): string => (detail ? `${message}（接口信息：${detail}）` : message);

  let message: string;
  if (status === 400) {
    message = withDetail('图片生成失败：提示词可能被风控拦截，请修改提示词后重试。');
  } else if (status === 500 || status === 503) {
    message = withDetail('图片生成失败：服务器繁忙，请稍后重试。');
  } else if (status === 429) {
    message = withDetail('图片生成失败：请求过于频繁，请稍后再试。');
  } else {
    message = withDetail(`图片生成失败：接口请求异常（HTTP ${status}）。`);
  }

  const err: any = new Error(message);
  err.status = status;
  return err;
};

/** 图像提示词最大字符数 */
const MAX_IMAGE_PROMPT_CHARS = 5000;
/** 图像提示词软目标字符数 */
const IMAGE_PROMPT_SOFT_TARGET_CHARS = 4700;
/** 负向提示词最大条目数 */
const MAX_NEGATIVE_PROMPT_TERMS = 64;
/** 每请求最大参考图数量 */
const MAX_REFERENCE_IMAGES_PER_REQUEST = 5;
/** OpenAI图像质量 */
const OPENAI_IMAGE_QUALITY = 'medium';
/** OpenAI图像输出格式 */
const OPENAI_IMAGE_OUTPUT_FORMAT = 'png';
/** OpenAI图像压缩率 */
const OPENAI_IMAGE_OUTPUT_COMPRESSION = 100;

/**
 * 规范化参考图值
 */
const normalizeReferenceImageValue = (input?: string): string => String(input || '').trim();

/**
 * 构建受限制的参考图列表
 * 
 * 去重并限制参考图数量，优先保留连续性参考图。
 * 
 * @param {string[]} referenceImages - 参考图数组
 * @param {string} [continuityReferenceImage] - 连续性参考图
 * @returns {Object} 处理后的参考图信息
 */
const buildBoundedReferenceImages = (
  referenceImages: string[],
  continuityReferenceImage?: string
): {
  references: string[];
  continuityReferenceImage?: string;
  requestedCount: number;
  droppedCount: number;
} => {
  const dedupedBase: string[] = [];
  const seenBase = new Set<string>();
  referenceImages.forEach((img) => {
    const normalized = normalizeReferenceImageValue(img);
    if (!normalized || seenBase.has(normalized)) return;
    seenBase.add(normalized);
    dedupedBase.push(normalized);
  });

  const normalizedContinuity = normalizeReferenceImageValue(continuityReferenceImage);
  const hasContinuity = !!normalizedContinuity;
  const baseWithoutContinuity = hasContinuity
    ? dedupedBase.filter((img) => img !== normalizedContinuity)
    : dedupedBase;

  let boundedReferences: string[];
  if (hasContinuity) {
    // Reserve one slot for continuity and keep it as the final reference.
    const head = baseWithoutContinuity.slice(0, Math.max(0, MAX_REFERENCE_IMAGES_PER_REQUEST - 1));
    boundedReferences = [...head, normalizedContinuity];
  } else {
    boundedReferences = baseWithoutContinuity.slice(0, MAX_REFERENCE_IMAGES_PER_REQUEST);
  }

  const requestedCount = dedupedBase.length + (hasContinuity && !dedupedBase.includes(normalizedContinuity) ? 1 : 0);
  const droppedCount = Math.max(0, requestedCount - boundedReferences.length);

  return {
    references: boundedReferences,
    continuityReferenceImage: hasContinuity ? normalizedContinuity : undefined,
    requestedCount,
    droppedCount,
  };
};

const normalizePromptWhitespace = (input: string): string =>
  String(input || '')
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const compactTextByWordsAndChars = (
  input: string,
  maxWords: number,
  maxChars: number
): string => {
  const normalized = normalizePromptWhitespace(input).replace(/\n/g, ' ');
  if (!normalized) return '';

  let candidate = normalized;
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    candidate = words.slice(0, maxWords).join(' ');
  }

  const chars = Array.from(candidate);
  if (chars.length > maxChars) {
    candidate = chars.slice(0, maxChars).join('');
  }

  candidate = candidate.replace(/[,\s;:.!?]+$/g, '');
  return candidate.length < normalized.length ? `${candidate}...` : candidate;
};

const compactPanelDescriptionLines = (
  input: string,
  maxWordsPerPanel: number,
  maxCharsPerPanel: number
): string => {
  const panelPattern = /^(\s*Panel\s+\d+[^\-]*-\s*)(.+)$/i;
  return input
    .split('\n')
    .map((line) => {
      const match = line.match(panelPattern);
      if (!match) return line;
      const compacted = compactTextByWordsAndChars(match[2], maxWordsPerPanel, maxCharsPerPanel);
      return `${match[1]}${compacted}`;
    })
    .join('\n');
};

const dedupePromptLines = (input: string): string => {
  const seen = new Set<string>();
  const output: string[] = [];

  input.split('\n').forEach((line) => {
    const key = line.trim().toLowerCase();
    if (!key) {
      output.push(line);
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    output.push(line);
  });

  return output.join('\n');
};

const truncatePromptAtBoundary = (
  input: string,
  maxChars: number
): { text: string; wasTruncated: boolean; originalLength: number } => {
  const chars = Array.from(input);
  const originalLength = chars.length;
  if (originalLength <= maxChars) {
    return { text: input, wasTruncated: false, originalLength };
  }

  const hardCut = chars.slice(0, maxChars).join('');
  const boundaries = ['\n\n', '\n', '. ', '; '];
  let best = -1;

  boundaries.forEach((marker) => {
    const idx = hardCut.lastIndexOf(marker);
    if (idx > best) best = idx;
  });

  const minUsefulBoundary = Math.floor(maxChars * 0.6);
  if (best >= minUsefulBoundary) {
    return {
      text: hardCut.slice(0, best).trimEnd(),
      wasTruncated: true,
      originalLength,
    };
  }

  return {
    text: hardCut.trimEnd(),
    wasTruncated: true,
    originalLength,
  };
};

const compactNegativePromptTerms = (
  input: string,
  maxTerms: number = MAX_NEGATIVE_PROMPT_TERMS
): string => {
  const terms = String(input || '')
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (terms.length === 0) return '';

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const term of terms) {
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(term);
    if (deduped.length >= maxTerms) break;
  }
  return deduped.join(', ');
};

const compactPromptToMaxChars = (
  input: string,
  maxChars: number,
  options?: {
    skipBoundaryTruncation?: boolean;
  }
): { text: string; wasCompacted: boolean; wasTruncated: boolean; originalLength: number; finalLength: number } => {
  const original = String(input || '');
  let text = normalizePromptWhitespace(original);
  let wasCompacted = text !== original;
  const skipBoundaryTruncation = !!options?.skipBoundaryTruncation;

  const getLength = () => Array.from(text).length;

  if (getLength() > IMAGE_PROMPT_SOFT_TARGET_CHARS) {
    const compacted = compactPanelDescriptionLines(text, 18, 110);
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > IMAGE_PROMPT_SOFT_TARGET_CHARS) {
    const compacted = compactPanelDescriptionLines(text, 12, 80);
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > IMAGE_PROMPT_SOFT_TARGET_CHARS) {
    const compacted = text
      .split('\n')
      .map((line) => {
        if (Array.from(line).length <= 240) return line;
        return compactTextByWordsAndChars(line, 42, 220);
      })
      .join('\n');
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > IMAGE_PROMPT_SOFT_TARGET_CHARS) {
    const deduped = dedupePromptLines(text);
    if (deduped !== text) {
      text = deduped;
      wasCompacted = true;
    }
  }

  text = normalizePromptWhitespace(text);

  if (skipBoundaryTruncation) {
    const finalLength = Array.from(text).length;
    return {
      text,
      wasCompacted,
      wasTruncated: false,
      originalLength: Array.from(original).length,
      finalLength,
    };
  }

  const bounded = truncatePromptAtBoundary(text, maxChars);
  return {
    text: bounded.text,
    wasCompacted: wasCompacted || bounded.wasTruncated,
    wasTruncated: bounded.wasTruncated,
    originalLength: bounded.originalLength,
    finalLength: Array.from(bounded.text).length,
  };
};

const countEnglishWords = (text: string): number => {
  const matches = String(text || '').trim().match(/[A-Za-z0-9'-]+/g);
  return matches ? matches.length : 0;
};

const dataUrlToImageFile = (dataUrl: string, filename: string): File | null => {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;

  try {
    const mimeType = match[1];
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mimeType });
  } catch {
    return null;
  }
};

const extractImageFromOpenAiResponse = (response: any): string | null => {
  const first = response?.data?.[0];
  if (!first) return null;
  if (first.b64_json) {
    const format = first.output_format || OPENAI_IMAGE_OUTPUT_FORMAT;
    return `data:image/${format};base64,${first.b64_json}`;
  }
  if (first.url) {
    return String(first.url);
  }
  return null;
};

/**
 * 生成图像
 * 
 * 核心图像生成函数，支持：
 * - 参考图像（角色一致性、场景一致性）
 * - 变体生成（服装变化等）
 * - 提示词压缩（超长时自动优化）
 * - 多模型支持（OpenAI/Gemini）
 * 
 * @param {string} prompt - 图像提示词
 * @param {string[]} [referenceImages=[]] - 参考图像数组（base64）
 * @param {AspectRatio} [aspectRatio='16:9'] - 横竖屏比例
 * @param {boolean} [isVariation=false] - 是否为变体生成
 * @param {boolean} [hasTurnaround=false] - 是否包含九宫格参考
 * @param {string} [negativePrompt=''] - 负向提示词
 * @param {Object} [options] - 可选配置
 * @param {string} [options.continuityReferenceImage] - 连续性参考图
 * @param {ReferencePackType} [options.referencePackType] - 参考图类型
 * @returns {Promise<string>} 生成的图像Data URL
 * @throws {Error} 生成失败时抛出
 */
export const generateImage = async (
  prompt: string,
  referenceImages: string[] = [],
  aspectRatio: AspectRatio = '16:9',
  isVariation: boolean = false,
  hasTurnaround: boolean = false,
  negativePrompt: string = '',
  options?: {
    continuityReferenceImage?: string;
    referencePackType?: ReferencePackType;
  }
): Promise<string> => {
  const startTime = Date.now();
  const boundedReferences = buildBoundedReferenceImages(referenceImages, options?.continuityReferenceImage);
  const effectiveReferenceImages = boundedReferences.references;
  const continuityReferenceImage = boundedReferences.continuityReferenceImage;
  const referencePackType = options?.referencePackType || 'shot';
  const hasAnyReference = effectiveReferenceImages.length > 0;

  if (boundedReferences.droppedCount > 0) {
    console.warn(
      `[Image] Reference images capped at ${MAX_REFERENCE_IMAGES_PER_REQUEST}: ` +
      `${boundedReferences.requestedCount} -> ${effectiveReferenceImages.length}`
    );
  }

  const activeImageModel = getActiveModel('image');
  const imageRoutingFamily = resolveImageModelRoutingFamily(activeImageModel);
  const imageModelId = activeImageModel?.apiModel || activeImageModel?.id || 'gemini-3-pro-image-preview';
  const imageApiFormat = getImageApiFormat(activeImageModel as any);
  const imageModelEndpointTemplate = activeImageModel?.endpoint || getDefaultImageEndpoint(imageApiFormat, imageModelId);
  const imageModelEndpoint = imageModelEndpointTemplate.replace('{model}', imageModelId);
  const apiKey = checkApiKey('image', activeImageModel?.id);
  const apiBase = getApiBase('image', activeImageModel?.id);

  try {
    const normalizedUserPrompt = normalizePromptWhitespace(prompt);
    let finalPrompt = normalizedUserPrompt;
    if (hasAnyReference) {
      if (isVariation) {
        const compactVariationPrompt = compactTextByWordsAndChars(normalizedUserPrompt, 220, 1400);
        finalPrompt = `
Task: Character outfit variation image.
Requested variation:
${compactVariationPrompt}

Reference constraints (strict):
- Keep face identity, hair, skin tone, and body proportions identical to references.
- Outfit/clothing must follow the requested variation and should be visibly different from reference outfit.
- Keep style, lighting, and rendering quality coherent.
- Do not add unrelated characters, objects, or text overlays.
Output one cinematic still image.`;
      } else {
        const referenceRoleLines = (() => {
          if (effectiveReferenceImages.length === 0) {
            return ['- No explicit reference pack is provided; use text prompt as primary composition source.'];
          }

          if (referencePackType === 'character') {
            const lines = [
              '- All provided images are the SAME character identity references.',
              '- Prioritize face, hair, body proportions, outfit material, and signature accessories.',
            ];
            if (hasTurnaround) {
              lines.push('- Some references are 3x3 turnaround sheets for angle-specific consistency.');
            }
            return lines;
          }

          if (referencePackType === 'scene') {
            return ['- All provided images are scene/environment references.', '- Preserve location layout, atmosphere, and lighting logic.'];
          }

          if (referencePackType === 'prop') {
            return ['- All provided images are prop/item references.', '- Preserve object shape, color, materials, and distinguishing details.'];
          }

          if (referencePackType === 'shape') {
            return [
              '- All provided images are shape/silhouette references only.',
              '- Use references for contour, proportions, and key geometry anchors only.',
              '- Ignore reference rendering style, color grading, textures, and lighting.'
            ];
          }

          const lines = [
            '- First image: scene/environment reference.',
            '- Next images: character references (base look or variation).',
            '- Remaining images: prop/item references.',
          ];
          if (hasTurnaround) {
            lines.push('- Some character references are 3x3 turnaround sheets.');
          }
          return lines;
        })();
        const taskLabel = referencePackType === 'character'
          ? 'character image'
          : referencePackType === 'scene'
            ? 'scene/environment image'
            : referencePackType === 'prop'
              ? 'prop/item image'
              : referencePackType === 'shape'
                ? 'style-controlled image with shape reference'
                : 'cinematic shot';
        const sceneConsistencyRule = referencePackType === 'shot'
          ? 'Strictly preserve scene visual style, lighting logic, and environment continuity from references.'
          : referencePackType === 'scene'
            ? 'Strictly preserve scene layout, atmosphere, and lighting logic.'
            : referencePackType === 'shape'
              ? 'Use references only for silhouette and spatial geometry; style and lighting must follow textual prompt.'
            : 'Keep visual style and lighting coherent with prompt and references.';
        const characterConsistencyRule = referencePackType === 'character'
          ? 'Generated character must remain identical to references (face, hair, proportions, outfit details).'
          : referencePackType === 'shape'
            ? 'If characters appear, keep overall silhouette/proportions aligned with references but rely on prompt for style and materials.'
          : 'If characters appear, match referenced identity exactly (face, hair, proportions, signature details).';
        const propConsistencyRule = referencePackType === 'prop'
          ? 'Props/items must match references exactly (shape, material, color, details).'
          : referencePackType === 'shape'
            ? 'If props/items appear, preserve major shape cues from references while following prompt-defined style/material treatment.'
          : 'Referenced props/items in shot must match shape, material, color, and details.';
        const continuityGuide = continuityReferenceImage
          ? '- Last image is continuity reference; preserve transition continuity for identity, lighting, and spatial placement.'
          : null;
        const turnaroundGuide = hasTurnaround
          ? '- If a 3x3 turnaround sheet is present, prioritize panel matching current camera angle.'
          : null;
        const compactPrimaryPrompt = compactTextByWordsAndChars(normalizedUserPrompt, 520, 2800);
        const referenceGuides = [
          ...referenceRoleLines,
          continuityGuide,
        ].filter((line): line is string => Boolean(line));
        const consistencyRules = [
          `- ${sceneConsistencyRule}`,
          `- ${characterConsistencyRule}`,
          `- ${propConsistencyRule}`,
          turnaroundGuide,
          '- Output one cinematic still image without text overlays.',
        ].filter((line): line is string => Boolean(line));

        finalPrompt = `
Task: Generate a ${taskLabel} using provided references.
Primary prompt:
${compactPrimaryPrompt}

Reference roles:
${referenceGuides.join('\n')}

Consistency priorities:
${consistencyRules.join('\n')}`;
      }
    }

    const modelRoutingPrefix = buildImageRoutingPrefix(imageRoutingFamily, {
      hasAnyReference,
      referencePackType,
      isVariation,
    });
    if (modelRoutingPrefix) {
      finalPrompt = `${modelRoutingPrefix}\n\n${finalPrompt}`;
    }

    const compactNegativePrompt = compactNegativePromptTerms(negativePrompt.trim());
    if (compactNegativePrompt) {
      finalPrompt = `${finalPrompt}

NEGATIVE PROMPT (strictly avoid): ${compactNegativePrompt}`;
    }

    const deterministicCompaction = compactPromptToMaxChars(finalPrompt, MAX_IMAGE_PROMPT_CHARS, {
      skipBoundaryTruncation: true,
    });
    if (deterministicCompaction.wasCompacted) {
      console.info(
        `[ImagePrompt] Prompt compacted ${deterministicCompaction.originalLength} -> ${deterministicCompaction.finalLength} chars.`
      );
    }
    finalPrompt = deterministicCompaction.text;

    const deterministicLength = Array.from(finalPrompt).length;
    if (deterministicLength > MAX_IMAGE_PROMPT_CHARS) {
      const llmCompressionResult = await compressPromptWithLLM({
        text: finalPrompt,
        maxChars: MAX_IMAGE_PROMPT_CHARS - 80,
        mode: 'image',
        timeoutMs: 45000,
      });
      if (llmCompressionResult.compressed) {
        finalPrompt = llmCompressionResult.text;
        console.info(
          `[ImagePrompt] LLM compressed (${llmCompressionResult.model}) ` +
          `${llmCompressionResult.originalLength} -> ${llmCompressionResult.finalLength} chars.`
        );
      }
    }

    const promptLimitResult = compactPromptToMaxChars(finalPrompt, MAX_IMAGE_PROMPT_CHARS);
    if (promptLimitResult.wasTruncated) {
      console.warn(
        `[ImagePrompt] Prompt exceeded ${MAX_IMAGE_PROMPT_CHARS} chars ` +
        `(${promptLimitResult.originalLength}). Boundary-truncated after compaction.`
      );
    }
    finalPrompt = promptLimitResult.text;

    const openAiReferenceSources = [...effectiveReferenceImages];

    if (imageApiFormat === 'openai') {
      const hasOpenAiReferences = openAiReferenceSources.length > 0;
      const openAiEndpoint = resolveOpenAiImageEndpoint(imageModelEndpoint, hasOpenAiReferences);
      const openAiSize = mapAspectRatioToOpenAiImageSize(aspectRatio);

      const response = await retryOperation(async () => {
        let res: Response;
        if (hasOpenAiReferences) {
          const files = openAiReferenceSources
            .map((img, index) => dataUrlToImageFile(img, `reference-${index + 1}.png`))
            .filter((file): file is File => Boolean(file));
          if (files.length === 0) {
            throw new Error('图片生成失败：参考图格式无效，请重新上传后重试。');
          }

          const formData = new FormData();
          formData.append('model', imageModelId);
          formData.append('prompt', finalPrompt);
          formData.append('size', openAiSize);
          formData.append('quality', OPENAI_IMAGE_QUALITY);
          formData.append('output_format', OPENAI_IMAGE_OUTPUT_FORMAT);
          formData.append('output_compression', String(OPENAI_IMAGE_OUTPUT_COMPRESSION));
          formData.append('n', '1');
          files.forEach(file => formData.append('image[]', file));

          res = await fetch(`${apiBase}${openAiEndpoint}`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${apiKey}`,
              'Accept': '*/*'
            },
            body: formData
          });
        } else {
          const requestBody = {
            model: imageModelId,
            prompt: finalPrompt,
            size: openAiSize,
            quality: OPENAI_IMAGE_QUALITY,
            output_format: OPENAI_IMAGE_OUTPUT_FORMAT,
            output_compression: OPENAI_IMAGE_OUTPUT_COMPRESSION,
            n: 1,
          };

          res = await fetch(`${apiBase}${openAiEndpoint}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`,
              'Accept': '*/*'
            },
            body: JSON.stringify(requestBody)
          });
        }

        if (!res.ok) {
          const parsedError = await parseHttpError(res);
          const parsedAny: any = parsedError;
          const status = parsedAny.status || res.status;
          throw buildImageApiError(status, parsedError.message);
        }

        return await res.json();
      });

      const openAiImage = extractImageFromOpenAiResponse(response);
      if (openAiImage) {
        addRenderLogWithTokens({
          type: 'keyframe',
          resourceId: 'image-' + Date.now(),
          resourceName: prompt.substring(0, 50) + '...',
          status: 'success',
          model: imageModelId,
          prompt: prompt,
          duration: Date.now() - startTime
        });
        return openAiImage;
      }

      throw new Error('图片生成失败：OpenAI Images 未返回有效图片数据。');
    }

    // Gemini generateContent protocol
    const parts: any[] = [{ text: finalPrompt }];
    effectiveReferenceImages.forEach((imgUrl) => {
      const match = imgUrl.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
      if (match) {
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2]
          }
        });
      }
    });

    const requestBody: any = {
      contents: [{
        role: "user",
        parts: parts
      }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: {
          aspectRatio: aspectRatio
        }
      }
    };

    const response = await retryOperation(async () => {
      const res = await fetch(`${apiBase}${imageModelEndpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'Accept': '*/*'
        },
        body: JSON.stringify(requestBody)
      });

      if (!res.ok) {
        const parsedError = await parseHttpError(res);
        const parsedAny: any = parsedError;
        const status = parsedAny.status || res.status;
        throw buildImageApiError(status, parsedError.message);
      }

      return await res.json();
    });

    const candidates = response.candidates || [];
    if (candidates.length > 0 && candidates[0].content && candidates[0].content.parts) {
      for (const part of candidates[0].content.parts) {
        if (part.inlineData) {
          const result = `data:image/png;base64,${part.inlineData.data}`;

          addRenderLogWithTokens({
            type: 'keyframe',
            resourceId: 'image-' + Date.now(),
            resourceName: prompt.substring(0, 50) + '...',
            status: 'success',
            model: imageModelId,
            prompt: prompt,
            duration: Date.now() - startTime
          });

          return result;
        }
      }
    }

    const hasSafetyBlock =
      !!response?.promptFeedback?.blockReason ||
      candidates.some((candidate: any) => {
        const finishReason = String(candidate?.finishReason || '').toUpperCase();
        return finishReason.includes('SAFETY') || finishReason.includes('BLOCK');
      });

    if (hasSafetyBlock) {
      throw new Error('图片生成失败：提示词可能被风控拦截，请修改提示词后重试。');
    }

    throw new Error('图片生成失败：未返回有效图片数据，请重试或调整提示词。');
  } catch (error: any) {
    addRenderLogWithTokens({
      type: 'keyframe',
      resourceId: 'image-' + Date.now(),
      resourceName: prompt.substring(0, 50) + '...',
      status: 'failed',
      model: imageModelId,
      prompt: prompt,
      error: error.message,
      duration: Date.now() - startTime
    });

    throw error;
  }
};

// ============================================
// 角色九宫格造型设计（Turnaround Sheet）
// ============================================

/**
 * 解析九宫格推荐横竖屏比例
 * 
 * 优先使用 1:1，回退到模型支持的其他比例。
 * 
 * @returns {AspectRatio} 推荐比例
 */
const resolveTurnaroundAspectRatio = (): AspectRatio => {
  const preferredOrder: AspectRatio[] = ['1:1', '16:9', '9:16'];
  const activeImageModel = getActiveModel('image');
  const supportedRatios =
    activeImageModel?.type === 'image'
      ? activeImageModel.params.supportedAspectRatios
      : undefined;

  if (supportedRatios && supportedRatios.length > 0) {
    for (const ratio of preferredOrder) {
      if (supportedRatios.includes(ratio)) {
        return ratio;
      }
    }
    return supportedRatios[0];
  }

  return '1:1';
};

/**
 * 角色九宫格布局配置
 * 
 * 9个标准视角面板布局定义。
 */
export const CHARACTER_TURNAROUND_LAYOUT = {
  panelCount: 9,
  defaultPanels: [
    { index: 0, viewAngle: '正面', shotSize: '全身', description: '' },
    { index: 1, viewAngle: '正面', shotSize: '半身特写', description: '' },
    { index: 2, viewAngle: '正面', shotSize: '面部特写', description: '' },
    { index: 3, viewAngle: '左侧面', shotSize: '全身', description: '' },
    { index: 4, viewAngle: '右侧面', shotSize: '全身', description: '' },
    { index: 5, viewAngle: '3/4侧面', shotSize: '半身', description: '' },
    { index: 6, viewAngle: '背面', shotSize: '全身', description: '' },
    { index: 7, viewAngle: '仰视', shotSize: '半身', description: '' },
    { index: 8, viewAngle: '俯视', shotSize: '半身', description: '' },
  ],
  viewAngles: ['正面', '左侧面', '右侧面', '3/4左侧', '3/4右侧', '背面', '仰视', '俯视', '斜后方'],
  shotSizes: ['全身', '半身', '半身特写', '面部特写', '大特写'],
  positionLabels: [
    '左上 (Top-Left)', '中上 (Top-Center)', '右上 (Top-Right)',
    '左中 (Middle-Left)', '正中 (Center)', '右中 (Middle-Right)',
    '左下 (Bottom-Left)', '中下 (Bottom-Center)', '右下 (Bottom-Right)'
  ],
};

/**
 * 生成角色九宫格造型描述（AI拆分9个视角）
 * 
 * 根据角色信息和视觉提示词，生成9个不同视角的详细描述。
 * 用于后续生成九宫格参考图。
 * 
 * @param {Character} character - 角色数据
 * @param {string} visualStyle - 视觉风格
 * @param {ArtDirection} [artDirection] - 美术指导文档
 * @param {string} [language='中文'] - 输出语言
 * @param {string} [model='gpt-5.2'] - AI模型
 * @param {AbortSignal} [abortSignal] - 中止信号
 * @returns {Promise<CharacterTurnaroundPanel[]>} 9个面板的描述数组
 * @throws {Error} 生成失败时抛出
 */
export const generateCharacterTurnaroundPanels = async (
  character: Character,
  visualStyle: string,
  artDirection?: ArtDirection,
  language: string = '中文',
  model: string = 'gpt-5.2',
  abortSignal?: AbortSignal
): Promise<CharacterTurnaroundPanel[]> => {
  console.log(`🎭 generateCharacterTurnaroundPanels - 为角色 ${character.name} 生成九宫格造型视角`);
  logScriptProgress(`正在为角色「${character.name}」生成九宫格造型视角描述...`);

  const stylePrompt = getStylePrompt(visualStyle);

  // 构建 Art Direction 注入
  const artDirectionBlock = artDirection ? `
## GLOBAL ART DIRECTION (MANDATORY)
${artDirection.consistencyAnchors}
Color Palette: Primary=${artDirection.colorPalette.primary}, Secondary=${artDirection.colorPalette.secondary}, Accent=${artDirection.colorPalette.accent}
Character Design: Proportions=${artDirection.characterDesignRules.proportions}, Eye Style=${artDirection.characterDesignRules.eyeStyle}
Lighting: ${artDirection.lightingStyle}, Texture: ${artDirection.textureStyle}
` : '';

  const prompt = `You are a character design director for ${visualStyle}.
Create a 3x3 CHARACTER TURNAROUND plan (9 panels) for the SAME character.

${artDirectionBlock}
Character:
- Name: ${character.name}
- Gender: ${character.gender}
- Age: ${character.age}
- Personality: ${character.personality}
- Visual Description: ${character.visualPrompt || 'Not specified'}

Visual Style: ${visualStyle} (${stylePrompt})

Required panel layout (index 0-8):
0 Top-Left: 正面 / 全身
1 Top-Center: 正面 / 半身特写
2 Top-Right: 正面 / 面部特写
3 Middle-Left: 左侧面 / 全身
4 Center: 右侧面 / 全身
5 Middle-Right: 3/4侧面 / 半身
6 Bottom-Left: 背面 / 全身
7 Bottom-Center: 仰视 / 半身
8 Bottom-Right: 俯视 / 半身

Output JSON only:
{
  "panels": [
    { "index": 0, "viewAngle": "正面", "shotSize": "全身", "description": "..." }
  ]
}

Rules:
- Exactly 9 panels, index 0-8 in order
- Keep face/hair/body/clothing/accessories consistent across all panels
- description must be one concise English sentence (10-30 words) with key visible details for that angle`;

  try {
    const buildPanels = (parsed: any): CharacterTurnaroundPanel[] => {
      const built: CharacterTurnaroundPanel[] = [];
      const rawPanels = Array.isArray(parsed.panels) ? parsed.panels : [];
      for (let i = 0; i < 9; i++) {
        const raw = rawPanels[i];
        if (raw) {
          built.push({
            index: i,
            viewAngle: String(raw.viewAngle || CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].viewAngle).trim(),
            shotSize: String(raw.shotSize || CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].shotSize).trim(),
            description: String(raw.description || '').trim(),
          });
        } else {
          built.push({
            ...CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i],
            description: `${character.visualPrompt || character.name}, ${CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].viewAngle} view, ${CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].shotSize}`,
          });
        }
      }
      return built;
    };

    const validatePanels = (items: CharacterTurnaroundPanel[]): string | null => {
      if (items.length !== 9) return `panels 数量错误（${items.length}）`;
      for (const p of items) {
        if (!p.viewAngle || !p.shotSize || !p.description) {
          return `panel ${p.index} 字段缺失`;
        }
        const words = countEnglishWords(p.description);
        if (words < 10 || words > 30) {
          return `panel ${p.index} description 词数为 ${words}，要求 10-30`;
        }
      }
      return null;
    };

    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    let parsed = parseJsonWithRecovery<any>(responseText, {});
    let panels = buildPanels(parsed);
    let validationError = validatePanels(panels);

    if (validationError) {
      const repairPrompt = `${prompt}

Your previous output failed validation (${validationError}).
Rewrite and output JSON again with these strict rules:
1) panels must be exactly 9 items (index 0-8 in order)
2) each panel must include non-empty viewAngle, shotSize, description
3) each description must be ONE English sentence, 10-30 words
4) output JSON only, no explanation`;
      const repairedText = await retryOperation(
        () => chatCompletion(repairPrompt, model, 0.3, 4096, 'json_object', 600000, abortSignal),
        3,
        2000,
        abortSignal
      );
      parsed = parseJsonWithRecovery<any>(repairedText, {});
      panels = buildPanels(parsed);
      validationError = validatePanels(panels);
      if (validationError) {
        throw new Error(`角色九宫格视角描述校验失败：${validationError}`);
      }
    }

    console.log(`✅ 角色 ${character.name} 九宫格造型视角描述生成完成`);
    logScriptProgress(`角色「${character.name}」九宫格视角描述生成完成`);
    return panels;
  } catch (error: any) {
    console.error(`❌ 角色 ${character.name} 九宫格视角描述生成失败:`, error);
    logScriptProgress(`角色「${character.name}」九宫格视角描述生成失败`);
    throw error;
  }
};

/**
 * 生成角色九宫格造型图片
 * 
 * 将9个视角描述合成为一张3x3九宫格参考图。
 * 
 * @param {Character} character - 角色数据
 * @param {CharacterTurnaroundPanel[]} panels - 9个面板的描述
 * @param {string} visualStyle - 视觉风格
 * @param {string} [referenceImage] - 角色参考图
 * @param {ArtDirection} [artDirection] - 美术指导文档
 * @returns {Promise<string>} 九宫格图片Data URL
 * @throws {Error} 生成失败时抛出
 */
export const generateCharacterTurnaroundImage = async (
  character: Character,
  panels: CharacterTurnaroundPanel[],
  visualStyle: string,
  referenceImage?: string,
  artDirection?: ArtDirection
): Promise<string> => {
  console.log(`🖼️ generateCharacterTurnaroundImage - 为角色 ${character.name} 生成九宫格造型图片`);
  logScriptProgress(`正在为角色「${character.name}」生成九宫格造型图片...`);

  const stylePrompt = getStylePrompt(visualStyle);
  const characterSummary = character.visualPrompt || `${character.gender}, ${character.age}, ${character.personality}`;

  // 构建九宫格图片生成提示词
  const panelDescriptions = panels.map((p, idx) => {
    const position = CHARACTER_TURNAROUND_LAYOUT.positionLabels[idx];
    return `Panel ${idx + 1} (${position}): [${p.viewAngle} / ${p.shotSize}] - ${p.description}`;
  }).join('\n');

  const artDirectionSuffix = artDirection
    ? `\nArt Direction: ${artDirection.consistencyAnchors}\nLighting: ${artDirection.lightingStyle}\nTexture: ${artDirection.textureStyle}`
    : '';

  const prompt = `Create ONE character turnaround/reference sheet in a 3x3 grid (9 equal panels with thin white separators).
All panels must show the SAME character; only view angle and camera distance change.

Visual Style: ${visualStyle} (${stylePrompt})
Character: ${character.name} - ${characterSummary}

Panels (left to right, top to bottom):
${panelDescriptions}

Constraints:
- Output one single 3x3 grid image only
- Keep face, hair, body, clothing, and accessories consistent across all panels
- Keep lighting/color style consistent and use a clean neutral background
- Each panel should be clear, reference-quality, and well composed${artDirectionSuffix}

Top priority: the character must look like the same person in all 9 panels.`;

  // 收集参考图片
  const referenceImages: string[] = [];
  if (referenceImage) {
    referenceImages.push(referenceImage);
  } else if (character.referenceImage) {
    referenceImages.push(character.referenceImage);
  }

  try {
    // 优先使用 1:1 生成九宫格；若当前模型不支持则自动回退到支持的比例。
    const turnaroundAspectRatio = resolveTurnaroundAspectRatio();
    const imageUrl = await generateImage(
      prompt,
      referenceImages,
      turnaroundAspectRatio,
      false,
      false,
      '',
      { referencePackType: 'character' }
    );
    console.log(`✅ 角色 ${character.name} 九宫格造型图片生成完成`);
    logScriptProgress(`角色「${character.name}」九宫格造型图片生成完成`);
    return imageUrl;
  } catch (error: any) {
    console.error(`❌ 角色 ${character.name} 九宫格造型图片生成失败:`, error);
    logScriptProgress(`角色「${character.name}」九宫格造型图片生成失败`);
    throw error;
  }
};
