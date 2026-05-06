import React, { useState, useEffect } from 'react';
import { Copy, Check, Settings2, Download, Wand2, Loader2 } from 'lucide-react';
import { generateSvgFromImage } from '../services/geminiService';

interface SvgPreviewerProps {
  dimensions: { width: number; depth: number; height: number };
  imageUrl?: string;
  measurements?: {
    pixelWFront: number;
    pixelWSide: number;
    pixelHSide: number;
    calculatedD: number;
    calculatedH: number;
    mmPerPx: number;
  };
  labelAlignmentMode?: 'default' | 'locked';
  onUpdateDimensions?: (d: number, h: number) => void;
}

export const SvgPreviewer: React.FC<SvgPreviewerProps> = ({ dimensions, imageUrl, measurements, labelAlignmentMode, onUpdateDimensions }) => {
  const [baseSvgCode, setBaseSvgCode] = useState('');
  const [derivedSvgCode, setDerivedSvgCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [color, setColor] = useState('#FF6B00');
  const [syncScale, setSyncScale] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [isVectorizing, setIsVectorizing] = useState(false);
  
  const [showDimensions, setShowDimensions] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [offset, setOffset] = useState(0);
  const [renderMode, setRenderMode] = useState<'Draft' | 'High-Fidelity'>('High-Fidelity');
  const [annotationScale, setAnnotationScale] = useState(1);
  const [smoothLines, setSmoothLines] = useState(true);
  const [realDimensions, setRealDimensions] = useState<{d: number, h: number} | null>(null);
  const [localAlignmentMode, setLocalAlignmentMode] = useState<'default' | 'locked'>(labelAlignmentMode || 'default');
  
  const [isRealTimeMeasurement, setIsRealTimeMeasurement] = useState(true);
  const [isRatioSync, setIsRatioSync] = useState(false);
  const [showErrorVisuals, setShowErrorVisuals] = useState(false);

  useEffect(() => {
    if (isRatioSync && measurements && onUpdateDimensions) {
      onUpdateDimensions(measurements.calculatedD, measurements.calculatedH);
    }
  }, [isRatioSync, measurements, onUpdateDimensions]);

  useEffect(() => {
    if (labelAlignmentMode) {
      setLocalAlignmentMode(labelAlignmentMode);
    }
  }, [labelAlignmentMode]);

  useEffect(() => {
    const generateSofaSVG = (wMm: number, dMm: number, hMm: number, strokeColor: string, isScaled: boolean) => {
      const svgWidth = 1200;
      const svgHeight = 800;
      
      let wPx = 200;
      let dPx = 100;
      let hPx = 150;
      
      if (isScaled) {
        const k = 3.95; // 4K scale factor
        wPx = wMm / k;
        dPx = dMm / k;
        hPx = hMm / k;
      }

      const projPx = Math.round(wPx * 0.707 + dPx * 0.707);
      const projMm = Math.round(wMm * 0.707 + dMm * 0.707);

      // Grid cell dimensions
      const cellW = svgWidth / 3;
      const cellH = svgHeight / 2;

      // Helper to generate a dimension line
      const dimLine = (x: number, y: number, length: number, label: string, isVertical: boolean = false, isDeviating: boolean = false) => {
        const fontSize = 14 * annotationScale;
        const offset = 10 * annotationScale;
        const color = isDeviating ? '#EF4444' : strokeColor;
        
        if (isVertical) {
          return `
            <g>
              <line x1="${x}" y1="${y}" x2="${x}" y2="${y + length}" stroke="${color}" stroke-width="2" />
              <line x1="${x - 5}" y1="${y}" x2="${x + 5}" y2="${y}" stroke="${color}" stroke-width="2" />
              <line x1="${x - 5}" y1="${y + length}" x2="${x + 5}" y2="${y + length}" stroke="${color}" stroke-width="2" />
              <text x="${x + 15 + offset}" y="${y + length / 2}" fill="${color}" font-size="${fontSize}" font-family="monospace" text-anchor="middle" transform="rotate(90, ${x + 15 + offset}, ${y + length / 2})">${label}</text>
            </g>
          `;
        } else {
          return `
            <g>
              <line x1="${x}" y1="${y}" x2="${x + length}" y2="${y}" stroke="${color}" stroke-width="2" />
              <line x1="${x}" y1="${y - 5}" x2="${x}" y2="${y + 5}" stroke="${color}" stroke-width="2" />
              <line x1="${x + length}" y1="${y - 5}" x2="${x + length}" y2="${y + 5}" stroke="${color}" stroke-width="2" />
              <text x="${x + length / 2}" y="${y - offset}" fill="${color}" font-size="${fontSize}" font-family="monospace" text-anchor="middle">${label}</text>
            </g>
          `;
        }
      };

      const displayD = localAlignmentMode === 'default' && measurements ? measurements.calculatedD : dMm;
      const displayH = localAlignmentMode === 'default' && measurements ? measurements.calculatedH : hMm;
      
      const isDDeviating = Math.abs(displayD - dMm) / dMm > 0.05;
      const isHDeviating = Math.abs(displayH - hMm) / hMm > 0.05;

      const isForcedDDeviating = localAlignmentMode === 'locked' && measurements && Math.abs(measurements.calculatedD - dMm) / dMm > 0.05;
      const isForcedHDeviating = localAlignmentMode === 'locked' && measurements && Math.abs(measurements.calculatedH - hMm) / hMm > 0.05;

      return `<svg width="100%" height="100%" viewBox="0 0 ${svgWidth} ${svgHeight}" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="${smoothLines ? 'round' : 'miter'}">
  <defs>
    <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
      <rect width="20" height="20" fill="none" stroke="#e5e7eb" stroke-width="0.5"/>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#grid)" />
  
  <!-- Grid Lines -->
  <line x1="${cellW}" y1="0" x2="${cellW}" y2="${svgHeight}" stroke="#e5e7eb" stroke-width="2" stroke-dasharray="5,5" />
  <line x1="${cellW * 2}" y1="0" x2="${cellW * 2}" y2="${svgHeight}" stroke="#e5e7eb" stroke-width="2" stroke-dasharray="5,5" />
  <line x1="0" y1="${cellH}" x2="${svgWidth}" y2="${cellH}" stroke="#e5e7eb" stroke-width="2" stroke-dasharray="5,5" />

  <!-- Top Left: Left Profile (D, H) -->
  <text x="20" y="30" fill="#9ca3af" font-size="16" font-family="sans-serif">正左侧侧视图</text>
  ${dimLine((cellW - dPx) / 2, cellH - 50, dPx, `D: ${displayD}mm`, false, isDDeviating || isForcedDDeviating)}
  ${dimLine((cellW + dPx) / 2 + 20, (cellH - hPx) / 2, hPx, `H: ${displayH}mm`, true, isHDeviating || isForcedHDeviating)}

  <!-- Top Middle: Front View (W, H) -->
  <text x="${cellW + 20}" y="30" fill="#9ca3af" font-size="16" font-family="sans-serif">正视图</text>
  ${dimLine(cellW + (cellW - wPx) / 2, cellH - 50, wPx, `W: ${wMm}mm`)}
  ${dimLine(cellW + (cellW + wPx) / 2 + 20, (cellH - hPx) / 2, hPx, `H: ${displayH}mm`, true, isHDeviating || isForcedHDeviating)}

  <!-- Top Right: Right Profile (D, H) -->
  <text x="${cellW * 2 + 20}" y="30" fill="#9ca3af" font-size="16" font-family="sans-serif">正右侧侧视图</text>
  ${dimLine(cellW * 2 + (cellW - dPx) / 2, cellH - 50, dPx, `D: ${displayD}mm`, false, isDDeviating || isForcedDDeviating)}
  ${dimLine(cellW * 2 + (cellW + dPx) / 2 + 20, (cellH - hPx) / 2, hPx, `H: ${displayH}mm`, true, isHDeviating || isForcedHDeviating)}

  <!-- Bottom Left: Left 45 (Proj) -->
  <text x="20" y="${cellH + 30}" fill="#9ca3af" font-size="16" font-family="sans-serif">左 45° 视图</text>
  ${dimLine((cellW - projPx) / 2, svgHeight - 50, projPx, `Proj: ${projMm}mm`)}

  <!-- Bottom Middle: Back View (W, H) -->
  <text x="${cellW + 20}" y="${cellH + 30}" fill="#9ca3af" font-size="16" font-family="sans-serif">后视图</text>
  ${dimLine(cellW + (cellW - wPx) / 2, svgHeight - 50, wPx, `W: ${wMm}mm`)}
  ${dimLine(cellW + (cellW + wPx) / 2 + 20, cellH + (cellH - hPx) / 2, hPx, `H: ${displayH}mm`, true, isHDeviating || isForcedHDeviating)}

  <!-- Bottom Right: Right 45 (Proj) -->
  <text x="${cellW * 2 + 20}" y="${cellH + 30}" fill="#9ca3af" font-size="16" font-family="sans-serif">右 45° 视图</text>
  ${dimLine(cellW * 2 + (cellW - projPx) / 2, svgHeight - 50, projPx, `Proj: ${projMm}mm`)}

</svg>`;
    };

    // Only regenerate default SVG if we haven't vectorized an image
    if (!baseSvgCode.includes('path d=')) {
      const newSvg = generateSofaSVG(dimensions.width, dimensions.depth, dimensions.height, color, syncScale);
      setBaseSvgCode(newSvg);
      setDerivedSvgCode(newSvg);
    }
  }, [dimensions, color, syncScale, measurements, localAlignmentMode]);

  // Apply settings to vectorized SVG if it exists
  useEffect(() => {
    if (baseSvgCode.includes('path d=')) {
      let updatedSvg = baseSvgCode;
      
      // Update stroke-linejoin based on render mode
      if (renderMode === 'High-Fidelity') {
        updatedSvg = updatedSvg.replace(/stroke-linejoin="[^"]*"/g, 'stroke-linejoin="round"');
        if (!updatedSvg.includes('stroke-linejoin')) {
          updatedSvg = updatedSvg.replace('<svg ', '<svg stroke-linejoin="round" ');
        }
      } else {
        updatedSvg = updatedSvg.replace(/stroke-linejoin="[^"]*"/g, 'stroke-linejoin="miter"');
      }

      // Update color
      updatedSvg = updatedSvg.replace(/stroke="#FF6B00"/g, `stroke="${color}"`);
      updatedSvg = updatedSvg.replace(/fill="#FF6B00"/g, `fill="${color}"`);
      updatedSvg = updatedSvg.replace(/stroke="#000000"/g, `stroke="${color === '#000000' ? '#FF6B00' : '#000000'}"`);
      
      updatedSvg = updatedSvg.replace(/stroke="#[A-Fa-f0-9]{6}"/gi, (match) => {
        const m = match.toLowerCase();
        if (m === 'stroke="#000000"') return match; // Keep sofa black
        if (m === 'stroke="#ef4444"') return match; // Keep warning red
        return `stroke="${color}"`;
      });
      updatedSvg = updatedSvg.replace(/fill="#[A-Fa-f0-9]{6}"/gi, (match) => {
        const m = match.toLowerCase();
        if (m === 'fill="#000000"') return match; // Keep sofa black
        if (m === 'fill="none"') return match;
        if (m === 'fill="#ef4444"') return match; // Keep warning red
        return `fill="${color}"`;
      });

      // Toggle Layers
      if (!showDimensions) {
        updatedSvg = updatedSvg.replace(/<g id="dimensions"[^>]*>[\s\S]*?<\/g>/gi, '');
        // Also try to remove any <g> that has stroke="#FF6B00" or the selected color if id="dimensions" is missing
        updatedSvg = updatedSvg.replace(new RegExp(`<g[^>]*stroke="${color}"[^>]*>[\\s\\S]*?<\\/g>`, 'gi'), '');
      }
      
      if (!showContours) {
        updatedSvg = updatedSvg.replace(/<path[^>]*stroke="#000000"[^>]*>/gi, '');
        updatedSvg = updatedSvg.replace(/<path[^>]*stroke="black"[^>]*>/gi, '');
      }

      // Apply offset to dimension lines (simple regex approach for demonstration, assuming standard structure)
      // This is a basic implementation, a full SVG parser would be needed for robust offset manipulation
      if (offset !== 0 && showDimensions) {
         updatedSvg = updatedSvg.replace(/<line x1="(\d+(?:\.\d+)?)" y1="(\d+(?:\.\d+)?)" x2="(\d+(?:\.\d+)?)" y2="(\d+(?:\.\d+)?)"/g, (match, x1, y1, x2, y2) => {
             return `<line x1="${x1}" y1="${parseFloat(y1) - offset}" x2="${x2}" y2="${parseFloat(y2) - offset}"`;
         });
         updatedSvg = updatedSvg.replace(/<text x="(\d+(?:\.\d+)?)" y="(\d+(?:\.\d+)?)"/g, (match, x, y) => {
             return `<text x="${x}" y="${parseFloat(y) - offset}"`;
         });
      }

      if (updatedSvg !== derivedSvgCode) {
        setDerivedSvgCode(updatedSvg);
      }
    }
  }, [baseSvgCode, color, renderMode, showDimensions, showContours, offset]);

  const handleVectorize = async () => {
    if (!imageUrl) return;
    setIsVectorizing(true);
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        const result = await generateSvgFromImage(base64, dimensions, localAlignmentMode, showErrorVisuals, isRealTimeMeasurement, (msg) => console.log(msg));
        setBaseSvgCode(result.svg);
        setDerivedSvgCode(result.svg);
        setRealDimensions({ d: result.realD, h: result.realH });
        setIsVectorizing(false);
      };
      reader.readAsDataURL(blob);
    } catch (error) {
      console.error(error);
      setIsVectorizing(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(derivedSvgCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([derivedSvgCode], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dimensions-${dimensions.width}x${dimensions.depth}x${dimensions.height}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mt-4 bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-sm flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 bg-stone-50/50">
        <h4 className="text-xs font-bold text-brand-charcoal font-serif flex items-center gap-2">
          SVG 标注生成器
        </h4>
        <div className="flex items-center gap-2">
          {imageUrl && (
            <button 
              onClick={handleVectorize}
              disabled={isVectorizing}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-50 border border-purple-200 text-purple-700 rounded-md text-[10px] font-bold hover:bg-purple-100 transition-colors disabled:opacity-50"
              title="Generate SVG from Image"
            >
              {isVectorizing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
              {isVectorizing ? 'Vectorizing...' : 'Vectorize Image'}
            </button>
          )}
          <button 
            onClick={() => setShowSettings(!showSettings)}
            className={`p-1.5 rounded-md transition-colors ${showSettings ? 'bg-stone-200 text-brand-charcoal' : 'text-stone-400 hover:text-brand-charcoal hover:bg-stone-100'}`}
            title="Settings"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button 
            onClick={handleDownload}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-stone-200 text-brand-charcoal rounded-md text-[10px] font-bold hover:bg-stone-50 transition-colors"
            title="Download SVG"
          >
            <Download className="w-3 h-3" />
            Download
          </button>
          <button 
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-charcoal text-white rounded-md text-[10px] font-bold hover:bg-brand-charcoal/90 transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied!' : 'Copy SVG'}
          </button>
        </div>
      </div>

      {showSettings && (
        <div className="p-3 bg-stone-50 border-b border-stone-100 flex flex-col gap-3">
          {(realDimensions || measurements) && (
            <div className="flex flex-col gap-2 p-2 bg-white rounded border border-stone-200">
              <span className="text-[10px] font-bold text-stone-700">真实比例校验 (Real Ratio Validation)</span>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-stone-500">基准宽度 (W):</span>
                <span className="font-mono">{dimensions.width} mm</span>
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-stone-500">实测深度 (D):</span>
                <span className={`font-mono font-bold ${Math.abs((realDimensions?.d || measurements?.calculatedD || dimensions.depth) - dimensions.depth) / dimensions.depth > 0.05 ? 'text-red-500' : 'text-green-500'}`}>
                  {realDimensions?.d || measurements?.calculatedD} mm (期望: {dimensions.depth} mm)
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-stone-500">实测高度 (H):</span>
                <span className={`font-mono font-bold ${Math.abs((realDimensions?.h || measurements?.calculatedH || dimensions.height) - dimensions.height) / dimensions.height > 0.05 ? 'text-red-500' : 'text-green-500'}`}>
                  {realDimensions?.h || measurements?.calculatedH} mm (期望: {dimensions.height} mm)
                </span>
              </div>
              {(Math.abs((realDimensions?.d || measurements?.calculatedD || dimensions.depth) - dimensions.depth) / dimensions.depth > 0.05 || Math.abs((realDimensions?.h || measurements?.calculatedH || dimensions.height) - dimensions.height) / dimensions.height > 0.05) && (
                <div className="text-[9px] text-red-500 mt-1">
                  ⚠️ 线稿生成比例失真，建议调整 D/H 权重提示词
                </div>
              )}
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">标注模式 (Label Mode)</span>
            <div className="flex bg-stone-200 rounded-md p-0.5">
                <button 
                    onClick={() => setLocalAlignmentMode('default')}
                    className={`px-2 py-1 text-[9px] font-bold rounded-sm transition-all ${localAlignmentMode === 'default' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-500 hover:text-brand-charcoal'}`}
                    title="Auto (Measured)"
                >
                    Auto
                </button>
                <button 
                    onClick={() => setLocalAlignmentMode('locked')}
                    className={`px-2 py-1 text-[9px] font-bold rounded-sm transition-all ${localAlignmentMode === 'locked' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-500 hover:text-brand-charcoal'}`}
                    title="Locked (User Input)"
                >
                    Locked
                </button>
            </div>
          </div>
          {localAlignmentMode === 'locked' && (Math.abs((realDimensions?.d || measurements?.calculatedD || dimensions.depth) - dimensions.depth) / dimensions.depth > 0.05 || Math.abs((realDimensions?.h || measurements?.calculatedH || dimensions.height) - dimensions.height) / dimensions.height > 0.05) && (
            <div className="text-[9px] text-red-500 bg-red-50 p-2 rounded border border-red-100">
              ⚠️ 强行标注可能导致图纸失真。当前图像的实际比例与您锁定的尺寸存在较大偏差。
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">标注颜色 (Color)</span>
            <div className="flex gap-2">
              <button 
                onClick={() => setColor('#FF6B00')}
                className={`w-5 h-5 rounded-full bg-[#FF6B00] border-2 ${color === '#FF6B00' ? 'border-brand-charcoal' : 'border-transparent'}`}
                title="Orange"
              />
              <button 
                onClick={() => setColor('#000000')}
                className={`w-5 h-5 rounded-full bg-black border-2 ${color === '#000000' ? 'border-brand-gold' : 'border-transparent'}`}
                title="Black"
              />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">实时测量模式 (Real-time Measurement)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setIsRealTimeMeasurement(!isRealTimeMeasurement)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${isRealTimeMeasurement ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${isRealTimeMeasurement ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">比例回传 (Ratio Sync)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setIsRatioSync(!isRatioSync)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${isRatioSync ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${isRatioSync ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">误差可视化 (Error Visuals)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setShowErrorVisuals(!showErrorVisuals)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${showErrorVisuals ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${showErrorVisuals ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">显示标注 (Show Dimensions)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setShowDimensions(!showDimensions)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${showDimensions ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${showDimensions ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">显示线稿 (Show Contours)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setShowContours(!showContours)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${showContours ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${showContours ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">标注偏移 (Offset)</span>
            <input 
              type="range" 
              min="-50" 
              max="50" 
              step="5" 
              value={offset} 
              onChange={(e) => setOffset(parseInt(e.target.value))}
              className="w-24 accent-brand-gold"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">渲染模式 (Render Mode)</span>
            <div className="flex bg-stone-200 rounded-md p-0.5">
                <button 
                    onClick={() => setRenderMode('Draft')}
                    className={`px-2 py-1 text-[9px] font-bold rounded-sm transition-all ${renderMode === 'Draft' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-500 hover:text-brand-charcoal'}`}
                >
                    Draft
                </button>
                <button 
                    onClick={() => setRenderMode('High-Fidelity')}
                    className={`px-2 py-1 text-[9px] font-bold rounded-sm transition-all ${renderMode === 'High-Fidelity' ? 'bg-white text-brand-charcoal shadow-sm' : 'text-stone-500 hover:text-brand-charcoal'}`}
                >
                    High-Fidelity
                </button>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-500">比例尺同步 (1px ≈ 3.9mm)</span>
            <label className="flex items-center gap-2 cursor-pointer group" onClick={() => setSyncScale(!syncScale)}>
                <div className={`w-8 h-4 rounded-full transition-colors relative ${syncScale ? 'bg-brand-gold' : 'bg-stone-300'}`}>
                    <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${syncScale ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </div>
            </label>
          </div>
        </div>
      )}

      <div className="flex flex-col h-64">
        {/* Live Preview */}
        <div className="flex-1 relative bg-stone-50 overflow-hidden border-b border-stone-100">
          <div 
            className="absolute inset-0 w-full h-full"
            dangerouslySetInnerHTML={{ __html: derivedSvgCode }}
          />
        </div>
        
        {/* Code Editor (Read-only) */}
        <div className="h-24 bg-stone-900 p-3 overflow-y-auto custom-scrollbar">
          <pre className="text-[9px] text-stone-300 font-mono whitespace-pre-wrap break-all">
            {derivedSvgCode}
          </pre>
        </div>
      </div>
    </div>
  );
};
