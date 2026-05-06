export type NamingPreset = 'standard' | 'detailed' | 'custom';

export const generateImageFileName = (
  preset: NamingPreset,
  customPrefix: string,
  modelName: string,
  size: string
) => {
  const now = new Date();
  const timestamp = now.getFullYear().toString().slice(-2) + 
                    (now.getMonth() + 1).toString().padStart(2, '0') + 
                    now.getDate().toString().padStart(2, '0') + "_" + 
                    now.getHours().toString().padStart(2, '0') + 
                    now.getMinutes().toString().padStart(2, '0');
  
  // 映射模型别名
  const modelAlias = modelName.includes('pro') ? 'PRO' : 
                     modelName.includes('lite') ? 'LITE' : 'STD';
  
  if (preset === 'standard') {
    return `MW_${timestamp}.png`;
  } else if (preset === 'detailed') {
    return `MW_${modelAlias}_${size}_${timestamp}.png`;
  } else {
    // custom
    let prefix = customPrefix.trim() || 'MW';
    if (prefix.endsWith('_')) {
        prefix = prefix.slice(0, -1);
    }
    return `${prefix}_${timestamp}.png`;
  }
};
