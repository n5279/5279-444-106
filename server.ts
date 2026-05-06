import express from 'express';
import { createServer as createViteServer } from 'vite';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';
import multer from 'multer';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';

// Initialize Supabase client
// Note: In a real app, these should be in .env
const supabaseUrl = process.env.SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_KEY || 'placeholder-key';
const supabase = createClient(supabaseUrl, supabaseKey);

const upload = multer({ storage: multer.memoryStorage() });

const getErrorStatus = (error: any) => error?.status || error?.statusCode || error?.response?.status || 500;

const getProviderErrorPayload = (error: any) =>
  error?.error ||
  error?.response?.data ||
  error?.body ||
  error?.cause ||
  null;

const toSerializableError = (error: any) => ({
  message: error?.message || String(error),
  status: getErrorStatus(error),
  code: error?.code || error?.error?.code || error?.response?.data?.error?.code || null,
  type: error?.type || error?.error?.type || error?.response?.data?.error?.type || null,
  providerError: getProviderErrorPayload(error),
});

const formatUpstreamError = (prefix: string, error: any) => {
  const info = toSerializableError(error);
  return `${prefix}: upstream status ${info.status}${info.code ? `, code ${info.code}` : ''}. ${info.message}`;
};

const normalizeGeminiBaseUrl = (baseUrl?: string | null) => {
  if (!baseUrl) return undefined;
  return baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(v1|v1beta|v1alpha)$/i, '');
};

