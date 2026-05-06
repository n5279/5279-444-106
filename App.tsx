import React, { useState, useEffect, useRef } from 'react';
import { ImageUploader } from './components/ImageUploader';
import { GeneratedView } from './components/GeneratedView';
import { AEPPanel } from './components/AEPPanel';
import { PromptBuilder } from './components/PromptBuilder';
import { HistoryModal } from './components/HistoryModal';
import { SvgPreviewer } from './components/SvgPreviewer';
import { 
  Wand2, Settings2, Trash2, Loader2, FileText, Plus, Save, X, 
  Brain, Database, History, Sparkles, UserCircle, BookOpen,
  CheckSquare, Square, PlusCircle, Key, Languages, Pause, Play,
  ChevronDown, ChevronUp, ScanFace, Tag, Maximize2, Minimize2, MinusCircle, ArrowDownUp
} from './components/Icons';
import { generateEditedImage, generateImageDescription, rewritePrompt, analyzeImageAEP, rewritePromptWithAEP, measureImagePixels } from './services/geminiService';
import { dbService, MAX_STORAGE_BYTES } from './services/dbService';
import { ImageAttachment, UIAspRatioOption, Resolution, GeneratedResult, ModelType, SupportedAspectRatio, PromptTemplate, HistoryItem, ProcessingChannel, AEPData, GenerationTask, MAX_HISTORY_TASKS } from './types';

const API_SUPPORTED_ASPECT_RATIOS = new Set<SupportedAspectRatio>([
  '1:1', '3:4', '4:3', '9:16', '16:9'
]);

const PRESET_0 = `画面重绘，删除画面中的水印。`;
const PRESET_1 = `保留整体产品造型材质，颜色。光影，造型不变，准确识别并不改变产品按钮以及标识，生成白背景，生成1%产品底部浅灰阴影。背景不要出现灰度的背景，必须为白色背景。`;
const PRESET_2 = `图1的全部产品套用图2的 材质，保留图1整体细节与外观，保留产品比例与透视不变。 光影，造型不变，生成1%浅灰阴影。 The product in Figure 1 adopts the material of Figure 2, retaining the overall details and appearance of Figure 1, while keeping the product's proportion and perspective unchanged. Light and shadow, the shape remains unchanged, generating a 1% light gray shadow.`;
const PRESET_3 = `将窗口1沙发置入到窗口2的场景中，保持窗口1产品不变。删除窗口2左下角、右下角单人沙发、地毯上茶几，按沙发调性更换挂画、边角茶几配饰，地毯为简单款式且完全下压于沙发，自然柔和光线`;
const PRESET_4 = `请根据上传的参考图生成一张专业的六视图。
要求：
1. 以六视图正交投影网格 (2x3) 呈现。
2. 网格排列：顶行 (左-右) 严格正左侧侧视图、严格正视图、严格正右侧侧视图；底行 (左-右) 严格左 45° 视图、严格后视图、严格右 45° 视图。
3. 对于所有视图：严格的正交透视，相机严格水平，严格的平视角度，零度仰角。没有自上而下的透视，没有下降的角度，绝对没有俯视图。
4. 仅在干净白色背景上。
5. 参考上传图样模板的相机角度以实现严格的正交性。
6. 准确识别沙发产品与准确标记沙发的。
特别注意：
1. 比例一致性：严格保持正视图宽度与侧视图深度的比例一致。侧视图绝对不能画窄，否则会导致45°视图空间被压缩变形。
2. 结构完整性：准确识别并保留原图的座包数量。例如3人位沙发必须有至少2条明显的垂直分割缝线，绝不能在45°视图中将3人位画成2人位。`;
const PRESET_5 = `窗口1沙发的精确黑白专利风格线稿，以六视图正交投影网格 (2x3) 呈现。（网格排列：顶行 (左-右) 严格正左侧侧视图、严格正视图、严格正右侧侧视图；底行 (左-右) 严格左 45° 视图、严格后视图、严格右 45° 视图）。（对于所有视图：严格的正交透视，相机严格水平，严格的平视角度，零度仰角。没有自上而下的透视，没有下降的角度，绝对没有俯视图）。仅在干净白色背景上的线稿。（参考窗口2 的相机角度以实现严格的正交性）。准确识别窗口1沙发产品与准确标记窗口1沙发的尺寸。
特别注意（基于MW_PRO_4K_260311_1025标准）：
1. 比例一致性：严格保持正视图宽度与侧视图深度的比例一致。侧视图绝对不能画窄，否则会导致45°视图空间被压缩变形。
2. 结构完整性：准确识别并保留原图的座包数量。例如3人位沙发必须有至少2条明显的垂直分割缝线，绝不能在45°视图中将3人位画成2人位。`;
const PRESET_6 = `为窗口创建产品符合调性的场景图。`;

const DEFAULT_ROLE = "Technical Illustrator";
const MAX_TEMPLATES = 50;

const sanitizeModelId = (value: string, fallback: string) => {
  const raw = (value || fallback || '').trim().replace(/^models\//i, '').replace(/^\/+/, '');
  return raw || fallback;
};

const sanitizeGeminiModelId = (value: string, fallback: string) => {
  const sanitized = sanitizeModelId(value, fallback);
  const match = sanitized.match(/(?:google\/)?gemini-[a-z0-9.\-]+(?:-preview)?/i);
  return (match?.[0] || sanitized || fallback).trim();
};

const INITIAL_CHANNELS: ProcessingChannel[] = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    name: `产品通道 ${i + 1}`,
    images: [],
    isEnabled: i === 0,
    status: 'idle',
    result: null,
    error: undefined
}));

// 1. 定义全局比例常数
const REFERENCE_WIDTH_MM = 2820; // 基准宽度
const REFERENCE_PX_2K = 357;     // 2K下对应的像素宽度
const K_FACTOR_2K = 7.9;         // 7.9mm/px

/**
 * 核心逻辑：将物理尺寸转化为网格占比像素
 */
const calculateSofaGrid = (w: number, d: number, resolution: Resolution) => {
  // 1K is roughly half of 2K, 4K is double 2K.
  // The user prompt says: "4K 下的像素密度是 2K 的两倍，因此 K 系数需要减半以保持物理尺寸一致"
  let k = K_FACTOR_2K;
  if (resolution === '4K') k = K_FACTOR_2K / 2;
  if (resolution === '1K') k = K_FACTOR_2K * 2; // Assuming 1K is half the resolution of 2K
  if (resolution === '512px') k = K_FACTOR_2K * 4; // Assuming 512px is half of 1K
  
  return {
    wPx: Math.round(w / k),
    dPx: Math.round(d / k),
    // 45°视图投影宽度计算，防止空间挤压导致座包丢失
    isoPx: Math.round((w * 0.707 + d * 0.707) / k),
    unit: `1px ≈ ${k.toFixed(2)}mm`
  };
};

const getSofaPrompt = (dimensions: any, seatCount: number, isRatioLocked: boolean, show6View: boolean) => {
  if (!show6View) {
    return `Single high-quality perspective view of the product.
    Hard Constraint: Maintain ${seatCount} cushions. Each cushion must be separated by distinct vertical lines.`;
  }

  // 1. 基础骨架定义
  const baseStructure = `Create a 2x3 grid showing 6 orthographic and perspective views of the product.
    Top Row (Left to Right): 
    1. Strict Left Profile (Orthographic, sofa facing right).
    2. Strict Front View (Orthographic, sofa facing directly forward).
    3. Strict Right Profile (Orthographic, sofa facing left).
    Bottom Row (Left to Right):
    1. Strict Left 45 degree perspective (Showing front and left side).
    2. Strict Back View (Orthographic, sofa facing away).
    3. Strict Right 45 degree perspective (Showing front and right side).
    
    CRITICAL ANGLE REQUIREMENT: For all views, use strict orthographic perspective, camera strictly horizontal, strict eye-level angle, zero degree elevation. NO top-down perspective, NO downward angle, ABSOLUTELY NO bird's-eye view. Reference the camera angle of the uploaded pattern template to achieve strict orthogonality.`;

  // 2. 物理尺寸约束
  const noTextInstruction = `CRITICAL: DO NOT draw any dimension lines, text labels, measurement arrows, or technical annotations on the image. The image must be a clean line art without any overlaid text or lines.`;
  const ratioD = (dimensions.depth / dimensions.width * 100).toFixed(1);
  const ratioH = (dimensions.height / dimensions.width * 100).toFixed(1);

  const dimConstraint = `[PARAMETRIC MODE] 
      Primary Anchor: Width ${dimensions.width}mm.
      
      // 强制六视图比例对齐
      - Front View: Base reference width.
      - Side View: Draw the side view such that its pixel width is exactly ${ratioD}% (${dimensions.depth}/${dimensions.width}) of the front view width. Do not hallucinate depth.
      - Height: Draw the height such that its pixel height is exactly ${ratioH}% (${dimensions.height}/${dimensions.width}) of the front view width.
      
      // 标注层指示
      ${noTextInstruction}`;

  // 3. 模式特定逻辑
  return `[MODE: PATENT LINE ART]
    ${baseStructure}
    ${dimConstraint}
    Style: Clean black lines, white background, no shading, patent drawing standard.
    Hard Constraint: Maintain ${seatCount} cushions. Each cushion must be separated by distinct vertical lines.
    Technical: Use precise geometric edge following for accurate structure.`;
};

