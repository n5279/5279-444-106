import React, { useState } from 'react';
import { Sparkles, X, Plus, Check } from 'lucide-react';

interface PromptBuilderProps {
  initialPrompt: string;
  onApply: (prompt: string) => void;
  onClose: () => void;
}

const CATEGORIES = {
  Style: ['Photorealistic', 'Cinematic', '3D Render', 'Minimalist', 'Vintage', 'Cyberpunk', 'Watercolor', 'Oil Painting'],
  Lighting: ['Natural Light', 'Studio Lighting', 'Golden Hour', 'Neon Lights', 'Moody Lighting', 'Soft Illumination', 'Volumetric Lighting'],
  Camera: ['Wide Angle', 'Macro', 'Drone View', 'Eye Level', 'Low Angle', 'High Angle', 'Depth of Field'],
  Quality: ['8k Resolution', 'Highly Detailed', 'Masterpiece', 'Trending on ArtStation', 'Unreal Engine 5', 'Sharp Focus']
};

export const PromptBuilder: React.FC<PromptBuilderProps> = ({ initialPrompt, onApply, onClose }) => {
  const [basePrompt, setBasePrompt] = useState(initialPrompt);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());

  const toggleTag = (tag: string) => {
    const newTags = new Set(selectedTags);
    if (newTags.has(tag)) {
      newTags.delete(tag);
    } else {
      newTags.add(tag);
    }
    setSelectedTags(newTags);
  };

  const handleApply = () => {
    const tagsArray = Array.from(selectedTags);
    const finalPrompt = [basePrompt.trim(), ...tagsArray].filter(Boolean).join(', ');
    onApply(finalPrompt);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-stone-100 flex items-center justify-between bg-stone-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-gold/10 text-brand-gold flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-serif font-bold text-brand-charcoal">Prompt Builder</h2>
              <p className="text-xs text-stone-500">Construct detailed prompts with professional modifiers</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-stone-400 hover:text-stone-600 hover:bg-stone-200 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
          {/* Base Prompt */}
          <div className="space-y-3">
            <label className="text-sm font-bold text-brand-charcoal">Base Subject / Concept</label>
            <textarea
              value={basePrompt}
              onChange={(e) => setBasePrompt(e.target.value)}
              placeholder="Describe the main subject of your image..."
              className="w-full h-32 p-4 bg-stone-50 border border-stone-200 rounded-2xl focus:ring-2 focus:ring-brand-gold focus:border-transparent transition-all resize-y text-sm"
            />
          </div>

          {/* Categories */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {Object.entries(CATEGORIES).map(([category, tags]) => (
              <div key={category} className="space-y-3">
                <label className="text-sm font-bold text-brand-charcoal flex items-center gap-2">
                  {category}
                  <span className="text-[10px] font-normal text-stone-400 bg-stone-100 px-2 py-0.5 rounded-full">
                    {tags.filter(t => selectedTags.has(t)).length} selected
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {tags.map(tag => {
                    const isSelected = selectedTags.has(tag);
                    return (
                      <button
                        key={tag}
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 border ${
                          isSelected 
                            ? 'bg-brand-gold text-white border-brand-gold shadow-md shadow-brand-gold/20' 
                            : 'bg-white text-stone-600 border-stone-200 hover:border-brand-gold/50 hover:bg-brand-gold/5'
                        }`}
                      >
                        {isSelected ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 border-t border-stone-100 bg-stone-50 flex flex-col gap-4">
          <div className="p-4 bg-white border border-stone-200 rounded-2xl">
            <p className="text-xs font-bold text-stone-400 mb-2 uppercase tracking-wider">Preview</p>
            <p className="text-sm text-brand-charcoal leading-relaxed">
              {[basePrompt.trim(), ...Array.from(selectedTags)].filter(Boolean).join(', ') || 'Your prompt will appear here...'}
            </p>
          </div>
          <div className="flex justify-end gap-3">
            <button onClick={onClose} className="px-6 py-3 rounded-xl text-sm font-bold text-stone-500 hover:bg-stone-200 transition-colors">
              Cancel
            </button>
            <button 
              onClick={handleApply}
              className="px-8 py-3 rounded-xl text-sm font-bold text-white bg-brand-charcoal hover:bg-brand-gold shadow-lg transition-colors flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              Apply Prompt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
