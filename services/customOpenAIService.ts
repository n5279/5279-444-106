const readLocalSetting = (primaryKey: string, fallbackKey?: string) => {
  const primary = localStorage.getItem(primaryKey);
  if (primary) return primary;
  const shared = localStorage.getItem('THIRD_PARTY_API_KEY');
  const sharedBaseUrl = localStorage.getItem('THIRD_PARTY_BASE_URL');
  if (primaryKey.toLowerCase().includes('api_key') && shared) return shared;
  if (primaryKey.toLowerCase().includes('base_url') && sharedBaseUrl) return sharedBaseUrl;
  return fallbackKey ? localStorage.getItem(fallbackKey) : null;
};

const normalizeBaseUrl = (baseUrl?: string | null) => {
  if (!baseUrl) return 'https://api.openai.com/v1';
  return baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/responses$/i, '')
    .replace(/\/images\/generations$/i, '')
    .replace(/\/images\/edits$/i, '');
};

const getCustomOpenAISettings = () => {
  const envKey =
    process.env.GPT_API_KEY ||
    process.env.CUSTOM_API_KEY ||
    (import.meta as any).env?.VITE_GPT_API_KEY ||
    (import.meta as any).env?.VITE_CUSTOM_API_KEY;
  const localKey = readLocalSetting('GPT_API_KEY', 'CUSTOM_API_KEY');
  const apiKey = localKey || envKey;
  const localBaseUrl = readLocalSetting('GPT_API_BASE_URL', 'CUSTOM_API_BASE_URL');
  const baseURL = normalizeBaseUrl(localBaseUrl || 'https://api.openai.com/v1');

  if (!apiKey) {
    console.warn("未找到 GPT API Key。请在设置中配置。");
  }

  return { apiKey: apiKey || '', baseURL };
};

const parseProviderError = async (response: Response, fallback: string) => {
  const text = await response.text();
  try {
    const data = text ? JSON.parse(text) : null;
    const message = data?.error?.message || data?.error || data?.message || text || fallback;
    const code = data?.error?.code || data?.code;
    return `${message}${code ? `（代码 ${code}）` : ''}`;
  } catch {
    return text || fallback;
  }
};

const fetchJson = async (path: string, body: Record<string, unknown>) => {
  const { apiKey, baseURL } = getCustomOpenAISettings();
  if (!apiKey) throw new Error('Missing GPT API key');

  const response = await fetch(`${baseURL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const details = await parseProviderError(response, `Custom API request failed with status ${response.status}`);
    throw new Error(`Custom API request failed with status ${response.status}: ${details}`);
  }

  return response.json();
};

const base64ToBlob = (base64: string, mimeType: string) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
};

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const fetchImageAsBase64 = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch generated image URL: ${response.status}`);
  return blobToBase64(await response.blob());
};

const extractTextContent = (content: any): string => {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item?.type === 'text' && typeof item.text === 'string') return item.text;
        if (typeof item?.content === 'string') return item.content;
        return '';
      })
      .join('\n')
      .trim();
  }
  return '';
};

const extractGeneratedImageBase64 = async (responseText: string) => {
  const base64Match = responseText.match(/data:image\/[^;]+;base64,([a-zA-Z0-9+/=]+)/);
  if (base64Match?.[1]) return base64Match[1];
  const markdownUrlMatch = responseText.match(/!\[.*?\]\((https?:\/\/[^\)]+)\)/);
  if (markdownUrlMatch?.[1]) return fetchImageAsBase64(markdownUrlMatch[1]);
  const rawUrlMatch = responseText.match(/https?:\/\/\S+/);
  if (rawUrlMatch?.[0]) return fetchImageAsBase64(rawUrlMatch[0]);
  const trimmed = responseText.trim();
  if (/^[a-zA-Z0-9+/=]+$/.test(trimmed) && trimmed.length > 100) return trimmed;
  throw new Error(`Could not extract image from provider response: ${trimmed.substring(0, 120)}...`);
};

const isOpenAIImageGenerationModel = (model?: string | null) => /(^|\/)gpt-image/i.test(model || '');

export const generateTextWithCustomOpenAI = async (
  prompt: string,
  images: string[] = [],
  model: string = 'gpt-5'
) => {
  const userContent =
    images.length > 0
      ? [
          { type: 'text', text: prompt },
          ...images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${img}` },
          })),
        ]
      : prompt;

  const data = await fetchJson('/chat/completions', {
    model,
    messages: [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: userContent },
    ],
    stream: false,
  });

  return extractTextContent(data?.choices?.[0]?.message?.content);
};

export const generateImageWithCustomOpenAI = async (
  prompt: string,
  model: string = 'gpt-image-1',
  size: string = '1024x1024',
  images: { mimeType: string; data: string }[] = []
) => {
  const { apiKey, baseURL } = getCustomOpenAISettings();
  if (!apiKey) throw new Error('Missing GPT API key');

  if (isOpenAIImageGenerationModel(model) && images.length > 0) {
    const formData = new FormData();
    formData.append('model', model);
    formData.append('prompt', prompt);
    formData.append('size', size);
    images.forEach((image, index) => {
      const ext = image.mimeType.includes('png') ? 'png' : image.mimeType.includes('webp') ? 'webp' : 'jpg';
      formData.append('image', base64ToBlob(image.data, image.mimeType), `reference-${index + 1}.${ext}`);
    });

    const response = await fetch(`${baseURL}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
    });

    if (!response.ok) {
      const details = await parseProviderError(response, `Custom API image edit failed with status ${response.status}`);
      throw new Error(`Custom API image edit failed with status ${response.status}: ${details}`);
    }

    const data = await response.json();
    return data?.data?.[0]?.b64_json || (data?.data?.[0]?.url ? await fetchImageAsBase64(data.data[0].url) : null);
  }

  if (!isOpenAIImageGenerationModel(model) && images.length > 0) {
    const content: any[] = [{ type: 'text', text: prompt }];
    images.forEach((image) => {
      content.push({ type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } });
    });
    const data = await fetchJson('/chat/completions', {
      model,
      messages: [{ role: 'user', content }],
    });
    return extractGeneratedImageBase64(extractTextContent(data?.choices?.[0]?.message?.content));
  }

  const data = await fetchJson('/images/generations', { model, prompt, size });
  return data?.data?.[0]?.b64_json || (data?.data?.[0]?.url ? await fetchImageAsBase64(data.data[0].url) : null);
};