const App: React.FC = () => {
  const [channels, setChannels] = useState<ProcessingChannel[]>(INITIAL_CHANNELS);
  const [sceneImages, setSceneImages] = useState<ImageAttachment[]>([]);
  const [isSceneEnabled, setIsSceneEnabled] = useState(true);
  const [generationHistory, setGenerationHistory] = useState<GenerationTask[]>([]);
  const [prompt, setPrompt] = useState<string>(PRESET_0);
  
  const [assistantRole, setAssistantRole] = useState(DEFAULT_ROLE);
  const [assistantIdea, setAssistantIdea] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewriteSuccess, setRewriteSuccess] = useState(false);

  const [aspectRatio, setAspectRatio] = useState<UIAspRatioOption | string>('Auto'); 
  const [customAspectRatio, setCustomAspectRatio] = useState<string>('');
  const [seed, setSeed] = useState<number | undefined>(undefined);
  const [resolution, setResolution] = useState<Resolution>('2K');
  const [model, setModel] = useState<ModelType>('gemini-3.1-flash-image-preview');
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isChannelsCollapsed, setIsChannelsCollapsed] = useState(false);
  const pausedRef = useRef(false);
  
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showThirdPartySettings, setShowThirdPartySettings] = useState(false);
  const [thirdPartyBaseUrlInput, setThirdPartyBaseUrlInput] = useState(localStorage.getItem('THIRD_PARTY_BASE_URL') || '');
  const [thirdPartyApiKeyInput, setThirdPartyApiKeyInput] = useState(localStorage.getItem('THIRD_PARTY_API_KEY') || '');
  const [thirdPartyGptTextModelInput, setThirdPartyGptTextModelInput] = useState(localStorage.getItem('THIRD_PARTY_GPT_TEXT_MODEL') || 'gpt-5');
  const [thirdPartyGptImageModelInput, setThirdPartyGptImageModelInput] = useState(localStorage.getItem('THIRD_PARTY_GPT_IMAGE_MODEL') || 'gpt-image-1');
  const [thirdPartyGeminiFastModelInput, setThirdPartyGeminiFastModelInput] = useState(localStorage.getItem('THIRD_PARTY_GEMINI_FAST_MODEL') || 'gemini-2.5-flash-image');
  const [thirdPartyGeminiStandardModelInput, setThirdPartyGeminiStandardModelInput] = useState(localStorage.getItem('THIRD_PARTY_GEMINI_STANDARD_MODEL') || 'gemini-3.1-flash-image-preview');
  const [thirdPartyGeminiProModelInput, setThirdPartyGeminiProModelInput] = useState(localStorage.getItem('THIRD_PARTY_GEMINI_PRO_MODEL') || 'gemini-3-pro-image-preview');
  const [showGeminiSettings, setShowGeminiSettings] = useState(false);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState(localStorage.getItem('GEMINI_API_KEY') || '');
  const [geminiBaseUrlInput, setGeminiBaseUrlInput] = useState(localStorage.getItem('GEMINI_API_BASE_URL') || '');
  const [geminiApiVersionInput, setGeminiApiVersionInput] = useState(localStorage.getItem('GEMINI_API_VERSION') || 'v1beta');
  const [showBailianSettings, setShowBailianSettings] = useState(false);
  const [bailianKeyInput, setBailianKeyInput] = useState(localStorage.getItem('BAILIAN_API_KEY') || '');
  const [bailianImageModelInput, setBailianImageModelInput] = useState(localStorage.getItem('BAILIAN_IMAGE_MODEL') || 'wanx-v1');
  const [useBailian, setUseBailian] = useState(localStorage.getItem('USE_BAILIAN') === 'true');

  const [showCustomAPISettings, setShowCustomAPISettings] = useState(false);
  const [customAPIKeyInput, setCustomAPIKeyInput] = useState(localStorage.getItem('GPT_API_KEY') || localStorage.getItem('CUSTOM_API_KEY') || '');
  const [customAPIBaseUrlInput, setCustomAPIBaseUrlInput] = useState(localStorage.getItem('GPT_API_BASE_URL') || localStorage.getItem('CUSTOM_API_BASE_URL') || 'https://api.openai.com/v1');
  const [customAPIImageModelInput, setCustomAPIImageModelInput] = useState(localStorage.getItem('GPT_IMAGE_MODEL') || localStorage.getItem('CUSTOM_API_IMAGE_MODEL') || 'gpt-image-1');
  const [customAPITextModelInput, setCustomAPITextModelInput] = useState(localStorage.getItem('GPT_TEXT_MODEL') || 'gpt-5');
  const [useCustomAPI, setUseCustomAPI] = useState(localStorage.getItem('USE_CUSTOM_API') === 'true');
  const hasThirdPartyGateway = Boolean(thirdPartyBaseUrlInput.trim() && thirdPartyApiKeyInput.trim());

  useEffect(() => {
    localStorage.setItem('USE_BAILIAN', useBailian.toString());
  }, [useBailian]);

  useEffect(() => {
    localStorage.setItem('USE_CUSTOM_API', useCustomAPI.toString());
  }, [useCustomAPI]);

  useEffect(() => {
    if (model !== 'gpt-premium' && localStorage.getItem('USE_CUSTOM_API') === 'true') {
      localStorage.setItem('USE_CUSTOM_API', 'false');
      setUseCustomAPI(false);
    }
  }, [model]);

  useEffect(() => {
    const migrateModel = (
      storageKey: string,
      currentValue: string,
      setter: (value: string) => void,
      fallbackValue: string,
      legacyValues: string[]
    ) => {
      const sanitizedValue = sanitizeGeminiModelId(currentValue, fallbackValue);
      if (!currentValue || legacyValues.includes(currentValue) || sanitizedValue !== currentValue) {
        localStorage.setItem(storageKey, sanitizedValue || fallbackValue);
        setter(sanitizedValue || fallbackValue);
      }
    };

    migrateModel(
      'THIRD_PARTY_GEMINI_FAST_MODEL',
      localStorage.getItem('THIRD_PARTY_GEMINI_FAST_MODEL') || thirdPartyGeminiFastModelInput,
      setThirdPartyGeminiFastModelInput,
      'gemini-2.5-flash-image',
      ['google/gemini-2.5-flash-image-preview', 'gemini-2.5-flash-image-preview']
    );
    migrateModel(
      'THIRD_PARTY_GEMINI_STANDARD_MODEL',
      localStorage.getItem('THIRD_PARTY_GEMINI_STANDARD_MODEL') || thirdPartyGeminiStandardModelInput,
      setThirdPartyGeminiStandardModelInput,
      'gemini-3.1-flash-image-preview',
      ['google/gemini-2.5-flash-image-preview', 'gemini-2.5-flash-image-preview']
    );
    migrateModel(
      'THIRD_PARTY_GEMINI_PRO_MODEL',
      localStorage.getItem('THIRD_PARTY_GEMINI_PRO_MODEL') || thirdPartyGeminiProModelInput,
      setThirdPartyGeminiProModelInput,
      'gemini-3-pro-image-preview',
      ['google/gemini-2.5-pro-image-preview', 'gemini-2.5-pro-image-preview']
    );

    const currentTextModel = localStorage.getItem('THIRD_PARTY_GPT_TEXT_MODEL') || thirdPartyGptTextModelInput;
    const sanitizedTextModel = sanitizeModelId(currentTextModel || '', 'gpt-5');
    if (!currentTextModel || currentTextModel !== sanitizedTextModel) {
      localStorage.setItem('THIRD_PARTY_GPT_TEXT_MODEL', sanitizedTextModel);
      setThirdPartyGptTextModelInput(sanitizedTextModel);
    }

    const currentImageModel = localStorage.getItem('THIRD_PARTY_GPT_IMAGE_MODEL') || thirdPartyGptImageModelInput;
    const sanitizedImageModel = sanitizeModelId(currentImageModel || '', 'gpt-image-1');
    if (!currentImageModel || currentImageModel !== sanitizedImageModel) {
      localStorage.setItem('THIRD_PARTY_GPT_IMAGE_MODEL', sanitizedImageModel);
      localStorage.setItem('GPT_IMAGE_MODEL', sanitizedImageModel);
      setThirdPartyGptImageModelInput(sanitizedImageModel);
      setCustomAPIImageModelInput(sanitizedImageModel);
    }
  }, []);
  const [showLibrary, setShowLibrary] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [storageUsed, setStorageUsed] = useState(0);

  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');

  const [dimensions, setDimensions] = useState({ width: 2820, depth: 1000, height: 900 });
  const [isRatioLocked, setIsRatioLocked] = useState(false);
  const [seatCount, setSeatCount] = useState(3);
  const [showDimensionControls, setShowDimensionControls] = useState(false);

  // AEP State
  const [aepData, setAepData] = useState<AEPData | null>(null);
  const [showAEPPanel, setShowAEPPanel] = useState(false);
  const [isAepPanelPinned, setIsAepPanelPinned] = useState(true); // Default pinned
  const [promptMode, setPromptMode] = useState<'auto' | 'manual'>('auto');
  const [isPromptExpanded, setIsPromptExpanded] = useState(false);
  const [visibleChannelCount, setVisibleChannelCount] = useState(1);
  const [showPromptBuilder, setShowPromptBuilder] = useState(false);
  const [isDeepThinking, setIsDeepThinking] = useState(false);
  const [namingPreset, setNamingPreset] = useState<'standard' | 'detailed' | 'custom'>('detailed');
  const [customPrefix, setCustomPrefix] = useState('');
  
  // Check if current depth deviates significantly from AI estimate
  const isDepthDeviating = aepData?.dimensionEstimate && 
    Math.abs(dimensions.depth - aepData.dimensionEstimate.estD) / aepData.dimensionEstimate.estD > 0.2;
  
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Handle dimension changes with ratio lock
  const handleDimensionChange = (field: 'width' | 'depth' | 'height', value: number) => {
    if (isRatioLocked && field === 'width') {
      setDimensions({
        width: value,
        depth: Math.round(value * 0.375),
        height: Math.round(value * 0.303)
      });
    } else {
      setDimensions(prev => ({ ...prev, [field]: value }));
    }
  };

  useEffect(() => {
    if (promptMode === 'auto') {
      const basePrompt = getSofaPrompt(dimensions, seatCount, isRatioLocked, showDimensionControls);
      if (aepData) {
        // Debounce the rewrite to avoid spamming the API on every keystroke
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(async () => {
            setIsRewriting(true);
            try {
                const newPrompt = await rewritePromptWithAEP(basePrompt, aepData, model, isDeepThinking, () => {}, showDimensionControls);
                setPrompt(newPrompt);
            } catch (e) {
                console.error(e);
            } finally {
                setIsRewriting(false);
                debounceTimerRef.current = null;
            }
        }, 800);
      } else {
        setPrompt(basePrompt);
      }
    }
  }, [dimensions, seatCount, isRatioLocked, promptMode, aepData, isDeepThinking, showDimensionControls]);

  const handleEditTemplate = (t: PromptTemplate, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTemplateId(t.id);
    setEditingContent(t.content);
  };

  const saveEditedTemplate = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const template = templates.find(t => t.id === id);
    if (template) {
        const updated = { ...template, content: editingContent };
        await dbService.saveTemplate(updated);
        setTemplates(prev => prev.map(t => t.id === id ? updated : t));
    }
    setEditingTemplateId(null);
  };

  const [isNamingTemplate, setIsNamingTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');

  useEffect(() => {
    const initData = async () => {
      try {
        await dbService.init();
        refreshTemplates();
        refreshStorageStats();
      } catch (e) {
        console.error("Failed to init DB", e);
      }
    };
    initData();
  }, []);

  useEffect(() => { pausedRef.current = isPaused; }, [isPaused]);

  const refreshTemplates = async () => {
    const t = await dbService.getTemplates();
    
    // Define all system presets
    const systemPresets: PromptTemplate[] = [
         { id: 'p0', name: '起手式：画面重绘', content: PRESET_0, role: DEFAULT_ROLE, timestamp: Date.now() + 6 },
         { id: 'p1', name: '1. 去背提示词', content: PRESET_1, role: DEFAULT_ROLE, timestamp: Date.now() + 5 },
         { id: 'p2', name: '2. 换材质', content: PRESET_2, role: DEFAULT_ROLE, timestamp: Date.now() + 4 },
         { id: 'p3', name: '3. 家具融合', content: PRESET_3, role: DEFAULT_ROLE, timestamp: Date.now() + 3 },
         { id: 'p4', name: '4. 产品六视图', content: PRESET_4, role: DEFAULT_ROLE, timestamp: Date.now() + 2 },
         { id: 'p5', name: '5. 线稿六视图', content: PRESET_5, role: 'Technical Illustrator', timestamp: Date.now() + 1 },
         { id: 'p6', name: '6. 场景创建', content: PRESET_6, role: DEFAULT_ROLE, timestamp: Date.now() },
    ];

    // Check and add missing system presets or update existing ones if content changed
    let hasUpdates = false;
    for (const preset of systemPresets) {
        const existingIndex = t.findIndex(existing => existing.id === preset.id);
        if (existingIndex === -1) {
            await dbService.saveTemplate(preset);
            t.push(preset);
            hasUpdates = true;
        } else if (t[existingIndex].content !== preset.content || t[existingIndex].name !== preset.name || t[existingIndex].role !== preset.role) {
            // Update existing system preset with new content, name, or role
            const updatedPreset = { ...t[existingIndex], content: preset.content, name: preset.name, role: preset.role };
            await dbService.saveTemplate(updatedPreset);
            t[existingIndex] = updatedPreset;
            hasUpdates = true;
        }
    }

    const sorted = t.sort((a, b) => {
        const aIsSystem = a.id.startsWith('p');
        const bIsSystem = b.id.startsWith('p');
        if (aIsSystem && bIsSystem) {
            // Sort system presets by id (p0, p1, p2...)
            return a.id.localeCompare(b.id);
        }
        if (aIsSystem) return -1;
        if (bIsSystem) return 1;
        return b.timestamp - a.timestamp;
    });
    setTemplates(sorted);
  };

  const refreshStorageStats = async () => {
    const stats = await dbService.getStorageStats();
    setStorageUsed(stats.usedBytes);
    setHistoryItems(await dbService.getHistory());
  };

  const getModelDisplayName = () => {
    if (model === 'gpt-premium') return 'GPT-PREMIUM';
    if (model.includes('lite')) return '3.1-LITE';
    if (model.includes('pro')) return '3-PRO';
    if (model.includes('flash')) return '3.1-FLASH';
    return model.replace('gemini-', '').toUpperCase();
  };

  const handleApiKeySettings = async () => {
    setShowGeminiSettings(true);
  };

  const handleAuthError = async (err: any) => {
      const msg = err.message || err.toString();
      if (msg.includes('403') || msg.includes('401') || msg.includes('API Key not found')) {
          setShowGeminiSettings(true);
          return true;
      }
      return false;
  };

  const updateChannel = (id: number, updates: Partial<ProcessingChannel>) => {
      setChannels(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c));
  };

  const updateTask = (taskId: string, updates: Partial<GenerationTask>) => {
      setGenerationHistory(prev => prev.map(t => t.id === taskId ? { ...t, ...updates } : t));
  };

  const handleDeleteTask = (taskId: string) => {
      setGenerationHistory(prev => prev.filter(t => t.id !== taskId));
  };

  const handleAnalyzeAEP = async () => {
    const activeChannel = channels.find(c => c.isEnabled && c.images.length > 0);
    if (!activeChannel || activeChannel.images.length === 0) {
      setError("请先上传产品图片 (Please upload product images first)");
      return;
    }
    
    setIsThinking(true);
    try {
      const data = await analyzeImageAEP(activeChannel.images[0], model, isDeepThinking, (msg) => console.log(msg));
      setAepData(data);
      
      // Apply dimension estimates if available
      if (data.dimensionEstimate) {
          setDimensions({
              width: data.dimensionEstimate.estW,
              depth: data.dimensionEstimate.estD,
              height: data.dimensionEstimate.estH
          });
          if (data.dimensionEstimate.confidence > 0.8) {
              setIsRatioLocked(true);
          }
      }

      setShowAEPPanel(true);
      setPromptMode('auto');
      setShowDimensionControls(false);
      // The useEffect will automatically handle rewriting the prompt with the new AEP data
    } catch (e: any) {
      setError("AEP Analysis failed: " + e.message);
    } finally {
      setIsThinking(false);
    }
  };

  const handleAEPUpdate = async (newData: AEPData) => {
    setAepData(newData);
    // The useEffect will automatically handle rewriting the prompt with the new AEP data
  };

  // --- NEW: RESULT FEEDBACK LOOP ---
  const handleSetAsReference = (imageUrl: string) => {
    // Extract MIME type and base64 data safely
    const mimeMatch = imageUrl.match(/data:(.*?);base64/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
    const base64Data = imageUrl.includes(',') ? imageUrl.split(',')[1] : imageUrl;

    // Create new ImageAttachment from the generated image URL (base64)
    const newImageId = crypto.randomUUID();
    const newImage: ImageAttachment = {
        id: newImageId,
        previewUrl: imageUrl,
        base64Data: base64Data,
        mimeType: mimeType,
        width: 1024, // Default or placeholder, will be updated if needed
        height: 1024,
        isAiOptimized: true
    };

    // Update Channel 1
    setChannels(prev => prev.map(c => {
        if (c.id === 1) {
            // Backup existing images if they are not already backups (or just store the first one as original)
            // For simplicity, we attach the *first* original image as backup to the new image
            // if the current image is NOT already optimized.
            
            const currentImages = c.images;
            let originalBackup: ImageAttachment | undefined;

            if (currentImages.length > 0) {
                // If the current image is already optimized, keep its backup. 
                // If not, the current image IS the original.
                if (currentImages[0].isAiOptimized) {
                    originalBackup = currentImages[0].originalBackup;
                } else {
                    originalBackup = currentImages[0];
                }
            }

            if (originalBackup) {
                newImage.originalBackup = originalBackup;
            }

            return {
                ...c,
                images: [newImage], // Replace with the single optimized image
                isEnabled: true
            };
        }
        return c;
    }));
  };

  const handleRestoreOriginal = (imageId: string) => {
    setChannels(prev => prev.map(c => {
        // Find the channel containing this image
        if (c.images.some(img => img.id === imageId)) {
            const imageToRestore = c.images.find(img => img.id === imageId);
            if (imageToRestore && imageToRestore.isAiOptimized && imageToRestore.originalBackup) {
                // Restore the original backup
                return {
                    ...c,
                    images: [imageToRestore.originalBackup]
                };
            }
        }
        return c;
    }));
  };

  // --- NEW: DISTRIBUTION LOGIC FOR PRODUCT CHANNELS ---
  const handleImagesAddedToChannel = (targetId: number, newImages: ImageAttachment[]) => {
    if (newImages.length === 0) return;

    // If only one image is added, just append it normally to the target channel
    if (newImages.length === 1) {
      setChannels(prev => prev.map(c => 
        c.id === targetId 
          ? { ...c, images: [...c.images, ...newImages], isEnabled: true } 
          : c
      ));
      return;
    }

    // If multiple images are added, distribute them across channels starting from targetId
    setChannels(prev => {
      const newChannels = [...prev];
      const startIndex = newChannels.findIndex(c => c.id === targetId);
      
      newImages.forEach((img, idx) => {
        const currentChannelIdx = startIndex + idx;
        if (currentChannelIdx < newChannels.length) {
          newChannels[currentChannelIdx] = {
            ...newChannels[currentChannelIdx],
            images: [...newChannels[currentChannelIdx].images, img],
            isEnabled: true // Auto-enable the channel when it receives an image
          };
        }
      });
      return newChannels;
    });
    
    // Update visible count to ensure all populated channels are shown
    const startIndex = targetId - 1;
    const maxChannelIndexUsed = Math.min(startIndex + newImages.length - 1, 5); // Max 6 channels (0-5)
    setVisibleChannelCount(prev => Math.max(prev, maxChannelIndexUsed + 1));
  };

  const handleLoadTemplate = (t: PromptTemplate) => {
    setPrompt(t.content);
    if (t.role) setAssistantRole(t.role);
    setShowLibrary(false);
  };

  const handleSaveCurrentToLibrary = async () => {
    if (!prompt.trim()) return;
    if (templates.length >= MAX_TEMPLATES) {
        setError(`预设库已满（上限 ${MAX_TEMPLATES} 组），请先删除部分旧预设。`);
        return;
    }
    setIsNamingTemplate(true);
  };

  const confirmSaveTemplate = async () => {
      if (!newTemplateName.trim()) return;
      const newT: PromptTemplate = {
          id: crypto.randomUUID(),
          name: newTemplateName,
          content: prompt,
          role: assistantRole,
          timestamp: Date.now()
      };
      await dbService.saveTemplate(newT);
      setIsNamingTemplate(false);
      setNewTemplateName('');
      refreshTemplates();
  };

  const handleDeleteTemplate = async (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      await dbService.deleteTemplate(id);
      refreshTemplates();
  };

  const handleSmartPrompt = async () => {
    const activeChannel = channels.find(c => c.isEnabled && c.images.length > 0);
    if (!activeChannel && !assistantIdea.trim()) {
      setError("Please provide context or images.");
      return;
    }
    setIsThinking(true);
    try {
       const promptResult = await generateImageDescription(assistantRole, assistantIdea, activeChannel?.images || [], isSceneEnabled ? sceneImages : [], isDeepThinking, () => {});
       setPrompt(promptResult);
    } catch (e: any) {
      if (!(await handleAuthError(e))) setError("Assistant error: " + e.message);
    } finally { setIsThinking(false); }
  };

  const handleRewritePrompt = async () => {
      if (!prompt.trim()) return;
      setIsRewriting(true);
      try {
          const optimized = await rewritePrompt(prompt, isDeepThinking, () => {});
          setPrompt(optimized);
          setRewriteSuccess(true);
          setTimeout(() => setRewriteSuccess(false), 3000);
      } catch (e: any) { await handleAuthError(e); } finally { setIsRewriting(false); }
  };

  const processTaskGeneration = async (task: GenerationTask) => {
    const channel = channels.find(c => c.id === task.channelId);
    if (!channel) return;
    const primaryProductChannel = channels.find(c => c.id === 1) || null;
    const primaryProductImages = primaryProductChannel?.images || [];
    const mergeUniqueImages = (...groups: ImageAttachment[][]) => {
      const seen = new Set<string>();
      return groups.flat().filter((image) => {
        const key = image.id || image.previewUrl || image.base64Data.slice(0, 64);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    const hasPrimaryProductReference = primaryProductImages.length > 0;
    const generationPrompt = hasPrimaryProductReference
      ? `${prompt}\n\n[PRIMARY PRODUCT REFERENCE]\nUse the image(s) from 产品通道 1 as the authoritative product reference. Preserve the core product silhouette, seat count, proportions, upholstery segmentation, structure, and visible design language from 产品通道 1. Any other attached images are supplementary only and must not override 产品通道 1.`
      : prompt;
    
    let finalAspectRatio = aspectRatio;

    if (aspectRatio === 'Custom') {
        finalAspectRatio = customAspectRatio;
    } else if (aspectRatio === 'Auto') {
        const ratioReferenceImages = hasPrimaryProductReference ? mergeUniqueImages(primaryProductImages, channel.images) : channel.images;
        const imgCount = ratioReferenceImages.length;
        if (imgCount > 1) {
            if (imgCount === 2) finalAspectRatio = '16:9';
            else if (imgCount === 3) finalAspectRatio = '4:3';
            else if (imgCount === 4) finalAspectRatio = '1:1';
            else finalAspectRatio = '3:4'; 
        } else {
            const ref = ratioReferenceImages[0] || null;
            if (ref?.width && ref?.height) {
                const ratio = ref.width / ref.height;
                const supported = [{ id: '1:1', val: 1 }, { id: '3:4', val: 0.75 }, { id: '4:3', val: 1.33 }, { id: '9:16', val: 0.56 }, { id: '16:9', val: 1.77 }];
                finalAspectRatio = supported.reduce((prev, curr) => Math.abs(curr.val - ratio) < Math.abs(prev.val - ratio) ? curr : prev).id as SupportedAspectRatio;
            } else {
                finalAspectRatio = '1:1';
            }
        }
    }

    try {
        const inputImages = isSceneEnabled
          ? mergeUniqueImages(primaryProductImages, channel.images, sceneImages)
          : mergeUniqueImages(primaryProductImages, channel.images);
        let finalResult = await generateEditedImage(generationPrompt, inputImages, finalAspectRatio, resolution, model, seed, () => {});
        let finalPrompt = generationPrompt;
        let measurements;
        let isBetaRedraw = false;

        if (showDimensionControls) {
          try {
            measurements = await measureImagePixels(finalResult, dimensions.width, () => {});
            
            // Beta Phase: Data Alignment & Secondary Redraw
            if (measurements) {
              const depthDev = Math.abs(measurements.calculatedD - dimensions.depth) / dimensions.depth;
              const heightDev = Math.abs(measurements.calculatedH - dimensions.height) / dimensions.height;

              if (depthDev > 0.05 || heightDev > 0.05) {
                console.log("Alpha phase deviation > 5%. Initiating Beta phase redraw...");
                // Indicate beta phase in UI if needed, though we don't have a specific status for it yet
                
                const betaPrompt = `${generationPrompt}\n\n[BETA CORRECTION - STRICT ENFORCEMENT]:
The previous generation failed the scale audit. 
Measured Depth: ${measurements.calculatedD}mm (Target: ${dimensions.depth}mm, Deviation: ${(depthDev*100).toFixed(1)}%)
Measured Height: ${measurements.calculatedH}mm (Target: ${dimensions.height}mm, Deviation: ${(heightDev*100).toFixed(1)}%)
You MUST adjust the proportions. The side view width MUST be exactly ${Math.round((dimensions.depth / dimensions.width) * 100)}% of the front view width. The height MUST be exactly ${Math.round((dimensions.height / dimensions.width) * 100)}% of the front view width.`;

                finalResult = await generateEditedImage(betaPrompt, inputImages, finalAspectRatio, resolution, model, seed, () => {});
                finalPrompt = betaPrompt;
                measurements = await measureImagePixels(finalResult, dimensions.width, () => {});
                isBetaRedraw = true;
              }
            }
          } catch (e) {
            console.error("Failed to measure image pixels or perform beta redraw", e);
          }
        }

        const resultObj = { imageUrl: finalResult, prompt: finalPrompt, timestamp: Date.now() };
        const duration = task.startTime ? (Date.now() - task.startTime) / 1000 : 0;

        updateTask(task.id, { 
            result: resultObj, 
            status: 'success', 
            duration, 
            measurements, 
            labelAlignmentMode: isRatioLocked ? 'locked' : 'default',
            isBetaRedraw
        });
        
        // Also update channel result for reference if needed
        updateChannel(task.channelId, { result: resultObj, status: 'success', measurements }); 
        
        await dbService.saveToHistory({ id: crypto.randomUUID(), imageUrl: finalResult, prompt: finalPrompt, model, roleUsed: assistantRole, timestamp: Date.now() });
    } catch (err: any) {
        const duration = task.startTime ? (Date.now() - task.startTime) / 1000 : 0;
        if (!(await handleAuthError(err))) updateTask(task.id, { status: 'error', error: err.message, duration });
        throw err;
    }
  };

  const handleGenerate = async () => {
    let active = channels.filter(c => c.isEnabled);

    // Optimization: If no channel is enabled but we have a prompt, 
    // automatically enable the first channel to allow text-to-image generation.
    if (active.length === 0 && prompt.trim() && channels.length > 0) {
        const firstChannel = channels[0];
        updateChannel(firstChannel.id, { isEnabled: true });
        active = [{ ...firstChannel, isEnabled: true }];
    }

    if (!active.length || !prompt.trim()) { setError("Check your inputs."); return; }
    setIsGenerating(true);
    setError(null);
    
    // Create new tasks
    const newTasks: GenerationTask[] = active.map(c => ({
        id: crypto.randomUUID(),
        channelId: c.id,
        channelName: c.name,
        status: 'waiting',
        result: null,
        startTime: Date.now(),
        model: model,
        resolution: resolution,
        dimensions: showDimensionControls ? { ...dimensions } : undefined
    }));

    // Add to history (prepend) and limit to MAX_HISTORY_TASKS
    setGenerationHistory(prev => [...newTasks, ...prev].slice(0, MAX_HISTORY_TASKS));

    try {
        for (const task of newTasks) {
            while (pausedRef.current) await new Promise(r => setTimeout(r, 500));
            updateTask(task.id, { status: 'generating', startTime: Date.now() });
            try { await processTaskGeneration(task); } catch { /* Continue to next */ }
        }
    } finally { setIsGenerating(false); refreshStorageStats(); }
  };

  const handleGenerateVideo = async (imageUrl: string) => {
    try {
      // Find the task to get the prompt, or use current prompt
      const task = generationHistory.find(t => t.result?.imageUrl === imageUrl);
      const videoPrompt = task?.result?.prompt || prompt || 'A high quality video of this scene';
      
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const base64data = (reader.result as string).split(',')[1];
        const dummyImage: ImageAttachment = {
          id: 'video-src',
          file: new File([blob], 'image.jpg', { type: blob.type }),
          previewUrl: imageUrl,
          base64Data: base64data,
          mimeType: blob.type,
          width: 1080,
          height: 1080
        };

        setIsGenerating(true);
        try {
          const { generateVideo } = await import('./services/geminiService');
          const videoUrl = await generateVideo(videoPrompt, dummyImage, '16:9', () => {});
          
          // Add a new task for the video result
          const newTask: GenerationTask = {
            id: crypto.randomUUID(),
            channelId: task?.channelId || 1,
            channelName: (task?.channelName || 'Video') + ' (Animation)',
            status: 'success',
            startTime: Date.now(),
            result: {
              imageUrl: videoUrl, // We store videoUrl in imageUrl for simplicity
              prompt: videoPrompt,
              timestamp: Date.now()
            }
          };
          setGenerationHistory(prev => [newTask, ...prev].slice(0, MAX_HISTORY_TASKS));
        } catch (e: any) {
          setError("Video generation failed: " + e.message);
        } finally {
          setIsGenerating(false);
        }
      };
    } catch (e: any) {
      setError("Failed to prepare video generation: " + e.message);
    }
  };

  const handleReset = () => {
    setChannels(INITIAL_CHANNELS);
    setPrompt(PRESET_0);
    setError(null);
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(2) + ' ' + ['B', 'KB', 'MB', 'GB'][i];
  };

  return (
    <div className="min-h-screen bg-brand-cream text-brand-charcoal font-sans">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-brand-taupe premium-shadow">
        <div className="max-w-[1600px] mx-auto px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-gold-gradient rounded-full flex items-center justify-center shadow-sm">
              <span className="font-serif font-bold text-lg text-white">MW</span>
            </div>
            <div className="flex flex-col">
              <h1 className="font-serif font-bold text-xl tracking-tight leading-none">
                MANWAH | <span className="text-brand-gold">AI 智能研发中心</span>
              </h1>
              <p className="text-[9px] text-stone-400 tracking-[0.15em] font-bold uppercase mt-1">Premium Furniture & Spatial Visualization</p>
            </div>
          </div>
          <div className="flex items-center gap-5">
            <button onClick={() => setShowThirdPartySettings(true)} className={`flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-bold transition-all ${hasThirdPartyGateway ? 'border-amber-500/30 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}>
              <Database className="w-3.5 h-3.5" /> <span className="hidden md:inline">第三方 API</span>
            </button>
            <button onClick={() => setShowCustomAPISettings(true)} className={`flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-bold transition-all ${model === 'gpt-premium' || useCustomAPI ? 'border-purple-500/30 text-purple-600 bg-purple-50' : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}>
              <Database className="w-3.5 h-3.5" /> <span className="hidden md:inline">GPT API</span>
            </button>
            <button onClick={() => setShowBailianSettings(true)} className={`flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-bold transition-all ${useBailian ? 'border-blue-500/30 text-blue-600 bg-blue-50' : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}>
              <Brain className="w-3.5 h-3.5" /> <span className="hidden md:inline">百炼 Qwen</span>
            </button>
            <button onClick={handleApiKeySettings} className={`flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-bold transition-all ${(geminiApiKeyInput || geminiBaseUrlInput) ? 'border-emerald-500/30 text-emerald-600 bg-emerald-50' : 'border-brand-gold/20 text-brand-gold hover:bg-brand-gold/5'}`}>
              <Key className="w-3.5 h-3.5" /> <span className="hidden md:inline">Gemini API</span>
            </button>
            <button onClick={() => setShowHistory(true)} className="flex items-center gap-2 px-4 py-2 rounded-full bg-brand-beige border border-brand-taupe text-xs font-bold text-stone-500 hover:bg-brand-gold/10 transition-colors" title="查看历史记录">
               <History className="w-3.5 h-3.5 text-brand-gold" /> 
               <span className="hidden md:inline">历史记录</span>
               <span className="text-[10px] opacity-70">({formatBytes(storageUsed)})</span>
            </button>
            <div className="hidden sm:block px-4 py-2 rounded-full bg-brand-charcoal text-white text-[10px] font-bold tracking-widest">{getModelDisplayName()}</div>
          </div>
        </div>
      </header>


      {/* Unified Third-Party API Gateway */}
      {showThirdPartySettings && (
        <div className="fixed inset-0 z-[100] bg-brand-charcoal/40 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-2xl flex flex-col shadow-2xl overflow-hidden border border-brand-taupe">
             <div className="p-6 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-amber-700">
                        <Database className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-serif font-bold text-xl text-brand-charcoal">第三方 API 接入</h3>
                      <p className="text-[10px] text-stone-400 mt-1">通常只要填写 Base URL 与 API Key，就能同时供给 GPT 与 Gemini 模型族。</p>
                    </div>
                </div>
                <button onClick={() => setShowThirdPartySettings(false)} className="p-2 hover:bg-white rounded-full transition-colors">
                  <X className="w-5 h-5 text-stone-400" />
                </button>
             </div>
             <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-stone-600">
                    <div className="font-bold text-amber-800 mb-2">推荐填写方式</div>
                    <div className="space-y-1 text-[12px] leading-5">
                      <p>1. 先只填写 Base URL 与 API Key。</p>
                      <p>2. Gemini 三档默认值请直接使用下方输入框中的纯英文模型名，不要连同中文说明一起复制。</p>
                      <p>3. GPT 文字默认使用 `gpt-5`。如果暂时没有 GPT 生图模型列表，就先保留当前默认值，后续再补。</p>
                    </div>
                </div>
                <div className="md:col-span-2">
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Base URL</label>
                    <input
                      type="text"
                      value={thirdPartyBaseUrlInput}
                      onChange={(e) => setThirdPartyBaseUrlInput(e.target.value)}
                      placeholder="https://api.your-provider.com/v1"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                </div>
                <div className="md:col-span-2">
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">API Key</label>
                    <input
                      type="password"
                      value={thirdPartyApiKeyInput}
                      onChange={(e) => setThirdPartyApiKeyInput(e.target.value)}
                      placeholder="sk-... / AIza... / provider key"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">GPT 文本模型</label>
                    <input
                      type="text"
                      value={thirdPartyGptTextModelInput}
                      onChange={(e) => setThirdPartyGptTextModelInput(e.target.value)}
                      placeholder="gpt-5"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">GPT 图像模型</label>
                    <input
                      type="text"
                      value={thirdPartyGptImageModelInput}
                      onChange={(e) => setThirdPartyGptImageModelInput(e.target.value)}
                      placeholder="gpt-image-1"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">目前已对齐你供应商的 OpenAI 图片接口，可用模型例如 `gpt-image-1`、`gpt-image-1.5`、`gpt-image-2`。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Gemini 极速模型</label>
                    <input
                      type="text"
                      value={thirdPartyGeminiFastModelInput}
                      onChange={(e) => setThirdPartyGeminiFastModelInput(e.target.value)}
                      placeholder="gemini-2.5-flash-image"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Gemini 标准模型</label>
                    <input
                      type="text"
                      value={thirdPartyGeminiStandardModelInput}
                      onChange={(e) => setThirdPartyGeminiStandardModelInput(e.target.value)}
                      placeholder="gemini-3.1-flash-image-preview"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                </div>
                <div className="md:col-span-2">
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Gemini 旗舰模型</label>
                    <input
                      type="text"
                      value={thirdPartyGeminiProModelInput}
                      onChange={(e) => setThirdPartyGeminiProModelInput(e.target.value)}
                      placeholder="gemini-3-pro-image-preview"
                      className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all"
                    />
                    <div className="text-[10px] text-stone-400 mt-2 space-y-1">
                      <p>请仅复制纯英文模型名：</p>
                      <p><code>gemini-2.5-flash-image</code></p>
                      <p><code>gemini-3.1-flash-image-preview</code></p>
                      <p><code>gemini-3-pro-image-preview</code></p>
                    </div>
                </div>
                <div className="md:col-span-2 flex gap-3">
                    <button
                      onClick={() => {
                        [
                          'THIRD_PARTY_BASE_URL','THIRD_PARTY_API_KEY','THIRD_PARTY_GPT_TEXT_MODEL','THIRD_PARTY_GPT_IMAGE_MODEL',
                          'THIRD_PARTY_GEMINI_FAST_MODEL','THIRD_PARTY_GEMINI_STANDARD_MODEL','THIRD_PARTY_GEMINI_PRO_MODEL',
                          'GPT_API_BASE_URL','GPT_API_KEY','GPT_TEXT_MODEL','GPT_IMAGE_MODEL',
                          'GEMINI_API_BASE_URL','GEMINI_API_KEY','GEMINI_API_VERSION'
                        ].forEach(k => localStorage.removeItem(k));
                        setThirdPartyBaseUrlInput('');
                        setThirdPartyApiKeyInput('');
                        setThirdPartyGptTextModelInput('gpt-5');
                        setThirdPartyGptImageModelInput('gpt-image-1');
                        setThirdPartyGeminiFastModelInput('gemini-2.5-flash-image');
                        setThirdPartyGeminiStandardModelInput('gemini-3.1-flash-image-preview');
                        setThirdPartyGeminiProModelInput('gemini-3-pro-image-preview');
                        setGeminiApiKeyInput('');
                        setGeminiBaseUrlInput('');
                        setGeminiApiVersionInput('v1beta');
                        setCustomAPIKeyInput('');
                        setCustomAPIBaseUrlInput('https://api.openai.com/v1');
                        setCustomAPITextModelInput('gpt-5');
                        setCustomAPIImageModelInput('gpt-image-1');
                        setUseCustomAPI(false);
                        localStorage.setItem('USE_CUSTOM_API', 'false');
                      }}
                      className="flex-1 py-3 border border-brand-taupe text-stone-500 rounded-xl text-sm font-bold hover:bg-stone-50 transition-colors"
                    >
                      清除统一接入
                    </button>
                    <button
                      onClick={() => {
                        const sharedBaseUrl = thirdPartyBaseUrlInput.trim();
                        const sharedApiKey = thirdPartyApiKeyInput.trim();
                        const gptTextModel = sanitizeModelId(thirdPartyGptTextModelInput.trim(), 'gpt-5');
                        const gptImageModel = sanitizeModelId(thirdPartyGptImageModelInput.trim(), 'gpt-image-1');
                        const geminiFastModel = sanitizeGeminiModelId(thirdPartyGeminiFastModelInput.trim(), 'gemini-2.5-flash-image');
                        const geminiStandardModel = sanitizeGeminiModelId(thirdPartyGeminiStandardModelInput.trim(), 'gemini-3.1-flash-image-preview');
                        const geminiProModel = sanitizeGeminiModelId(thirdPartyGeminiProModelInput.trim(), 'gemini-3-pro-image-preview');

                        localStorage.setItem('THIRD_PARTY_BASE_URL', sharedBaseUrl);
                        localStorage.setItem('THIRD_PARTY_API_KEY', sharedApiKey);
                        localStorage.setItem('THIRD_PARTY_GPT_TEXT_MODEL', gptTextModel);
                        localStorage.setItem('THIRD_PARTY_GPT_IMAGE_MODEL', gptImageModel);
                        localStorage.setItem('THIRD_PARTY_GEMINI_FAST_MODEL', geminiFastModel);
                        localStorage.setItem('THIRD_PARTY_GEMINI_STANDARD_MODEL', geminiStandardModel);
                        localStorage.setItem('THIRD_PARTY_GEMINI_PRO_MODEL', geminiProModel);

                        localStorage.setItem('GPT_API_BASE_URL', sharedBaseUrl);
                        localStorage.setItem('GPT_API_KEY', sharedApiKey);
                        localStorage.setItem('GPT_TEXT_MODEL', gptTextModel);
                        localStorage.setItem('GPT_IMAGE_MODEL', gptImageModel);

                        localStorage.setItem('GEMINI_API_BASE_URL', sharedBaseUrl);
                        localStorage.setItem('GEMINI_API_KEY', sharedApiKey);
                        localStorage.setItem('GEMINI_API_VERSION', 'v1beta');
                        setThirdPartyGptTextModelInput(gptTextModel);
                        setThirdPartyGptImageModelInput(gptImageModel);
                        setThirdPartyGeminiFastModelInput(geminiFastModel);
                        setThirdPartyGeminiStandardModelInput(geminiStandardModel);
                        setThirdPartyGeminiProModelInput(geminiProModel);
                        setGeminiApiKeyInput(sharedApiKey);
                        setGeminiBaseUrlInput(sharedBaseUrl);
                        setGeminiApiVersionInput('v1beta');
                        setCustomAPIKeyInput(sharedApiKey);
                        setCustomAPIBaseUrlInput(sharedBaseUrl);
                        setCustomAPITextModelInput(gptTextModel);
                        setCustomAPIImageModelInput(gptImageModel);
                        setUseCustomAPI(false);
                        localStorage.setItem('USE_CUSTOM_API', 'false');
                        setShowThirdPartySettings(false);
                      }}
                      className="flex-1 py-3 bg-brand-charcoal text-white rounded-xl text-sm font-bold hover:bg-stone-800 transition-colors"
                    >
                      保存并套用
                    </button>
                </div>
             </div>
          </div>
        </div>
      )}

      {/* Gemini Settings Modal */}
      {showGeminiSettings && (
        <div className="fixed inset-0 z-[100] bg-brand-charcoal/40 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden border border-brand-taupe">
             <div className="p-6 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                        <Key className="w-4 h-4" />
                    </div>
                    <h3 className="font-serif font-bold text-xl text-brand-charcoal">Gemini 原生接口设置</h3>
                </div>
                <button onClick={() => setShowGeminiSettings(false)} className="p-2 hover:bg-white rounded-full transition-colors">
                  <X className="w-5 h-5 text-stone-400" />
                </button>
             </div>
             <div className="p-6 flex flex-col gap-6">
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">API Key</label>
                    <input 
                        type="password" 
                        value={geminiApiKeyInput}
                        onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                        placeholder="AIza..."
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">可填写官方 Gemini key，或兼容 Gemini 接口的第三方 key。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Base URL</label>
                    <input 
                        type="text" 
                        value={geminiBaseUrlInput}
                        onChange={(e) => setGeminiBaseUrlInput(e.target.value)}
                        placeholder="https://generativelanguage.googleapis.com"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">留空时走官方 Gemini；填写后可转到兼容 Gemini 的第三方服务。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">API Version</label>
                    <input 
                        type="text" 
                        value={geminiApiVersionInput}
                        onChange={(e) => setGeminiApiVersionInput(e.target.value)}
                        placeholder="v1beta"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">默认使用 `v1beta`，如果第三方要求其他版本可在这里改。</p>
                </div>

                <div className="flex gap-3">
                    <button
                        onClick={() => {
                            localStorage.removeItem('GEMINI_API_KEY');
                            localStorage.removeItem('GEMINI_API_BASE_URL');
                            localStorage.removeItem('GEMINI_API_VERSION');
                            setGeminiApiKeyInput('');
                            setGeminiBaseUrlInput('');
                            setGeminiApiVersionInput('v1beta');
                        }}
                        className="flex-1 py-3 border border-brand-taupe text-stone-500 rounded-xl text-sm font-bold hover:bg-stone-50 transition-colors"
                    >
                        清除本地设置
                    </button>
                    <button 
                        onClick={() => {
                            if (geminiApiKeyInput.trim()) localStorage.setItem('GEMINI_API_KEY', geminiApiKeyInput.trim());
                            else localStorage.removeItem('GEMINI_API_KEY');
                            if (geminiBaseUrlInput.trim()) localStorage.setItem('GEMINI_API_BASE_URL', geminiBaseUrlInput.trim());
                            else localStorage.removeItem('GEMINI_API_BASE_URL');
                            if (geminiApiVersionInput.trim()) localStorage.setItem('GEMINI_API_VERSION', geminiApiVersionInput.trim());
                            else localStorage.removeItem('GEMINI_API_VERSION');
                            setShowGeminiSettings(false);
                        }}
                        className="flex-1 py-3 bg-brand-charcoal text-white rounded-xl text-sm font-bold hover:bg-stone-800 transition-colors"
                    >
                        保存设置
                    </button>
                </div>
             </div>
          </div>
        </div>
      )}

      {/* Bailian Settings Modal */}
      {showBailianSettings && (
        <div className="fixed inset-0 z-[100] bg-brand-charcoal/40 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden border border-brand-taupe">
             <div className="p-6 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
                        <Brain className="w-4 h-4" />
                    </div>
                    <h3 className="font-serif font-bold text-xl text-brand-charcoal">阿里云百炼设置</h3>
                </div>
                <button onClick={() => setShowBailianSettings(false)} className="p-2 hover:bg-white rounded-full transition-colors">
                  <X className="w-5 h-5 text-stone-400" />
                </button>
             </div>
             <div className="p-6 flex flex-col gap-6">
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">API Key</label>
                    <input 
                        type="password" 
                        value={bailianKeyInput}
                        onChange={(e) => setBailianKeyInput(e.target.value)}
                        placeholder="sk-..."
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">您的 API Key 仅保存在本地浏览器中。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">图像生成模型</label>
                    <input 
                        type="text" 
                        value={bailianImageModelInput}
                        onChange={(e) => setBailianImageModelInput(e.target.value)}
                        placeholder="wanx-v1"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">指定用于生成图像的模型名称（如 wanx-v1 等）。</p>
                </div>
                
                <div className="flex items-center justify-between p-4 bg-stone-50 rounded-xl border border-brand-taupe">
                    <div className="flex flex-col">
                        <span className="text-sm font-bold text-brand-charcoal">启用百炼文本引擎</span>
                        <span className="text-[10px] text-stone-500">使用 Qwen 模型处理提示词优化与 AEP 分析</span>
                    </div>
                    <button 
                        onClick={() => setUseBailian(!useBailian)}
                        className={`w-12 h-6 rounded-full transition-colors relative ${useBailian ? 'bg-blue-500' : 'bg-stone-300'}`}
                    >
                        <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform ${useBailian ? 'left-7' : 'left-1'}`} />
                    </button>
                </div>

                <button 
                    onClick={() => {
                        localStorage.setItem('BAILIAN_API_KEY', bailianKeyInput);
                        localStorage.setItem('BAILIAN_IMAGE_MODEL', bailianImageModelInput);
                        setShowBailianSettings(false);
                    }}
                    className="w-full py-3 bg-brand-charcoal text-white rounded-xl text-sm font-bold hover:bg-stone-800 transition-colors mt-2"
                >
                    保存设置
                </button>
             </div>
          </div>
        </div>
      )}

      {/* Custom API Settings Modal */}
      {showCustomAPISettings && (
        <div className="fixed inset-0 z-[100] bg-brand-charcoal/40 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden border border-brand-taupe">
             <div className="p-6 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-purple-100 flex items-center justify-center text-purple-600">
                        <Database className="w-4 h-4" />
                    </div>
                    <h3 className="font-serif font-bold text-xl text-brand-charcoal">GPT API 设置</h3>
                </div>
                <button onClick={() => setShowCustomAPISettings(false)} className="p-2 hover:bg-white rounded-full transition-colors">
                  <X className="w-5 h-5 text-stone-400" />
                </button>
             </div>
             <div className="p-6 flex flex-col gap-6">
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">Base URL</label>
                    <input 
                        type="text" 
                        value={customAPIBaseUrlInput}
                        onChange={(e) => setCustomAPIBaseUrlInput(e.target.value)}
                        placeholder="https://api.openai.com/v1"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">可填写 OpenAI 或兼容 OpenAI 的 GPT 接口地址。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">API Key</label>
                    <input 
                        type="password" 
                        value={customAPIKeyInput}
                        onChange={(e) => setCustomAPIKeyInput(e.target.value)}
                        placeholder="sk-..."
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">您的 API Key 仅保存在本地浏览器中。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">文本模型</label>
                    <input 
                        type="text" 
                        value={customAPITextModelInput}
                        onChange={(e) => setCustomAPITextModelInput(e.target.value)}
                        placeholder="gpt-5"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">用于提示词优化与文本分析。</p>
                </div>
                <div>
                    <label className="text-xs font-bold tracking-widest text-stone-500 uppercase mb-2 block">图像生成模型</label>
                    <input 
                        type="text" 
                        value={customAPIImageModelInput}
                        onChange={(e) => setCustomAPIImageModelInput(e.target.value)}
                        placeholder="gpt-image-1"
                        className="w-full bg-stone-50 border border-brand-taupe rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400 transition-all"
                    />
                    <p className="text-[10px] text-stone-400 mt-2">指定用于生成图像的 GPT 模型名称（如 gpt-image-1）。</p>
                </div>
                
                <div className="flex items-center justify-between p-4 bg-stone-50 rounded-xl border border-brand-taupe">
                    <div className="flex flex-col">
                        <span className="text-sm font-bold text-brand-charcoal">启用 GPT 文本引擎</span>
                        <span className="text-[10px] text-stone-500">用于提示词优化与 AEP 分析；选择尊享档位时会走 GPT 图像生成。</span>
                    </div>
                    <button 
                        onClick={() => setUseCustomAPI(!useCustomAPI)}
                        className={`w-12 h-6 rounded-full transition-colors relative ${useCustomAPI ? 'bg-purple-500' : 'bg-stone-300'}`}
                    >
                        <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform ${useCustomAPI ? 'left-7' : 'left-1'}`} />
                    </button>
                </div>

                <button 
                    onClick={() => {
                        const normalizedCustomTextModel = sanitizeModelId(customAPITextModelInput, 'gpt-5');
                        const normalizedCustomImageModel = sanitizeModelId(customAPIImageModelInput, 'gpt-image-1');
                        localStorage.setItem('GPT_API_KEY', customAPIKeyInput);
                        localStorage.setItem('GPT_API_BASE_URL', customAPIBaseUrlInput);
                        localStorage.setItem('GPT_TEXT_MODEL', normalizedCustomTextModel);
                        localStorage.setItem('GPT_IMAGE_MODEL', normalizedCustomImageModel);
                        localStorage.setItem('CUSTOM_API_KEY', customAPIKeyInput);
                        localStorage.setItem('CUSTOM_API_BASE_URL', customAPIBaseUrlInput);
                        localStorage.setItem('CUSTOM_API_IMAGE_MODEL', normalizedCustomImageModel);
                        setCustomAPITextModelInput(normalizedCustomTextModel);
                        setCustomAPIImageModelInput(normalizedCustomImageModel);
                        setShowCustomAPISettings(false);
                    }}
                    className="w-full py-3 bg-brand-charcoal text-white rounded-xl text-sm font-bold hover:bg-stone-800 transition-colors mt-2"
                >
                    保存设置
                </button>
             </div>
          </div>
        </div>
      )}

      {/* Library/Preset Modal */}
      {showLibrary && (
        <div className="fixed inset-0 z-[100] bg-brand-charcoal/40 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-white rounded-[2.5rem] w-full max-w-2xl h-[75vh] flex flex-col shadow-2xl overflow-hidden border border-brand-taupe">
             <div className="p-8 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
                <div className="flex flex-col">
                    <h3 className="font-serif font-bold text-2xl text-brand-charcoal">指令预设库</h3>
                    <p className="text-[10px] text-brand-gold font-bold uppercase tracking-widest mt-1">{templates.length} / {MAX_TEMPLATES} 组名额已使用</p>
                </div>
                <button onClick={() => setShowLibrary(false)} className="p-3 hover:bg-brand-taupe/10 rounded-full transition-colors"><X className="w-6 h-6" /></button>
             </div>
             <div className="flex-1 overflow-y-auto p-6 custom-scrollbar space-y-3">
                {templates.map(t => (
                  <div key={t.id} onClick={() => editingTemplateId !== t.id && handleLoadTemplate(t)} className={`p-5 bg-brand-beige/20 hover:bg-brand-beige/50 rounded-[1.5rem] cursor-pointer transition-all border border-transparent hover:border-brand-gold/30 group relative ${editingTemplateId === t.id ? 'ring-2 ring-brand-gold bg-white' : ''}`}>
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-center gap-3">
                        <h4 className="font-bold text-sm text-brand-charcoal">{t.name}</h4>
                        {t.role && <span className="text-[8px] px-2 py-0.5 rounded-full bg-brand-gold/10 text-brand-gold font-bold uppercase tracking-tighter">{t.role}</span>}
                      </div>
                      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                       {editingTemplateId === t.id ? (
                           <button 
                               onClick={(e) => saveEditedTemplate(t.id, e)}
                               className="p-2 text-green-500 hover:bg-green-50 rounded-full"
                               title="保存修改"
                           >
                               <CheckSquare className="w-4 h-4" />
                           </button>
                       ) : (
                           <button 
                               onClick={(e) => handleEditTemplate(t, e)} 
                               className="p-2 text-stone-300 hover:text-brand-gold transition-all rounded-full hover:bg-white"
                               title="编辑内容"
                           >
                               <FileText className="w-4 h-4" />
                           </button>
                       )}
                       <button 
                           onClick={(e) => handleDeleteTemplate(t.id, e)} 
                           className="p-2 text-stone-300 hover:text-red-400 transition-all rounded-full hover:bg-white"
                           title="删除预设"
                       >
                           <Trash2 className="w-4 h-4" />
                       </button>
                      </div>
                    </div>
                    {editingTemplateId === t.id ? (
                       <textarea 
                           value={editingContent}
                           onChange={(e) => setEditingContent(e.target.value)}
                           onClick={(e) => e.stopPropagation()}
                           className="w-full h-24 p-2 text-xs bg-brand-beige/30 border border-brand-taupe rounded-lg focus:ring-1 focus:ring-brand-gold outline-none resize-none"
                       />
                    ) : (
                       <p className="text-xs text-stone-400 line-clamp-2 leading-relaxed italic">"{t.content}"</p>
                    )}
                  </div>
                ))}
                {templates.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center text-stone-300 py-20">
                        <BookOpen className="w-12 h-12 mb-4 opacity-20" />
                        <p className="text-sm">暂无保存的预设</p>
                    </div>
                )}
             </div>
          </div>
        </div>
      )}

      {/* Save Template Modal */}
      {isNamingTemplate && (
        <div className="fixed inset-0 z-[110] bg-brand-charcoal/40 backdrop-blur-md flex items-center justify-center p-6 animate-fade-in">
             <div className="bg-white rounded-[2rem] w-full max-w-md p-8 shadow-2xl border border-brand-taupe">
                <h3 className="font-serif font-bold text-xl mb-6">保存指令至预设库</h3>
                <div className="space-y-4">
                    <div>
                        <label className="text-[10px] font-bold text-stone-400 uppercase tracking-widest mb-2 block">预设名称</label>
                        <input 
                            autoFocus
                            type="text" 
                            value={newTemplateName} 
                            onChange={(e) => setNewTemplateName(e.target.value)}
                            placeholder="如：意式轻奢客厅融合..."
                            className="w-full p-4 bg-brand-beige/50 border border-brand-taupe rounded-xl text-sm focus:ring-1 focus:ring-brand-gold outline-none transition-all"
                            onKeyDown={(e) => e.key === 'Enter' && confirmSaveTemplate()}
                        />
                    </div>
                    <div className="flex gap-3 pt-4">
                        <button onClick={() => setIsNamingTemplate(false)} className="flex-1 py-3 bg-brand-beige text-stone-500 rounded-xl text-xs font-bold">取消</button>
                        <button onClick={confirmSaveTemplate} className="flex-2 py-3 bg-brand-gold text-white rounded-xl text-xs font-bold shadow-lg shadow-brand-gold/20">确认保存</button>
                    </div>
                </div>
             </div>
        </div>
      )}

      {/* AEP Panel */}
      <AEPPanel 
        data={aepData} 
        onUpdate={handleAEPUpdate} 
        isOpen={showAEPPanel} 
        onToggle={() => setShowAEPPanel(!showAEPPanel)} 
        isPinned={isAepPanelPinned}
        onPinToggle={() => setIsAepPanelPinned(!isAepPanelPinned)}
      />

      {/* Main Content Area */}
      <main className={`max-w-[1600px] mx-auto px-8 py-8 h-[calc(100vh-5rem)] transition-all duration-300 ${showAEPPanel && isAepPanelPinned ? 'pr-80' : ''}`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 h-full">
          
          {/* Sidebar - Control Panel */}
          <div className="lg:col-span-4 flex flex-col gap-6 h-full overflow-y-auto pr-2 custom-scrollbar pb-10">
            
            {/* 1. 产品通道录入 (Window 1) - UPDATED with onAddImages distribution */}
            <div className="sidebar-section premium-shadow">
              <div 
                className="flex items-center justify-between cursor-pointer group select-none"
                onClick={() => setIsChannelsCollapsed(!isChannelsCollapsed)}
              >
                <div className="flex items-center gap-3">
                   <div className="w-7 h-7 rounded-lg bg-brand-gold/10 text-brand-gold flex items-center justify-center text-xs font-bold">1</div>
                   <h3 className="font-serif font-bold text-base">产品通道录入 <span className="text-stone-300 font-sans font-normal text-xs ml-1">Furniture Inputs</span></h3>
                </div>
                {isChannelsCollapsed ? <ChevronDown className="w-5 h-5 text-stone-300 group-hover:text-brand-gold" /> : <ChevronUp className="w-5 h-5 text-stone-300 group-hover:text-brand-gold" />}
              </div>
              
              {!isChannelsCollapsed && (
                <div className="mt-6 space-y-4 animate-fade-in">
                  <div className="px-2 py-1 bg-brand-gold/5 border border-brand-gold/10 rounded-lg mb-2">
                     <p className="text-[9px] text-brand-gold font-bold uppercase tracking-widest text-center">批量录入技巧：框选 6 张图可自动分流至 6 个独立窗口</p>
                  </div>
                  
                  {/* AEP Trigger Button */}
                  <button 
                    onClick={handleAnalyzeAEP}
                    disabled={isThinking}
                    className="w-full py-3 mb-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-lg shadow-purple-200 flex items-center justify-center gap-2 transition-all group"
                  >
                    {isThinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanFace className="w-4 h-4" />}
                    <span className="text-xs font-bold tracking-wide">初始生成 / AEP 分析</span>
                  </button>

                  {channels.slice(0, visibleChannelCount).map((channel, index) => (
                    <div key={channel.id} className="relative">
                      <div className={`p-4 rounded-2xl border transition-all ${channel.isEnabled ? 'bg-white border-brand-taupe shadow-sm' : 'bg-brand-beige border-transparent opacity-50'}`}>
                        <ImageUploader 
                          title={channel.name} 
                          images={channel.images} 
                          onImagesChange={imgs => updateChannel(channel.id, { images: imgs })}
                          onAddImages={newImgs => handleImagesAddedToChannel(channel.id, newImgs)} // New Batch Logic
                          onRestoreOriginal={handleRestoreOriginal} // New Restore Logic
                          maxFiles={6} 
                          enabled={channel.isEnabled}
                          onToggle={val => updateChannel(channel.id, { isEnabled: val })}
                        />
                      </div>
                      
                      {/* Swap button between Channel 1 and Scene Images */}
                      {index === 0 && (
                        <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 z-10">
                          <button
                            onClick={() => {
                              const channel1Images = channels[0].images;
                              const currentSceneImages = sceneImages;
                              updateChannel(channels[0].id, { images: currentSceneImages });
                              setSceneImages(channel1Images);
                            }}
                            className="w-8 h-8 bg-white border border-brand-taupe rounded-full shadow-md flex items-center justify-center text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors"
                            title="与场景/材质素材互换"
                          >
                            <ArrowDownUp className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  
                  <div className="flex gap-3">
                    {visibleChannelCount < 6 && (
                      <button 
                        onClick={() => setVisibleChannelCount(prev => Math.min(prev + 1, 6))}
                        className="flex-1 py-4 border-2 border-dashed border-brand-taupe rounded-2xl flex items-center justify-center gap-2 text-stone-400 hover:text-brand-gold hover:border-brand-gold hover:bg-brand-gold/5 transition-all group"
                      >
                        <PlusCircle className="w-5 h-5 group-hover:scale-110 transition-transform" />
                        <span className="text-xs font-bold">添加产品通道</span>
                      </button>
                    )}
                    
                    {visibleChannelCount > 1 && (
                      <button 
                        onClick={() => setVisibleChannelCount(prev => Math.max(prev - 1, 1))}
                        className="flex-1 py-4 border-2 border-dashed border-brand-taupe rounded-2xl flex items-center justify-center gap-2 text-stone-400 hover:text-red-500 hover:border-red-500 hover:bg-red-50/50 transition-all group"
                      >
                        <MinusCircle className="w-5 h-5 group-hover:scale-110 transition-transform" />
                        <span className="text-xs font-bold">移除产品通道</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. 场景/材质录入 (Window 2) */}
            <div className="sidebar-section premium-shadow">
              <div className="flex items-center gap-3 mb-6">
                 <div className="w-7 h-7 rounded-lg bg-brand-gold/10 text-brand-gold flex items-center justify-center text-xs font-bold">2</div>
                 <h3 className="font-serif font-bold text-base">场景/材质录入 <span className="text-stone-300 font-sans font-normal text-xs ml-1">Scene Context</span></h3>
              </div>
              <div className={`p-4 rounded-2xl border transition-all ${isSceneEnabled ? 'bg-white border-brand-taupe shadow-sm' : 'bg-brand-beige border-transparent opacity-50'}`}>
                <ImageUploader 
                  title="材质样图，支持上传场景或材质参考图" 
                  images={sceneImages} 
                  onImagesChange={setSceneImages} 
                  maxFiles={3} 
                  enabled={isSceneEnabled}
                  onToggle={setIsSceneEnabled}
                  forceShowHint={true}
                  emptyStateHint={
                    <div className="flex items-center gap-4">
                      <div className="w-24 h-24 rounded-2xl overflow-hidden border border-brand-taupe/50 shrink-0 shadow-sm">
                        <img src="https://i.pinimg.com/736x/54/ab/2b/54ab2bb8a1d9bfba7507f7f8f860dd91.jpg" alt="材质样图" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <p className="text-xs text-stone-400 font-medium leading-relaxed">
                        <span className="text-brand-gold font-bold text-sm">材质样图</span><br/>
                        <span className="mt-1 inline-block">支持拖拽或截图粘贴录入<br/>场景/材质参考图</span>
                      </p>
                    </div>
                  }
                />
              </div>
            </div>

            {/* 3. 设计指令 (Window 3) */}
            <div className="sidebar-section premium-shadow space-y-4">
                <div className="flex items-center justify-between mb-2 gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                     <div className="w-6 h-6 rounded-lg bg-brand-gold/10 text-brand-gold flex items-center justify-center text-[10px] font-bold shrink-0">3</div>
                     <h3 className="font-serif font-bold text-sm whitespace-nowrap truncate">设计逻辑指令</h3>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                     <div className="flex items-center px-1">
                         <button 
                             onClick={() => setShowDimensionControls(!showDimensionControls)}
                             className={`w-5 h-2.5 rounded-full transition-colors relative shrink-0 ${showDimensionControls ? 'bg-brand-gold' : 'bg-stone-300'}`}
                             title="尺寸对照"
                         >
                             <div className={`w-1.5 h-1.5 bg-white rounded-full absolute top-0.5 transition-transform ${showDimensionControls ? 'translate-x-3' : 'translate-x-0.5'}`} />
                         </button>
                     </div>
                     <button 
                         onClick={() => setIsPromptExpanded(!isPromptExpanded)}
                         className="p-1 text-stone-400 hover:text-brand-gold hover:bg-brand-beige rounded-full transition-colors"
                         title={isPromptExpanded ? "收起" : "展开"}
                     >
                         {isPromptExpanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                     </button>
                     <div className="flex bg-brand-beige rounded-md p-0.5">
                         <button 
                             onClick={() => setPromptMode('auto')}
                             className={`px-1.5 py-0.5 text-[9px] font-bold rounded-sm transition-all ${promptMode === 'auto' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-400'}`}
                         >
                             自动
                         </button>
                         <button 
                             onClick={() => setPromptMode('manual')}
                             className={`px-1.5 py-0.5 text-[9px] font-bold rounded-sm transition-all ${promptMode === 'manual' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-400'}`}
                         >
                             手动
                         </button>
                     </div>
                     <button onClick={() => setShowLibrary(true)} className="p-1 text-brand-gold hover:bg-brand-beige rounded-full transition-colors" title="指令预设库"><BookOpen className="w-3 h-3" /></button>
                  </div>
               </div>
              
              <div className={`relative transition-all duration-300 ${isPromptExpanded ? 'fixed inset-0 z-50 bg-white/95 backdrop-blur-md p-10 flex flex-col justify-center' : ''}`}>
                {isPromptExpanded && (
                    <button 
                        onClick={() => setIsPromptExpanded(false)}
                        className="absolute top-8 right-8 p-3 bg-brand-beige rounded-full hover:bg-brand-gold hover:text-white transition-colors"
                    >
                        <Minimize2 className="w-6 h-6" />
                    </button>
                )}

                {/* New Controls for V4.1 Prompt Engine */}
                {showDimensionControls && (
                <div className="flex flex-col gap-4 mb-4 bg-stone-50/80 p-4 rounded-2xl border border-stone-200">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <label className="text-xs font-bold text-stone-500">Seats:</label>
                            <input type="number" value={seatCount} onChange={e => setSeatCount(Number(e.target.value))} className="w-12 p-1.5 text-xs border border-stone-200 rounded-lg text-center focus:ring-1 focus:ring-brand-gold outline-none bg-white shadow-sm" />
                        </div>
                    </div>
                    <div className="flex items-center justify-between mt-2">
                        <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setIsRatioLocked(!isRatioLocked)}>
                            <div className={`w-8 h-4 rounded-full transition-colors relative ${isRatioLocked ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                                <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${isRatioLocked ? 'translate-x-4' : 'translate-x-0.5'}`} />
                            </div>
                            <span className="text-[10px] font-bold text-stone-500 group-hover:text-brand-gold transition-colors">比例关联 (Ratio Lock)</span>
                        </label>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                        <div className="flex items-center gap-1.5">
                            <label className="text-[10px] font-bold text-stone-500 whitespace-nowrap">W (mm):</label>
                            <input type="number" value={dimensions.width} onChange={e => handleDimensionChange('width', Number(e.target.value))} className="w-full min-w-0 p-1.5 text-xs border border-stone-200 rounded-lg text-center focus:ring-1 focus:ring-brand-gold outline-none bg-white shadow-sm" />
                        </div>
                        <div className="flex items-center gap-1.5 relative">
                            <label className={`text-[10px] font-bold whitespace-nowrap ${isDepthDeviating ? 'text-red-500' : 'text-stone-500'}`}>D (mm):</label>
                            <input 
                                type="number" 
                                value={dimensions.depth} 
                                onChange={e => handleDimensionChange('depth', Number(e.target.value))} 
                                disabled={isRatioLocked || !!aepData} 
                                className={`w-full min-w-0 p-1.5 text-xs border rounded-lg text-center focus:ring-1 focus:ring-brand-gold outline-none shadow-sm transition-colors ${
                                    (isRatioLocked || !!aepData) ? 'bg-stone-100 text-stone-400 cursor-not-allowed border-stone-200' : 
                                    isDepthDeviating ? 'bg-red-50 text-red-700 border-red-300 focus:ring-red-500' : 'bg-white border-stone-200'
                                }`} 
                            />
                            {isDepthDeviating && !isRatioLocked && !aepData && (
                                <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-red-500 text-white text-[9px] px-2 py-1 rounded shadow-lg whitespace-nowrap z-10 animate-fade-in">
                                    偏离预估比例 &gt;20%
                                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-red-500 rotate-45"></div>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <label className="text-[10px] font-bold text-stone-500 whitespace-nowrap">H (mm):</label>
                            <input type="number" value={dimensions.height} onChange={e => handleDimensionChange('height', Number(e.target.value))} disabled={isRatioLocked || !!aepData} className={`w-full min-w-0 p-1.5 text-xs border border-stone-200 rounded-lg text-center focus:ring-1 focus:ring-brand-gold outline-none shadow-sm ${(isRatioLocked || !!aepData) ? 'bg-stone-100 text-stone-400 cursor-not-allowed' : 'bg-white'}`} />
                        </div>
                    </div>
                    {aepData?.dimensionEstimate && (
                        <div className="mt-2 flex items-center justify-between bg-stone-50 p-2 rounded-lg border border-stone-100">
                            <div className="flex items-center gap-2">
                                <Brain className="w-3 h-3 text-purple-500" />
                                <span className="text-[9px] text-stone-500">
                                    AI 预估 ({aepData.dimensionEstimate.category}): 
                                    <button onClick={() => handleDimensionChange('width', aepData.dimensionEstimate!.estW)} className="font-mono font-bold text-brand-gold hover:underline ml-1">{aepData.dimensionEstimate.estW}</button> × 
                                    <span className="font-mono font-bold">{aepData.dimensionEstimate.estD}</span> × 
                                    <span className="font-mono font-bold">{aepData.dimensionEstimate.estH}</span>
                                </span>
                            </div>
                            <button 
                                onClick={() => {
                                    setDimensions({
                                        width: aepData.dimensionEstimate!.estW,
                                        depth: aepData.dimensionEstimate!.estD,
                                        height: aepData.dimensionEstimate!.estH
                                    });
                                    if (aepData.dimensionEstimate!.confidence > 0.8) setIsRatioLocked(true);
                                }}
                                className="text-[9px] px-2 py-1 bg-white border border-stone-200 rounded text-brand-gold font-bold hover:bg-brand-gold hover:text-white transition-colors"
                            >
                                同步
                            </button>
                        </div>
                    )}
                    <div className="text-[10px] text-stone-400 font-medium mt-1">
                        * 尺寸将以毫米 (mm) 为单位直接映射到提示词中，以确保精确的比例控制。
                    </div>
                    
                    {/* SVG Previewer */}
                    {(() => {
                        const latestTask = generationHistory.filter(t => t.result?.imageUrl).pop();
                        return (
                            <SvgPreviewer 
                                dimensions={dimensions} 
                                imageUrl={latestTask?.result?.imageUrl}
                                measurements={latestTask?.measurements}
                                labelAlignmentMode={latestTask?.labelAlignmentMode}
                                onUpdateDimensions={(d, h) => setDimensions(prev => ({ ...prev, depth: d, height: h }))}
                            />
                        );
                    })()}
                </div>
                )}
                
                {promptMode === 'auto' && aepData ? (
                    <div className={`w-full ${isPromptExpanded ? 'h-[80vh]' : 'h-40'} p-4 bg-purple-50/50 border border-purple-100 rounded-[1.5rem] overflow-y-auto custom-scrollbar transition-all duration-300 relative resize-y`}>
                        <div className="flex flex-wrap gap-2 mb-3">
                            {aepData.keywords.map((tag, i) => (
                                <span key={i} className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-purple-100 rounded-md text-[10px] font-medium text-purple-700 shadow-sm">
                                    <Tag size={10} /> {tag}
                                </span>
                            ))}
                        </div>
                        <p className={`text-brand-charcoal leading-relaxed opacity-80 ${isPromptExpanded ? 'text-lg' : 'text-xs'}`}>{prompt}</p>
                        {isRewriting && (
                            <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center rounded-[1.5rem]">
                                <div className="flex items-center gap-2 text-purple-600 text-xs font-bold">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Syncing AEP...
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="relative w-full">
                        <textarea 
                          value={prompt} onChange={e => setPrompt(e.target.value)} 
                          className={`w-full ${isPromptExpanded ? 'h-[80vh] text-lg p-10' : 'h-40 p-5 text-xs'} bg-brand-beige/40 border border-brand-taupe rounded-[1.5rem] focus:ring-1 focus:ring-brand-gold transition-all resize-y font-medium leading-relaxed`}
                          placeholder="请输入详细的设计逻辑与材质要求..."
                        />
                    </div>
                )}

                {/* Optimized Button Position - Outside Text Area */}
                {!isPromptExpanded && (
                    <div className="flex justify-end gap-2 mt-2">
                        <button 
                            onClick={() => setShowPromptBuilder(true)}
                            className="p-2 bg-white border border-brand-taupe rounded-lg text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors"
                            title="Prompt Builder"
                        >
                            <Wand2 className="w-4 h-4" />
                        </button>
                        <button 
                            onClick={() => setPrompt('')} 
                            className="p-2 bg-white border border-brand-taupe rounded-lg text-stone-400 hover:text-red-400 hover:border-red-200 transition-colors"
                            title="清除当前指令"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                        <button 
                            onClick={handleSaveCurrentToLibrary} 
                            className="p-2 bg-white border border-brand-taupe rounded-lg text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors"
                            title="保存为预设 (上限20组)"
                        >
                            <Save className="w-4 h-4" />
                        </button>
                        <button 
                            onClick={handleRewritePrompt} 
                            className="p-2 bg-white border border-brand-taupe rounded-lg text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors" 
                            title="智能翻译/重写"
                        >
                            <Languages className="w-4 h-4" />
                        </button>
                    </div>
                )}
                
                {/* Expanded Mode Buttons */}
                {isPromptExpanded && !promptMode.includes('auto') && (
                     <div className="absolute bottom-10 right-10 flex gap-4">
                        <button 
                            onClick={() => setShowPromptBuilder(true)}
                            className="p-4 bg-white border border-brand-taupe rounded-full text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors shadow-lg"
                            title="Prompt Builder"
                        >
                            <Wand2 className="w-6 h-6" />
                        </button>
                        <button 
                            onClick={() => setPrompt('')} 
                            className="p-4 bg-white border border-brand-taupe rounded-full text-stone-400 hover:text-red-400 hover:border-red-200 transition-colors shadow-lg"
                            title="清除当前指令"
                        >
                            <Trash2 className="w-6 h-6" />
                        </button>
                        <button 
                            onClick={handleSaveCurrentToLibrary} 
                            className="p-4 bg-white border border-brand-taupe rounded-full text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors shadow-lg"
                            title="保存为预设"
                        >
                            <Save className="w-6 h-6" />
                        </button>
                        <button 
                            onClick={handleRewritePrompt} 
                            className="p-4 bg-white border border-brand-taupe rounded-full text-stone-400 hover:text-brand-gold hover:border-brand-gold transition-colors shadow-lg" 
                            title="智能翻译/重写"
                        >
                            <Languages className="w-6 h-6" />
                        </button>
                     </div>
                )}
              </div>
              
              <div className="pt-4 border-t border-brand-taupe">
                 <div className="flex gap-3 items-center">
                    <input type="text" value={assistantRole} onChange={e => setAssistantRole(e.target.value)} placeholder="设计师身份" className="flex-1 p-3 text-xs bg-brand-beige/40 border border-brand-taupe rounded-xl outline-none" />
                    <label className="flex items-center gap-2 text-xs font-bold text-stone-500 cursor-pointer">
                        <input 
                            type="checkbox" 
                            checked={isDeepThinking} 
                            onChange={(e) => setIsDeepThinking(e.target.checked)}
                            className="w-4 h-4 text-brand-gold rounded border-stone-300 focus:ring-brand-gold"
                        />
                        深度思考
                    </label>
                    <button onClick={handleSmartPrompt} className="px-6 py-3 bg-brand-charcoal text-white rounded-xl text-xs font-bold shadow-md hover:bg-brand-gold transition-colors flex items-center gap-2">
                       {isThinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                       <span>AI 解析</span>
                    </button>
                 </div>
              </div>
              
              {/* Compute Power Tier */}
              <div className="pt-4 border-t border-brand-taupe">
                 <label className="text-[10px] font-bold tracking-[0.2em] text-stone-400 uppercase block mb-3">算力与画质档位</label>
                 <div className="grid grid-cols-4 gap-2">
                   {[
                     { id: 'gemini-2.5-flash-image', label: '极速', icon: '🚀', hint: 'v2.5 Flash' },
                     { id: 'gemini-3.1-flash-image-preview', label: '标准', icon: '⚡', hint: 'v3.1 Flash' },
                     { id: 'gemini-3-pro-image-preview', label: '旗舰', icon: '💎', hint: 'v3.0 Pro' },
                     { id: 'gpt-premium', label: '尊享', icon: '👑', hint: 'GPT API' }
                   ].map(m => (
                     <button
                       key={m.id}
                       onClick={() => {
                           setModel(m.id as ModelType);
                           if (m.id === 'gpt-premium') {
                             setResolution('4K');
                             setUseCustomAPI(true);
                             localStorage.setItem('USE_CUSTOM_API', 'true');
                           } else {
                             setUseCustomAPI(false);
                             localStorage.setItem('USE_CUSTOM_API', 'false');
                             if (m.id.includes('pro')) setResolution('4K');
                             else if (m.id.includes('3.1')) setResolution('2K');
                             else setResolution('1K');
                           }
                       }}
                       className={`py-2 px-1 flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-bold border transition-all ${
                         model === m.id ? 'bg-brand-gold text-white border-brand-gold shadow-lg shadow-brand-gold/10' : 'bg-white border-brand-taupe text-stone-500 hover:border-brand-gold/30'
                       }`}
                     >
                       <span className="text-sm">{m.icon}</span>
                       <span>{m.label}</span>
                       <span className={`text-[8px] font-normal opacity-70 ${model === m.id ? 'text-white' : 'text-stone-400'}`}>{m.hint}</span>
                     </button>
                   ))}
                 </div>
              </div>
            </div>

            {showPromptBuilder && (
              <PromptBuilder 
                initialPrompt={prompt} 
                onApply={(p) => { setPrompt(p); setShowPromptBuilder(false); }} 
                onClose={() => setShowPromptBuilder(false)} 
              />
            )}

            {/* Rendering Configuration */}
            <div className="sidebar-section premium-shadow space-y-4">
               <label className="text-[10px] font-bold tracking-[0.2em] text-stone-400 uppercase">渲染引擎配置</label>
               <div className="grid grid-cols-3 gap-2">
                 {(['1K', '2K', '4K'] as const).map(r => (
                    <button 
                      key={r} 
                      onClick={() => {
                        setResolution(r);
                      }} 
                      className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${resolution === r ? 'bg-brand-gold text-white border-brand-gold shadow-lg shadow-brand-gold/10' : 'border-brand-taupe text-stone-400 hover:border-brand-gold/30'}`}
                    >
                     {r}
                   </button>
                 ))}
               </div>
               
               <div className="space-y-2">
                   <div className="grid grid-cols-4 gap-2">
                     <button onClick={() => setAspectRatio('Auto')} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${aspectRatio === 'Auto' ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>Auto</button>
                     {(['1:1', '4:3', '3:4', '16:9', '9:16', '21:9'] as const).map(r => (
                       <button key={r} onClick={() => setAspectRatio(r)} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${aspectRatio === r ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>{r}</button>
                     ))}
                     <button onClick={() => setAspectRatio('Custom')} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${aspectRatio === 'Custom' ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>Custom</button>
                   </div>
                   
                   {aspectRatio === 'Custom' && (
                       <input 
                           type="text" 
                           placeholder="e.g. 16:10 or 1920:1080" 
                           value={customAspectRatio}
                           onChange={(e) => setCustomAspectRatio(e.target.value)}
                           className="w-full p-2 text-xs border border-brand-taupe rounded-xl focus:ring-1 focus:ring-brand-gold bg-white"
                       />
                   )}
               </div>

               <div className="flex items-center gap-2 pt-2 border-t border-brand-taupe/20">
                   <label className="text-[10px] font-bold text-stone-400 uppercase w-12">Seed</label>
                   <input 
                       type="number" 
                       placeholder="Random" 
                       value={seed === undefined ? '' : seed}
                       onChange={(e) => setSeed(e.target.value ? parseInt(e.target.value) : undefined)}
                       className="flex-1 p-2 text-xs border border-brand-taupe rounded-xl focus:ring-1 focus:ring-brand-gold bg-white"
                   />
               </div>

               <div className="pt-2 border-t border-brand-taupe/20 space-y-2">
                   <label className="text-[10px] font-bold text-stone-400 uppercase">命名生成预设 (Preset)</label>
                   <div className="grid grid-cols-3 gap-2">
                     <button onClick={() => setNamingPreset('standard')} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${namingPreset === 'standard' ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>标准</button>
                     <button onClick={() => setNamingPreset('detailed')} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${namingPreset === 'detailed' ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>详细 (推荐)</button>
                     <button onClick={() => setNamingPreset('custom')} className={`py-2 rounded-xl text-[10px] font-bold border transition-all ${namingPreset === 'custom' ? 'bg-brand-charcoal text-white border-brand-charcoal shadow-lg' : 'border-brand-taupe text-stone-400 hover:border-brand-charcoal/30'}`}>自定义</button>
                   </div>
                   {namingPreset === 'custom' && (
                       <input 
                           type="text" 
                           placeholder="输入自定义前缀 (例如: 广州展会项目_)" 
                           value={customPrefix}
                           onChange={(e) => setCustomPrefix(e.target.value)}
                           className="w-full p-2 text-xs border border-brand-taupe rounded-xl focus:ring-1 focus:ring-brand-gold bg-white"
                       />
                   )}
               </div>
            </div>

            {error && <div className="p-4 bg-red-50 text-red-500 text-[10px] font-bold rounded-xl border border-red-100 animate-fade-in">{error}</div>}

            {/* Persistent Action Bar */}
            <div className="sticky bottom-0 bg-brand-cream/90 backdrop-blur-md pt-4 flex gap-4">
               <button onClick={handleReset} className="p-5 rounded-2xl bg-white border border-brand-taupe text-stone-300 hover:text-red-400 transition-colors shadow-sm" title="Reset All"><Trash2 className="w-6 h-6" /></button>
               {isGenerating ? (
                 <button onClick={() => setIsPaused(!isPaused)} className="flex-1 bg-brand-charcoal text-white rounded-2xl font-serif font-bold text-lg shadow-xl flex items-center justify-center gap-3">
                   {isPaused ? <><Play className="w-6 h-6" /> 继续队列</> : <><Pause className="w-6 h-6" /> 暂停渲染</>}
                 </button>
               ) : (
                 <button onClick={handleGenerate} className="flex-1 bg-gold-gradient text-white rounded-[1.5rem] font-serif font-bold text-xl shadow-lg shadow-brand-gold/30 flex items-center justify-center gap-4 hover:scale-[1.01] active:scale-95 transition-all">
                    <Wand2 className="w-7 h-7" /> 开启智能可视化
                 </button>
               )}
            </div>
          </div>

          {/* Result Visualization Canvas */}
          <div className="lg:col-span-8 h-full">
            <GeneratedView 
                tasks={generationHistory} 
                isGenerating={isGenerating} 
                onSetAsReference={handleSetAsReference} 
                onDeleteTask={handleDeleteTask}
                onGenerateVideo={handleGenerateVideo}
                namingPreset={namingPreset}
                customPrefix={customPrefix}
                expectedFrontPx={calculateSofaGrid(dimensions.width, dimensions.depth, resolution).wPx}
            />
          </div>

        </div>
      </main>

      <HistoryModal 
        isOpen={showHistory} 
        onClose={() => setShowHistory(false)} 
        historyItems={historyItems} 
        onHistoryUpdated={refreshStorageStats} 
        onUsePrompt={(p) => {
          setPrompt(p);
          setPromptMode('manual');
          setShowHistory(false);
        }}
        onSelectImage={(item) => {
          const newTask: GenerationTask = {
            id: crypto.randomUUID(),
            channelId: 1,
            channelName: '产品通道 1',
            status: 'success',
            result: {
              imageUrl: item.imageUrl,
              prompt: item.prompt,
              timestamp: item.timestamp
            },
            model: item.model,
            startTime: item.timestamp,
            duration: 0
          };
          setGenerationHistory(prev => [newTask, ...prev].slice(0, MAX_HISTORY_TASKS));
          setShowHistory(false);
        }}
      />
    </div>
  );
};

export default App;
