import React, { useState, useEffect } from 'react';
import { Settings2, Copy, Check, ChevronRight, ChevronDown, RefreshCw, Zap, TrendingUp, BarChart3, Pin, PinOff, Ruler, Maximize2 } from 'lucide-react';
import { AEPData } from '../types';
import { PHY_MAPPINGS, TREND_KEYWORDS } from '../constants';
import ReactMarkdown from 'react-markdown';

interface AEPPanelProps {
  data: AEPData | null;
  onUpdate: (newData: AEPData) => void;
  isOpen: boolean;
  onToggle: () => void;
  isPinned: boolean;
  onPinToggle: () => void;
}

export const AEPPanel: React.FC<AEPPanelProps> = ({ data, onUpdate, isOpen, onToggle, isPinned, onPinToggle }) => {
  const [isEditing, setIsEditing] = useState<{ [key: string]: boolean }>({
    l2: false,
    l3: false,
    phy: true // Default to manual for PHY as requested
  });
  const [copied, setCopied] = useState(false);
  const [storyCopied, setStoryCopied] = useState(false);

  if (!data) return null;

  const handlePhyChange = (key: keyof typeof data.phy, value: number) => {
    const newData = {
      ...data,
      phy: {
        ...data.phy,
        [key]: value
      }
    };
    onUpdate(newData);
  };

  const refreshInspiration = (type: 'style' | 'structure' | 'material') => {
    // @ts-ignore
    const keywords = TREND_KEYWORDS[type];
    // Pick random keywords
    const shuffled = [...keywords].sort(() => 0.5 - Math.random());
    
    let newData;
    if (type === 'style') {
        const selected = shuffled[0];
        // Remove # for display
        newData = { ...data, style: selected.replace(/^#/, '') };
    } else {
        const selected = shuffled.slice(0, 2);
        const currentList = type === 'structure' ? data.l2_structure : data.l3_material;
        const newList = [...new Set([...currentList, ...selected])]; // Unique
        newData = {
            ...data,
            [type === 'structure' ? 'l2_structure' : 'l3_material']: newList
        };
    }
    onUpdate(newData);
  };

  const copyText = (text: string, setCopiedState: (val: boolean) => void) => {
    navigator.clipboard.writeText(text);
    setCopiedState(true);
    setTimeout(() => setCopiedState(false), 2000);
  };

  const copyFullPackage = () => {
      const fullText = `
【产品卖点】
${data.marketingCopy}

【美学参数】
风格：${data.style}
趋势指数：${data.trendScore}
结构特征：${data.l2_structure.join(', ')}
材质肌理：${data.l3_material.join(', ')}

【营销叙事】
${data.marketingStory || '暂无叙事'}
      `.trim();
      copyText(fullText, setCopied);
  };

  const getPhyLabel = (key: string, value: number) => {
    const mapping = PHY_MAPPINGS[key as keyof typeof PHY_MAPPINGS];
    if (!mapping) return '';
    const found = mapping.find(m => value >= m.min && value <= m.max);
    return found ? found.label : '';
  };

  // Trend Score Visualization (Ring Chart Mock using CSS Conic Gradient)
  const trendPercentage = Math.round(data.trendScore * 100);
  const trendColor = trendPercentage > 80 ? '#F59E0B' : trendPercentage > 60 ? '#8B5CF6' : '#6B7280'; // Gold, Purple, Gray

  return (
    <div className={`fixed right-0 top-20 bottom-0 bg-white shadow-2xl transition-transform duration-300 z-30 w-80 flex flex-col border-l border-brand-taupe ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}>
      <div className="p-5 border-b border-brand-taupe flex justify-between items-center bg-brand-beige/30">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-brand-gold/10 flex items-center justify-center text-brand-gold">
            <Settings2 size={16} />
          </div>
          <div>
            <h2 className="font-serif font-bold text-brand-charcoal text-sm">AEP 美学特征</h2>
            <p className="text-[9px] text-stone-400 font-bold uppercase tracking-wider">Aesthetic Features</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button 
            onClick={onPinToggle} 
            className={`p-2 rounded-full transition-colors ${isPinned ? 'bg-brand-gold/10 text-brand-gold' : 'hover:bg-brand-taupe/20 text-stone-400'}`}
            title={isPinned ? "取消固定 (Unpin)" : "固定面板 (Pin)"}
          >
            {isPinned ? <Pin size={16} className="fill-current" /> : <PinOff size={16} />}
          </button>
          <button onClick={onToggle} className="p-2 hover:bg-brand-taupe/20 rounded-full transition-colors" title="收起面板 (Collapse)">
            <ChevronRight size={18} className="text-stone-400" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-8 custom-scrollbar">
        {/* L1 Style & Trend Score */}
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">L1 风格定位</h3>
                <button 
                  onClick={() => refreshInspiration('style')}
                  className="flex items-center gap-1 text-[10px] text-brand-gold hover:text-brand-charcoal transition-colors font-bold bg-brand-gold/5 px-2 py-1 rounded-full hover:bg-brand-gold/20"
                >
                  <RefreshCw size={10} /> 灵感刷新
                </button>
            </div>
            <div className="p-4 bg-brand-beige/30 rounded-2xl border border-brand-taupe flex items-center justify-between">
                <div>
                    <span className="block text-lg font-serif font-bold text-brand-charcoal">{data.style.split('(')[0]}</span>
                    <span className="text-[10px] text-stone-400 font-sans">{data.style.includes('(') ? data.style.split('(')[1].replace(')', '') : ''}</span>
                </div>
                {/* Trend Score Visualization */}
                <div className="relative w-12 h-12 flex items-center justify-center">
                    <svg className="w-full h-full transform -rotate-90">
                        <circle cx="24" cy="24" r="20" stroke="#E5E5E5" strokeWidth="4" fill="none" />
                        <circle 
                            cx="24" cy="24" r="20" 
                            stroke={trendColor} 
                            strokeWidth="4" 
                            fill="none" 
                            strokeDasharray="126" 
                            strokeDashoffset={126 - (126 * trendPercentage) / 100}
                            className="transition-all duration-1000 ease-out"
                        />
                    </svg>
                    <span className="absolute text-[10px] font-bold text-brand-charcoal">{data.trendScore}</span>
                </div>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-stone-400">
                <TrendingUp size={12} className="text-brand-gold" />
                <span>趋势指数 (Trend Score)</span>
            </div>
        </div>

        {/* DIM Dimensions & R&D - MOVED HERE */}
        <div className="space-y-4 pt-4 border-t border-brand-taupe">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">DIM 尺寸与研发参考</h3>
            <div className="flex items-center gap-1 text-[9px] text-stone-400">
                <Ruler size={10} /> 估算参考
            </div>
          </div>

          {data.dimensionEstimate && (
            <div className="grid grid-cols-3 gap-2">
                <div className="p-2 bg-brand-beige/20 rounded-xl border border-brand-taupe/50 text-center">
                    <span className="block text-[8px] text-stone-400 uppercase">Width (W)</span>
                    <span className="text-xs font-bold text-brand-charcoal">{data.dimensionEstimate.estW}mm</span>
                </div>
                <div className="p-2 bg-brand-beige/20 rounded-xl border border-brand-taupe/50 text-center">
                    <span className="block text-[8px] text-stone-400 uppercase">Depth (D)</span>
                    <span className="text-xs font-bold text-brand-charcoal">{data.dimensionEstimate.estD}mm</span>
                </div>
                <div className="p-2 bg-brand-beige/20 rounded-xl border border-brand-taupe/50 text-center">
                    <span className="block text-[8px] text-stone-400 uppercase">Height (H)</span>
                    <span className="text-xs font-bold text-brand-charcoal">{data.dimensionEstimate.estH}mm</span>
                </div>
            </div>
          )}

          {data.localDimensions && data.localDimensions.length > 0 && (
            <div className="space-y-2">
                <label className="text-[10px] font-bold text-stone-400 uppercase">局部尺寸参考 (R&D)</label>
                <div className="space-y-1.5">
                    {(() => {
                        const order = ["座高", "座宽", "座深", "扶手宽度", "扶手高度", "靠背高度", "脚高"];
                        const dims = [...data.localDimensions];
                        order.forEach(part => {
                            if (!dims.find(d => d.part === part)) {
                                dims.push({ part, value: "待估算" });
                            }
                        });
                        return dims.sort((a, b) => {
                            const idxA = order.indexOf(a.part);
                            const idxB = order.indexOf(b.part);
                            if (idxA === -1 && idxB === -1) return 0;
                            if (idxA === -1) return 1;
                            if (idxB === -1) return -1;
                            return idxA - idxB;
                        }).map((dim, i) => (
                            <div key={i} className="flex justify-between items-center p-2 bg-white border border-brand-taupe rounded-lg shadow-sm">
                                <span className="text-[10px] font-medium text-brand-charcoal">{dim.part}</span>
                                <span className="text-[10px] font-bold text-brand-gold">{dim.value}</span>
                            </div>
                        ));
                    })()}
                </div>
            </div>
          )}
        </div>

        {/* L2 Structure */}
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">L2 结构特征</h3>
            <button 
              onClick={() => refreshInspiration('structure')}
              className="flex items-center gap-1 text-[10px] text-brand-gold hover:text-brand-charcoal transition-colors font-bold bg-brand-gold/5 px-2 py-1 rounded-full hover:bg-brand-gold/20"
            >
              <RefreshCw size={10} /> 灵感刷新
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.l2_structure.map((tag, i) => (
              <span key={i} className="px-3 py-1.5 bg-white border border-brand-taupe rounded-lg text-xs font-medium text-brand-charcoal shadow-sm hover:border-brand-gold transition-colors cursor-default">
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* L3 Material */}
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">L3 材质肌理</h3>
            <button 
              onClick={() => refreshInspiration('material')}
              className="flex items-center gap-1 text-[10px] text-brand-gold hover:text-brand-charcoal transition-colors font-bold bg-brand-gold/5 px-2 py-1 rounded-full hover:bg-brand-gold/20"
            >
              <RefreshCw size={10} /> 灵感刷新
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.l3_material.map((tag, i) => (
              <span key={i} className="px-3 py-1.5 bg-white border border-brand-taupe rounded-lg text-xs font-medium text-brand-charcoal shadow-sm hover:border-brand-gold transition-colors cursor-default">
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* PHY Attributes */}
        <div className="space-y-4 pt-4 border-t border-brand-taupe">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">PHY 物理属性</h3>
            <div className="flex items-center gap-2">
                <span className="text-[9px] text-stone-400">参数即所得</span>
                <div className={`w-2 h-2 rounded-full ${isEditing.phy ? 'bg-green-400' : 'bg-stone-300'}`}></div>
            </div>
          </div>
          
          <div className="space-y-6">
            {Object.entries(data.phy).map(([key, value]) => (
              <div key={key} className="space-y-2 group">
                <div className="flex justify-between text-xs items-center">
                  <span className="text-brand-charcoal font-medium capitalize flex items-center gap-2">
                      {key === 'glossiness' && '光泽度'}
                      {key === 'roughness' && '粗糙度'}
                      {key === 'visualWeight' && '视觉重感'}
                      <span className="text-[9px] text-stone-400 font-normal">({key})</span>
                  </span>
                  <span className="font-bold text-brand-gold bg-brand-gold/5 px-2 py-0.5 rounded text-[10px]">{value}%</span>
                </div>
                <div className="relative h-6 flex items-center">
                    <input
                    type="range"
                    min="10"
                    max="90"
                    step="1"
                    value={value as number}
                    disabled={!isEditing.phy}
                    onChange={(e) => handlePhyChange(key as keyof typeof data.phy, parseInt(e.target.value))}
                    className="w-full h-1.5 bg-brand-taupe rounded-lg appearance-none cursor-pointer accent-brand-charcoal hover:accent-brand-gold transition-all"
                    />
                </div>
                <div className="flex justify-between text-[9px] text-stone-400 font-medium">
                    <span>{getPhyLabel(key, 10)}</span>
                    <span className="text-brand-gold">{getPhyLabel(key, value as number)}</span>
                    <span>{getPhyLabel(key, 90)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Marketing Narrative */}
        <div className="pt-6 border-t border-brand-taupe space-y-4">
          <h3 className="text-xs font-bold text-stone-400 uppercase tracking-widest">产品GEO营销卖点</h3>
          
          <div className="p-4 bg-brand-beige/30 rounded-2xl border border-brand-taupe space-y-3">
              <div>
                  <h4 className="text-xs font-bold text-brand-charcoal mb-1">产品卖点</h4>
                  <div className="text-[10px] text-stone-500 leading-relaxed [&>p]:mb-2 [&>ul]:list-disc [&>ul]:pl-4 [&>ul]:mb-2 [&>ol]:list-decimal [&>ol]:pl-4 [&>ol]:mb-2 [&>h1]:font-bold [&>h1]:text-brand-charcoal [&>h1]:mb-2 [&>h2]:font-bold [&>h2]:text-brand-charcoal [&>h2]:mb-1 [&>h3]:font-bold [&>h3]:text-brand-charcoal [&>h3]:mb-1 [&>strong]:text-brand-charcoal">
                      <ReactMarkdown>{data.marketingCopy}</ReactMarkdown>
                  </div>
              </div>
              <div className="h-px bg-brand-taupe/50"></div>
              <div>
                  <h4 className="text-xs font-bold text-brand-charcoal mb-1">情绪叙事</h4>
                  <p className="text-[10px] text-stone-500 leading-relaxed italic">
                      "{data.marketingStory || '正在生成叙事...'}"
                  </p>
              </div>
          </div>

          <button 
            onClick={copyFullPackage}
            className="w-full py-3 bg-brand-charcoal text-white rounded-xl text-xs font-bold shadow-lg hover:bg-brand-gold transition-colors flex items-center justify-center gap-2"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已复制全部资料' : '一键导出营销资料'}
          </button>
        </div>
      </div>
    </div>
  );
};
