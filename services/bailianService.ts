import OpenAI from 'openai';

/**
 * 初始化阿里云百炼的 OpenAI 兼容客户端
 * 
 * 阿里云百炼的 OpenAI 兼容接口 Base URL 为：https://dashscope.aliyuncs.com/compatible-mode/v1
 */
export const getBailianClient = () => {
  // 在前端使用时，确保环境变量已注入，或者通过后端代理调用以保护 API Key
  const envKey = process.env.BAILIAN_API_KEY || (import.meta as any).env?.VITE_BAILIAN_API_KEY;
  const localKey = localStorage.getItem('BAILIAN_API_KEY');
  const apiKey = localKey || envKey;
  
  if (!apiKey) {
    console.warn("未找到百炼 API Key。请在设置中配置。");
  }

  return new OpenAI({
    apiKey: apiKey || 'your-bailian-api-key',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    dangerouslyAllowBrowser: true // 如果在纯前端环境调用需要开启此选项
  });
};

/**
 * 调用百炼大模型生成文本示例
 * @param prompt 用户提示词
 * @param model 模型名称，如 qwen-plus, qwen-max 等
 */
export const generateTextWithBailian = async (
  prompt: string, 
  images: string[] = [], 
  model: string = 'qwen-plus'
) => {
  const openai = getBailianClient();
  
  // 如果有图片，自动切换到视觉模型
  const finalModel = images.length > 0 && !model.includes('vl') ? 'qwen-vl-plus' : model;
  
  try {
    let userContent: any = prompt;
    
    if (images.length > 0) {
      userContent = [
        { type: 'text', text: prompt },
        ...images.map(img => ({
          type: 'image_url',
          image_url: { url: `data:image/jpeg;base64,${img}` }
        }))
      ];
    }

    const completion = await openai.chat.completions.create({
      model: finalModel,
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: userContent }
      ],
    });

    return completion.choices[0].message.content;
  } catch (error) {
    console.error("百炼 API 调用失败:", error);
    throw error;
  }
};

/**
 * 调用百炼大模型生成图像
 * @param prompt 图像提示词
 * @param model 模型名称，默认为 wanx-v1
 * @param size 图像尺寸
 */
export const generateImageWithBailian = async (
  prompt: string,
  model: string = 'wanx-v1',
  size: string = '1024x1024'
) => {
  const envKey = process.env.BAILIAN_API_KEY || (import.meta as any).env?.VITE_BAILIAN_API_KEY;
  const localKey = localStorage.getItem('BAILIAN_API_KEY');
  const apiKey = localKey || envKey;

  try {
    const response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model,
        prompt: prompt,
        n: 1,
        size: size,
        response_format: 'b64_json'
      })
    });

    if (!response.ok) {
      const errorData = await response.text();
      throw new Error(`Bailian API Error: ${response.status} ${errorData}`);
    }

    const data = await response.json();
    
    if (data.data && data.data[0] && data.data[0].b64_json) {
        return data.data[0].b64_json;
    } else if (data.data && data.data[0] && data.data[0].url) {
        // Fallback to fetching the URL if b64_json is ignored by the API
        const imageUrl = data.data[0].url;
        const imageResponse = await fetch(imageUrl);
        const imageBlob = await imageResponse.blob();
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64data = reader.result as string;
            resolve(base64data.split(',')[1]);
          };
          reader.onerror = reject;
          reader.readAsDataURL(imageBlob);
        });
    }
    
    throw new Error("No image data in response");
  } catch (error) {
    console.error("百炼 API 图像生成失败:", error);
    throw error;
  }
};
