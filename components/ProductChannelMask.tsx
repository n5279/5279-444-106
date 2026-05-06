import React, { useState, useRef, useEffect } from 'react';
import { X, Save, Undo2, MousePointer2 } from './Icons';
import { MaskRect } from '../types';

interface ProductChannelMaskProps {
  imageUrl: string;
  initialRects?: MaskRect[];
  onClose: () => void;
  onSave: (cleanImageBlob: Blob, maskImageBlob: Blob, rects: MaskRect[], maskDataUrl: string, maskOverlayUrl: string) => void;
}

export const ProductChannelMask: React.FC<ProductChannelMaskProps> = ({
  imageUrl,
  initialRects,
  onClose,
  onSave
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [rects, setRects] = useState<MaskRect[]>(initialRects || []);
  const [isDrawing, setIsDrawing] = useState(false);
  const [startPos, setStartPos] = useState<{ x: number, y: number } | null>(null);
  const [currentRect, setCurrentRect] = useState<MaskRect | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Load image
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setImage(img);
    };
    img.src = imageUrl;
  }, [imageUrl]);

  // Draw canvas
  useEffect(() => {
    if (!image || !canvasRef.current || !containerRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size to match image aspect ratio but fit in container
    const container = containerRef.current;
    const containerRatio = container.clientWidth / container.clientHeight;
    const imageRatio = image.width / image.height;

    let drawWidth, drawHeight;
    if (imageRatio > containerRatio) {
      drawWidth = container.clientWidth;
      drawHeight = drawWidth / imageRatio;
    } else {
      drawHeight = container.clientHeight;
      drawWidth = drawHeight * imageRatio;
    }

    canvas.width = drawWidth;
    canvas.height = drawHeight;

    // Clear and draw image
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    // Draw saved rects
    ctx.strokeStyle = 'red';
    ctx.lineWidth = 2;

    rects.forEach(rect => {
      const x = rect.x * canvas.width;
      const y = rect.y * canvas.height;
      const w = rect.w * canvas.width;
      const h = rect.h * canvas.height;
      ctx.strokeRect(x, y, w, h);
    });

    // Draw current rect
    if (currentRect) {
      const x = currentRect.x * canvas.width;
      const y = currentRect.y * canvas.height;
      const w = currentRect.w * canvas.width;
      const h = currentRect.h * canvas.height;
      ctx.strokeRect(x, y, w, h);
    }

  }, [image, rects, currentRect]);

  const getMousePos = (e: React.MouseEvent | React.TouchEvent) => {
    if (!canvasRef.current) return { x: 0, y: 0 };
    const rect = canvasRef.current.getBoundingClientRect();
    let clientX, clientY;
    
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = (e as React.MouseEvent).clientX;
      clientY = (e as React.MouseEvent).clientY;
    }

    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height
    };
  };

  const handleStart = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    const pos = getMousePos(e);
    setStartPos(pos);
    setIsDrawing(true);
    setCurrentRect({ x: pos.x, y: pos.y, w: 0, h: 0 });
  };

  const handleMove = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    if (!isDrawing || !startPos) return;
    const pos = getMousePos(e);
    
    setCurrentRect({
      x: Math.min(startPos.x, pos.x),
      y: Math.min(startPos.y, pos.y),
      w: Math.abs(pos.x - startPos.x),
      h: Math.abs(pos.y - startPos.y)
    });
  };

  const handleEnd = () => {
    if (!isDrawing || !currentRect) return;
    setIsDrawing(false);
    if (currentRect.w > 0.01 && currentRect.h > 0.01) {
      setRects([...rects, currentRect]);
    }
    setCurrentRect(null);
    setStartPos(null);
  };

  const handleUndo = () => {
    setRects(rects.slice(0, -1));
  };

  const [previewMaskUrl, setPreviewMaskUrl] = useState<string | null>(null);

  const generateMaskPreview = async () => {
    if (!image) return;
    
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = image.width;
    maskCanvas.height = image.height;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) return;
    
    // Fill black background
    maskCtx.fillStyle = 'black';
    maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    
    // Draw white rects
    maskCtx.fillStyle = 'white';
    rects.forEach(rect => {
      maskCtx.fillRect(
        rect.x * maskCanvas.width,
        rect.y * maskCanvas.height,
        rect.w * maskCanvas.width,
        rect.h * maskCanvas.height
      );
    });

    const dataUrl = maskCanvas.toDataURL('image/png');
    setPreviewMaskUrl(dataUrl);
  };

  const handleSave = async () => {
    if (!image) return;
    setIsSaving(true);

    try {
      // 1. Create clean image blob (original image)
      const cleanCanvas = document.createElement('canvas');
      cleanCanvas.width = image.width;
      cleanCanvas.height = image.height;
      const cleanCtx = cleanCanvas.getContext('2d');
      if (!cleanCtx) throw new Error('Could not get 2d context');
      cleanCtx.drawImage(image, 0, 0);
      
      const cleanBlob = await new Promise<Blob>((resolve, reject) => {
        cleanCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Failed to create clean blob')), 'image/png');
      });

      // 2. Create mask image blob
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = image.width;
      maskCanvas.height = image.height;
      const maskCtx = maskCanvas.getContext('2d');
      if (!maskCtx) throw new Error('Could not get 2d context');
      
      // Fill black background
      maskCtx.fillStyle = 'black';
      maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
      
      // Draw white rects
      maskCtx.fillStyle = 'white';
      rects.forEach(rect => {
        maskCtx.fillRect(
          rect.x * maskCanvas.width,
          rect.y * maskCanvas.height,
          rect.w * maskCanvas.width,
          rect.h * maskCanvas.height
        );
      });

      const maskBlob = await new Promise<Blob>((resolve, reject) => {
        maskCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Failed to create mask blob')), 'image/png');
      });

      const maskDataUrl = maskCanvas.toDataURL('image/png');

      // 3. Create transparent overlay with red rects
      const overlayCanvas = document.createElement('canvas');
      overlayCanvas.width = image.width;
      overlayCanvas.height = image.height;
      const overlayCtx = overlayCanvas.getContext('2d');
      if (overlayCtx) {
        overlayCtx.strokeStyle = 'red';
        overlayCtx.lineWidth = Math.max(2, image.width / 300); // Scale line width
        rects.forEach(rect => {
          overlayCtx.strokeRect(
            rect.x * overlayCanvas.width,
            rect.y * overlayCanvas.height,
            rect.w * overlayCanvas.width,
            rect.h * overlayCanvas.height
          );
        });
      }
      const overlayDataUrl = overlayCanvas.toDataURL('image/png');

      onSave(cleanBlob, maskBlob, rects, maskDataUrl, overlayDataUrl);
    } catch (err) {
      console.error('Error generating mask:', err);
      alert('生成蒙版失败，请重试');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 sm:p-8">
      <div className="bg-brand-cream w-full max-w-5xl h-full max-h-[90vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-white/20">
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-brand-taupe/20 bg-white/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-gold/10 flex items-center justify-center text-brand-gold">
              <MousePointer2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-serif font-bold text-brand-charcoal">蒙版预处理 (Mask Pre-processor)</h2>
              <p className="text-xs text-stone-500">在需要处理的区域绘制红色矩形框</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 rounded-full hover:bg-black/5 text-stone-400 hover:text-brand-charcoal transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Canvas Area */}
        <div className="flex-1 flex overflow-hidden">
          <div 
            ref={containerRef}
            className={`flex-1 bg-stone-100 relative overflow-hidden flex items-center justify-center ${previewMaskUrl ? 'hidden md:flex' : 'flex'} cursor-crosshair`}
            onMouseDown={handleStart}
            onMouseMove={handleMove}
            onMouseUp={handleEnd}
            onMouseLeave={handleEnd}
            onTouchStart={handleStart}
            onTouchMove={handleMove}
            onTouchEnd={handleEnd}
          >
            {!image && (
              <div className="absolute inset-0 flex items-center justify-center text-stone-400">
                加载图片中...
              </div>
            )}
            <canvas 
              ref={canvasRef} 
              className="max-w-full max-h-full shadow-md"
              style={{ touchAction: 'none' }}
            />
          </div>

          {/* Preview Area */}
          {previewMaskUrl && (
            <div className="flex-1 bg-black relative overflow-hidden flex items-center justify-center border-l border-white/10">
              <div className="absolute top-4 left-4 text-white/50 text-sm font-medium z-10">
                蒙版预览 (Mask Preview)
              </div>
              <img 
                src={previewMaskUrl} 
                alt="Mask Preview" 
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="p-4 sm:p-6 bg-white border-t border-brand-taupe/20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button 
              onClick={handleUndo}
              disabled={rects.length === 0}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-brand-taupe text-stone-600 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
            >
              <Undo2 className="w-4 h-4" />
              撤销上一步
            </button>
            <span className="text-xs text-stone-400">
              已绘制 {rects.length} 个区域
            </span>
          </div>
          
          <div className="flex gap-3">
            <button 
              onClick={() => {
                if (previewMaskUrl) {
                  setPreviewMaskUrl(null);
                } else {
                  generateMaskPreview();
                }
              }}
              disabled={rects.length === 0}
              className="px-6 py-2.5 rounded-xl text-brand-charcoal border border-brand-charcoal hover:bg-stone-50 transition-colors text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {previewMaskUrl ? '关闭预览' : '预览蒙版'}
            </button>
            <button 
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl text-stone-500 hover:bg-stone-100 transition-colors text-sm font-bold"
            >
              取消
            </button>
            <button 
              onClick={handleSave}
              disabled={isSaving || !image}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-charcoal text-white hover:bg-black transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed text-sm font-bold"
            >
              {isSaving ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isSaving ? '处理中...' : '保存并生成蒙版'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
