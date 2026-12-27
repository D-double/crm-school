import { Injectable } from '@nestjs/common';
import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';

/** Сколько не пробовать первой модель после сбоя и после лимита запросов (он у Google поминутный). */
const REST_MS = 5 * 60_000;
const QUOTA_REST_MS = 60_000;

/** Единственное место, где API обращается к Gemini. В тестах подменяется. */
@Injectable()
export class GeminiService {
  private client?: GoogleGenAI;
  private readonly restUntil = new Map<string, number>();

  get configured(): boolean {
    return !!process.env.GEMINI_API_KEY;
  }

  /** Модели по порядку: следующая нужна, если предыдущая недоступна. */
  get chatModels(): string[] {
    const models = (process.env.GEMINI_CHAT_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean);
    return models.length > 0 ? models : ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  }

  /** Недавно сбоившие модели уходят в конец: иначе при перегрузке каждый вопрос сначала ждал бы их. */
  modelsToTry(): string[] {
    const rest = (m: string) => Math.max(0, (this.restUntil.get(m) ?? 0) - Date.now());
    return [...this.chatModels].sort((a, b) => rest(a) - rest(b)); // при равенстве порядок из настроек сохраняется
  }

  markFailed(model: string, status?: number) {
    this.restUntil.set(model, Date.now() + (status === 429 ? QUOTA_REST_MS : REST_MS));
  }

  stream(params: GenerateContentParameters): Promise<AsyncGenerator<GenerateContentResponse>> {
    this.client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    return this.client.models.generateContentStream(params);
  }
}
