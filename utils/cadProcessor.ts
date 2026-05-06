export const processCADImage = async (
  base64Image: string,
  dimensions: { width: number; depth: number; height: number },
  mode: 'lineart' | 'photography' = 'lineart'
): Promise<{ imageUrl: string; warnings: string[] }> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ imageUrl: base64Image, warnings: ['Canvas not supported'] });
        return;
      }

      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      const warnings: string[] = [];

      // 1. Split into 2x3 grid
      const cellW = img.width / 3;
      const cellH = img.height / 2;

      // Assuming standard layout:
      // Top: Left Side, Front, Right Side
      // Bottom: Left 45, Back, Right 45

      // 2. Enforce Back View Mirroring (Bottom Center = mirror of Top Center)
      // We will copy the Front View (Top Center), mirror it horizontally, and paste it to Back View (Bottom Center)
      const frontViewCanvas = document.createElement('canvas');
      frontViewCanvas.width = cellW;
      frontViewCanvas.height = cellH;
      const frontCtx = frontViewCanvas.getContext('2d');
      if (frontCtx) {
        frontCtx.drawImage(canvas, cellW, 0, cellW, cellH, 0, 0, cellW, cellH);
        
        // Clear bottom center
        ctx.clearRect(cellW, cellH, cellW, cellH);
        // Fill white background
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(cellW, cellH, cellW, cellH);
        
        // Draw mirrored front view
        ctx.save();
        ctx.translate(cellW + cellW, cellH);
        ctx.scale(-1, 1);
        ctx.drawImage(frontViewCanvas, 0, 0);
        ctx.restore();
        
        warnings.push('Enforced Back View mirroring from Front View.');
      }

      // 3. Geometric Scaling Check (Front View)
      // K_w = 7.92 mm/px
      const expectedPixelWidth = dimensions.width / 7.92;
      
      // Basic bounding box detection for Front View (Top Center)
      const imageData = ctx.getImageData(cellW, 0, cellW, cellH);
      const data = imageData.data;
      let minX = cellW, maxX = 0;
      let minY = cellH, maxY = 0;
      
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          const idx = (y * cellW + x) * 4;
          // Check if pixel is dark (line art)
          if (data[idx] < 200 && data[idx+1] < 200 && data[idx+2] < 200) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      
      const actualPixelWidth = maxX - minX;
      let k_front = 7.92;
      
      if (actualPixelWidth > 0) {
        k_front = dimensions.width / actualPixelWidth;
        const deviation = Math.abs(actualPixelWidth - expectedPixelWidth) / expectedPixelWidth;
        if (deviation > 0.05) {
            warnings.push(`Scale deviation detected: ${Math.round(deviation * 100)}%. Expected ${Math.round(expectedPixelWidth)}px, got ${actualPixelWidth}px.`);
        }
      }

      // 4. Draw Dimensions (Dynamic Anchor Algorithm)
      // Draw Width on Front View (Top Center)
      ctx.fillStyle = '#000000';
      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      
      // Front View Width
      if (maxX > minX) {
        const centerX = cellW + minX + (maxX - minX) / 2;
        const topY = minY > 50 ? minY - 20 : 30; // 50px offset
        ctx.fillText(`${dimensions.width} mm`, centerX, topY);
        
        // Draw line
        ctx.beginPath();
        ctx.moveTo(cellW + minX, topY + 5);
        ctx.lineTo(cellW + maxX, topY + 5);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Draw Depth on Left Side View (Top Left)
      // We assume Left Side View is at (0, 0) to (cellW, cellH)
      const leftImageData = ctx.getImageData(0, 0, cellW, cellH);
      const lData = leftImageData.data;
      let lMinX = cellW, lMaxX = 0;
      let lMinY = cellH, lMaxY = 0;
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          const idx = (y * cellW + x) * 4;
          if (lData[idx] < 200 && lData[idx+1] < 200 && lData[idx+2] < 200) {
            if (x < lMinX) lMinX = x;
            if (x > lMaxX) lMaxX = x;
            if (y < lMinY) lMinY = y;
            if (y > lMaxY) lMaxY = y;
          }
        }
      }
      
      const actualLeftWidth = lMaxX - lMinX;
      
      if (actualLeftWidth > 0) {
        const k_side = dimensions.depth / actualLeftWidth;
        const deviation = Math.abs(k_front - k_side) / k_front;
        const threshold = mode === 'photography' ? 0.08 : 0.05;
        
        if (deviation > threshold) {
          // Stretch Left Side View horizontally
          const stretchFactor = k_side / k_front;
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = cellW;
          tempCanvas.height = cellH;
          const tempCtx = tempCanvas.getContext('2d');
          if (tempCtx) {
              tempCtx.drawImage(canvas, 0, 0, cellW, cellH, 0, 0, cellW, cellH);
              ctx.clearRect(0, 0, cellW, cellH);
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, cellW, cellH);
              
              const newWidth = actualLeftWidth * stretchFactor;
              const newMinX = lMinX - (newWidth - actualLeftWidth) / 2;
              
              ctx.save();
              ctx.beginPath();
              ctx.rect(0, 0, cellW, cellH);
              ctx.clip();
              ctx.drawImage(tempCanvas, lMinX, 0, actualLeftWidth, cellH, newMinX, 0, newWidth, cellH);
              ctx.restore();
              
              warnings.push(`FAILED: 比例偏差 ${(deviation * 100).toFixed(2)}%, 建议拉伸侧视图画布。Stretched Left Side View by ${stretchFactor.toFixed(2)}x to match depth.`);
              
              // Update bounds for dimension drawing
              lMinX = newMinX;
              lMaxX = newMinX + newWidth;
          }
        } else {
          warnings.push(`PASSED: 比例符合专利标准 (Left Side).`);
        }
      }

      if (lMaxX > lMinX) {
        const lCenterX = lMinX + (lMaxX - lMinX) / 2;
        const lTopY = lMinY > 50 ? lMinY - 20 : 30;
        ctx.fillText(`${dimensions.depth} mm`, lCenterX, lTopY);
        ctx.beginPath();
        ctx.moveTo(lMinX, lTopY + 5);
        ctx.lineTo(lMaxX, lTopY + 5);
        ctx.stroke();
      }

      // Draw Height on Right Side View (Top Right)
      // We assume Right Side View is at (cellW*2, 0) to (cellW*3, cellH)
      const rightImageData = ctx.getImageData(cellW*2, 0, cellW, cellH);
      const rData = rightImageData.data;
      let rMinX = cellW, rMaxX = 0;
      let rMinY = cellH, rMaxY = 0;
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          const idx = (y * cellW + x) * 4;
          if (rData[idx] < 200 && rData[idx+1] < 200 && rData[idx+2] < 200) {
            if (x < rMinX) rMinX = x;
            if (x > rMaxX) rMaxX = x;
            if (y < rMinY) rMinY = y;
            if (y > rMaxY) rMaxY = y;
          }
        }
      }
      
      const actualRightWidth = rMaxX - rMinX;
      
      if (actualRightWidth > 0) {
        const k_side = dimensions.depth / actualRightWidth;
        const deviation = Math.abs(k_front - k_side) / k_front;
        const threshold = mode === 'photography' ? 0.08 : 0.05;
        
        if (deviation > threshold) {
          // Stretch Right Side View horizontally
          const stretchFactor = k_side / k_front;
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = cellW;
          tempCanvas.height = cellH;
          const tempCtx = tempCanvas.getContext('2d');
          if (tempCtx) {
              tempCtx.drawImage(canvas, cellW*2, 0, cellW, cellH, 0, 0, cellW, cellH);
              ctx.clearRect(cellW*2, 0, cellW, cellH);
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(cellW*2, 0, cellW, cellH);
              
              const newWidth = actualRightWidth * stretchFactor;
              const newMinX = rMinX - (newWidth - actualRightWidth) / 2;
              
              ctx.save();
              ctx.beginPath();
              ctx.rect(cellW*2, 0, cellW, cellH);
              ctx.clip();
              ctx.drawImage(tempCanvas, rMinX, 0, actualRightWidth, cellH, cellW*2 + newMinX, 0, newWidth, cellH);
              ctx.restore();
              
              warnings.push(`FAILED: 比例偏差 ${(deviation * 100).toFixed(2)}%, 建议拉伸侧视图画布。Stretched Right Side View by ${stretchFactor.toFixed(2)}x to match depth.`);
              
              // Update bounds for dimension drawing
              rMinX = newMinX;
              rMaxX = newMinX + newWidth;
          }
        } else {
          warnings.push(`PASSED: 比例符合专利标准 (Right Side).`);
        }
      }

      if (rMaxY > rMinY) {
        const rCenterY = rMinY + (rMaxY - rMinY) / 2;
        const rRightX = rMaxX < cellW - 50 ? cellW*2 + rMaxX + 20 : cellW*3 - 30;
        
        ctx.save();
        ctx.translate(rRightX, rCenterY);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(`${dimensions.height} mm`, 0, 0);
        ctx.restore();
        
        ctx.beginPath();
        ctx.moveTo(rRightX - 5, rMinY);
        ctx.lineTo(rRightX - 5, rMaxY);
        ctx.stroke();
      }

      resolve({
        imageUrl: canvas.toDataURL('image/jpeg', 0.95),
        warnings
      });
    };
    img.onerror = () => resolve({ imageUrl: base64Image, warnings: ['Image load failed'] });
    img.src = base64Image;
  });
};