const normalizeGeminiModelName = (model?: string | null) => {
  if (!model) return '';
  return model
    .trim()
    .replace(/^models\//i, '')
    .replace(/^\/+/, '');
};

const buildGeminiModelCandidates = (model?: string | null) => {
  const normalized = normalizeGeminiModelName(model);
  if (!normalized) return [];

  const candidates = new Set<string>([normalized]);
  if (normalized.startsWith('google/')) {
    candidates.add(normalized.replace(/^google\//i, ''));
  } else if (normalized.startsWith('gemini-')) {
    candidates.add(`google/${normalized}`);
  }

  return Array.from(candidates);
};

const normalizeGeminiContents = (contents: unknown) => {
  if (typeof contents === 'string') {
    return [{ role: 'user', parts: [{ text: contents }] }];
  }

  if (Array.isArray(contents)) {
    return contents.map((item: any) => {
      if (item?.role === 'user' || item?.role === 'model') return item;
      return { ...item, role: 'user' };
    });
  }

  if (contents && typeof contents === 'object' && 'parts' in (contents as any)) {
    return [{ role: 'user', ...(contents as any) }];
  }

  return [{ role: 'user', parts: [{ text: String(contents ?? '') }] }];
};

const normalizeOpenAIBaseUrl = (baseUrl?: string | null) => {
  if (!baseUrl) return undefined;
  return baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/responses$/i, '')
    .replace(/\/images\/generations$/i, '')
    .replace(/\/images\/edits$/i, '');
};

const normalizeOpenAIModelName = (model?: string | null) => {
  if (!model) return '';
  return model
    .trim()
    .replace(/^models\//i, '')
    .replace(/^\/+/, '');
};

const normalizeOpenAIImageModelName = (model?: string | null) => {
  const normalized = normalizeOpenAIModelName(model);
  return normalized || 'gpt-image-1';
};

const isOpenAIImageGenerationModel = (model?: string | null) =>
  /(^|\/)gpt-image/i.test(model || '');

const createGeminiProxyClient = (settings: { apiKey?: string; baseUrl?: string; apiVersion?: string }) => {
  if (!settings.apiKey) {
    throw new Error('Gemini API Key is required');
  }

  const normalizedBaseUrl = normalizeGeminiBaseUrl(settings.baseUrl);
  const apiVersion = settings.apiVersion || 'v1beta';
  const options: any = {
    apiKey: settings.apiKey,
    apiVersion,
  };

  if (normalizedBaseUrl || apiVersion) {
    options.httpOptions = {};
    if (normalizedBaseUrl) {
      options.httpOptions.baseUrl = normalizedBaseUrl;
    }
    if (apiVersion) {
      options.httpOptions.apiVersion = apiVersion;
    }
  }

  return new GoogleGenAI(options);
};

const generateGeminiWithModelFallback = async (
  ai: GoogleGenAI,
  request: { model: string; contents: unknown; config?: unknown }
) => {
  const candidates = buildGeminiModelCandidates(request.model);
  const normalizedContents = normalizeGeminiContents(request.contents);
  let lastError: any = null;

  for (const candidate of candidates) {
    try {
      return await ai.models.generateContent({
        ...request,
        model: candidate,
        contents: normalizedContents,
      } as any);
    } catch (error: any) {
      lastError = error;
      const message = String(error?.message || '').toLowerCase();
      const isUnsupportedModel = error?.status === 404 || message.includes('unsupported model') || message.includes('not found');
      if (!isUnsupportedModel) {
        throw error;
      }
    }
  }

  throw lastError || new Error('Gemini proxy request failed');
};

const createOpenAIProxyClient = (settings: { apiKey?: string; baseUrl?: string }) => {
  if (!settings.apiKey) {
    throw new Error('GPT API Key is required');
  }

  return new OpenAI({
    apiKey: settings.apiKey,
    baseURL: normalizeOpenAIBaseUrl(settings.baseUrl) || 'https://api.openai.com/v1',
  });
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

const fetchImageAsBase64 = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch generated image URL: ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer).toString('base64');
};

const extractGeneratedImageBase64 = async (responseText: string) => {
  const base64Match = responseText.match(/data:image\/[^;]+;base64,([a-zA-Z0-9+/=]+)/);
  if (base64Match?.[1]) return base64Match[1];

  const markdownUrlMatch = responseText.match(/!\[.*?\]\((https?:\/\/[^\)]+)\)/);
  if (markdownUrlMatch?.[1]) {
    return fetchImageAsBase64(markdownUrlMatch[1]);
  }

  const rawUrlMatch = responseText.match(/https?:\/\/\S+/);
  if (rawUrlMatch?.[0]) {
    return fetchImageAsBase64(rawUrlMatch[0]);
  }

  const trimmed = responseText.trim();
  if (/^[a-zA-Z0-9+/=]+$/.test(trimmed) && trimmed.length > 100) {
    return trimmed;
  }

  throw new Error(`Could not extract image from provider response: ${trimmed.substring(0, 120)}...`);
};

const extensionFromMimeType = (mimeType: string) => {
  if (/png/i.test(mimeType)) return 'png';
  if (/webp/i.test(mimeType)) return 'webp';
  if (/gif/i.test(mimeType)) return 'gif';
  return 'jpg';
};

const callOpenAIImageEdits = async ({
  settings,
  model,
  prompt,
  size,
  images,
}: {
  settings: { apiKey?: string; baseURL?: string; baseUrl?: string };
  model: string;
  prompt: string;
  size?: string;
  images: { mimeType: string; data: string }[];
}) => {
  const baseUrl = normalizeOpenAIBaseUrl(settings.baseURL || settings.baseUrl) || 'https://api.openai.com/v1';
  const formData = new FormData();
  formData.append('model', model);
  formData.append('prompt', prompt);
  if (size) {
    formData.append('size', size);
  }

  images.forEach((image, index) => {
    const bytes = Buffer.from(image.data, 'base64');
    const file = new File([bytes], `reference-${index + 1}.${extensionFromMimeType(image.mimeType)}`, {
      type: image.mimeType,
    });
    formData.append('image', file);
  });

  const response = await fetch(`${baseUrl}/images/edits`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: formData,
  });

  const responseText = await response.text();
  let responseJson: any = null;
  try {
    responseJson = responseText ? JSON.parse(responseText) : null;
  } catch {
    // Keep raw text fallback below.
  }

  if (!response.ok) {
    const upstreamMessage =
      responseJson?.error?.message ||
      responseJson?.error ||
      responseText ||
      `OpenAI-compatible image edit failed with status ${response.status}`;
    const error: any = new Error(upstreamMessage);
    error.status = response.status;
    throw error;
  }

  const imageData = responseJson?.data?.[0];
  const b64_json = imageData?.b64_json || (imageData?.url ? await fetchImageAsBase64(imageData.url) : null);
  if (!b64_json) {
    throw new Error('No image data returned from provider.');
  }

  return { b64_json, raw: responseJson };
};

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  app.post('/api/openai/chat-completions', async (req, res) => {
    try {
      const { settings, request } = req.body as {
        settings?: { apiKey?: string; baseURL?: string; baseUrl?: string };
        request?: { model?: string; messages?: unknown[]; stream?: boolean };
      };

      if (!settings?.apiKey) {
        return res.status(400).json({ error: 'Missing GPT API key' });
      }
      if (!request?.model) {
        return res.status(400).json({ error: 'Missing GPT model' });
      }

      const openai = createOpenAIProxyClient({
        apiKey: settings.apiKey,
        baseUrl: settings.baseURL || settings.baseUrl,
      });
      const model = normalizeOpenAIModelName(request.model);
      const completion = await openai.chat.completions.create({
        ...(request as any),
        model,
      });
      const content = extractTextContent(completion.choices?.[0]?.message?.content);

      return res.json({
        content,
        raw: completion,
        model,
      });
    } catch (error: any) {
      console.error('OpenAI proxy chat completion error:', error);
      const status = getErrorStatus(error);
      const message =
        status === 404
          ? 'OpenAI-compatible text endpoint returned 404. Please make sure Base URL is the root path (for example ending at /v1), not /images/generations or /images/edits.'
          : formatUpstreamError('OpenAI proxy chat completion failed', error);
      return res.status(status).json({
        error: message,
        upstream: toSerializableError(error),
        details: error?.stack || null,
      });
    }
  });

  app.post('/api/openai/generate-image', async (req, res) => {
    let requestedModel = '';
    let resolvedModel = '';
    try {
      const { settings, request } = req.body as {
        settings?: { apiKey?: string; baseURL?: string; baseUrl?: string };
        request?: {
          model?: string;
          prompt?: string;
          size?: string;
          images?: { mimeType: string; data: string }[];
        };
      };

      if (!settings?.apiKey) {
        return res.status(400).json({ error: 'Missing GPT API key' });
      }
      if (!request?.model) {
        return res.status(400).json({ error: 'Missing GPT image model' });
      }

      const openai = createOpenAIProxyClient({
        apiKey: settings.apiKey,
        baseUrl: settings.baseURL || settings.baseUrl,
      });

      requestedModel = request.model || '';
      const model = normalizeOpenAIImageModelName(requestedModel);
      resolvedModel = model;
      const prompt = request.prompt || '';
      const images = request.images || [];
      const isImageGenerationModel = isOpenAIImageGenerationModel(model);

      if (!isImageGenerationModel && (model.includes('gemini') || model.includes('flash-image') || images.length > 0)) {
        const content: any[] = [{ type: 'text', text: prompt }];
        for (const image of images) {
          content.push({
            type: 'image_url',
            image_url: {
              url: `data:${image.mimeType};base64,${image.data}`,
            },
          });
        }

        const completion = await openai.chat.completions.create({
          model,
          messages: [
            {
              role: 'user',
              content,
            },
          ],
        } as any);

        const responseText = extractTextContent(completion.choices?.[0]?.message?.content);
        const b64_json = await extractGeneratedImageBase64(responseText);

        return res.json({ b64_json, raw: completion });
      }

      if (isImageGenerationModel && images.length > 0) {
        const editedImage = await callOpenAIImageEdits({
          settings: settings!,
          model,
          prompt,
          size: request.size || '1024x1024',
          images,
        });

        return res.json(editedImage);
      }

      const imageResponse = await openai.images.generate({
        model,
        prompt,
        size: (request.size || '1024x1024') as any,
      } as any);

      const imageData = imageResponse.data?.[0];
      const b64_json = imageData?.b64_json || (imageData?.url ? await fetchImageAsBase64(imageData.url) : null);
      if (!b64_json) {
        throw new Error('No image data returned from provider.');
      }

      return res.json({ b64_json, raw: imageResponse });
    } catch (error: any) {
      console.error('OpenAI proxy image generation error:', {
        requestedModel,
        resolvedModel,
        error,
      });
      const status = getErrorStatus(error);
      return res.status(status).json({
        error: formatUpstreamError('OpenAI proxy image generation failed', error),
        requestedModel,
        resolvedModel,
        upstream: toSerializableError(error),
        details: error?.stack || null,
      });
    }
  });

  app.post('/api/gemini/generate-content', async (req, res) => {
    try {
      const { settings, request } = req.body as {
        settings?: { apiKey?: string; baseUrl?: string; apiVersion?: string };
        request?: { model: string; contents: unknown; config?: unknown };
      };

      if (!settings?.apiKey) {
        return res.status(400).json({ error: 'Missing Gemini API key' });
      }
      if (!request?.model) {
        return res.status(400).json({ error: 'Missing Gemini model' });
      }

      const ai = createGeminiProxyClient(settings);
      const response = await generateGeminiWithModelFallback(ai, request);

      return res.json({
        text: response.text ?? null,
        candidates: response.candidates ?? [],
        usageMetadata: (response as any).usageMetadata ?? null,
      });
    } catch (error: any) {
      console.error('Gemini proxy generateContent error:', error);
      const status = getErrorStatus(error);
      return res.status(status).json({
        error: formatUpstreamError('Gemini proxy request failed', error),
        upstream: toSerializableError(error),
        details: error?.stack || null,
      });
    }
  });

  // API Route for uploading mask and clean image
  app.post('/api/pre_process/mask', upload.fields([{ name: 'clean_image', maxCount: 1 }, { name: 'mask_image', maxCount: 1 }]), async (req, res) => {
    try {
      const files = req.files as { [fieldname: string]: Express.Multer.File[] };
      const cleanImageFile = files['clean_image']?.[0];
      const maskImageFile = files['mask_image']?.[0];

      if (!cleanImageFile || !maskImageFile) {
        return res.status(400).json({ error: 'Missing clean_image or mask_image' });
      }

      const timestamp = Date.now();
      const cleanImagePath = `assets/clean_${timestamp}.png`;
      const maskImagePath = `masks/mask_${timestamp}.png`;

      // 1. Upload clean image to Supabase Storage
      const { data: cleanData, error: cleanError } = await supabase.storage
        .from('assets')
        .upload(cleanImagePath, cleanImageFile.buffer, {
          contentType: cleanImageFile.mimetype,
        });

      if (cleanError) throw cleanError;

      // 2. Upload mask image to Supabase Storage
      const { data: maskData, error: maskError } = await supabase.storage
        .from('masks')
        .upload(maskImagePath, maskImageFile.buffer, {
          contentType: maskImageFile.mimetype,
        });

      if (maskError) throw maskError;

      // Get public URLs
      const cleanImageUrl = supabase.storage.from('assets').getPublicUrl(cleanImagePath).data.publicUrl;
      const maskImageUrl = supabase.storage.from('masks').getPublicUrl(maskImagePath).data.publicUrl;

      // 3. Insert into pre_process_logs table
      const { data: logData, error: logError } = await supabase
        .from('pre_process_logs')
        .insert([
          {
            plugin_id: 'mhyf_mask_tool_v1',
            clean_image_url: cleanImageUrl,
            mask_image_url: maskImageUrl,
            created_at: new Date().toISOString()
          }
        ])
        .select();

      if (logError) throw logError;

      res.json({
        success: true,
        data: {
          clean_image_url: cleanImageUrl,
          mask_image_url: maskImageUrl,
          log: logData[0]
        }
      });
    } catch (error: any) {
      console.error('Error in mask pre-processing:', error);
      res.status(500).json({ error: error.message || 'Internal server error' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
