import { GoogleGenAI } from '@google/genai';
import { cfg } from './config';

let client: GoogleGenAI | null = null;
const ai = () => (client ??= new GoogleGenAI({ apiKey: cfg.geminiKey() }));

export interface ImagePart { mime: string; data: Buffer }
const toParts = (text: string, images: ImagePart[]) => [
  ...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data.toString('base64') } })),
  { text },
];

/** Ask the vision model for strict JSON. Throws if the reply is not parseable JSON. */
export async function askJson(prompt: string, images: ImagePart[]): Promise<unknown> {
  const res = await ai().models.generateContent({
    model: cfg.visionModel(),
    contents: [{ role: 'user', parts: toParts(prompt, images) }],
    config: { responseMimeType: 'application/json', temperature: 0.1 },
  });
  const text = (res.text ?? '').trim().replace(/^```json|```$/g, '');
  return JSON.parse(text);
}

/** Image-to-image edit with reference photos. Returns the first image part or throws. */
export async function editImage(prompt: string, images: ImagePart[], aspectRatio?: string): Promise<Buffer> {
  const res = await ai().models.generateContent({
    model: cfg.imageModel(),
    contents: [{ role: 'user', parts: toParts(prompt, images) }],
    config: { responseModalities: ['IMAGE'], temperature: 0.4, ...(aspectRatio ? { imageConfig: { aspectRatio } } : {}) },
  });
  for (const p of res.candidates?.[0]?.content?.parts ?? []) {
    if (p.inlineData?.data) return Buffer.from(p.inlineData.data, 'base64');
  }
  throw new Error('image model returned no image (possibly safety-filtered)');
}
