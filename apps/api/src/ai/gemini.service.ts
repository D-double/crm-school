import { Injectable, Logger } from '@nestjs/common';
import {
  ApiError,
  GoogleGenAI,
  type EmbedContentParameters,
  type EmbedContentResponse,
  type GenerateContentConfig,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import { z, type ZodType } from 'zod';

/** Сколько не пробовать первой модель после сбоя и после лимита запросов (он у Google поминутный). */
const REST_MS = 5 * 60_000;
const QUOTA_REST_MS = 60_000;
/** Сколько ждать ответа, прежде чем считать модель недоступной. */
const ANSWER_MS = 15_000;
/** Модели нет, лимит исчерпан или сбой у Google — пробуем следующую. Остальные ошибки она не исправит. */
export const TRY_NEXT_STATUSES = [404, 408, 429, 500, 502, 503, 504];

/** Размерность колонки document_chunks.embedding: vector(1536). Отдельно от базы её менять нельзя. */
const EMBEDDING_DIM = 1536;
const EMBEDDING_BATCH = 20;

/** Единственное место, где API обращается к Gemini. В тестах подменяется. */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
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

  get embeddingModel(): string {
    return process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2';
  }

  /** Недавно сбоившие модели уходят в конец: иначе при перегрузке каждый вопрос сначала ждал бы их. */
  modelsToTry(): string[] {
    const rest = (m: string) => Math.max(0, (this.restUntil.get(m) ?? 0) - Date.now());
    return [...this.chatModels].sort((a, b) => rest(a) - rest(b)); // при равенстве порядок из настроек сохраняется
  }

  markFailed(model: string, status?: number) {
    this.restUntil.set(model, Date.now() + (status === 429 ? QUOTA_REST_MS : REST_MS));
  }

  /** Ответ в виде JSON по схеме; при сбое — от следующей модели. null, если не ответила ни одна. */
  async generateJson<T>(
    schema: ZodType<T>,
    contents: GenerateContentParameters['contents'],
    config: GenerateContentConfig,
  ): Promise<{ model: string; data: T } | null> {
    for (const model of this.modelsToTry()) {
      try {
        const res = await this.generate({
          model,
          contents,
          config: {
            ...config,
            responseMimeType: 'application/json',
            responseJsonSchema: z.toJSONSchema(schema),
            abortSignal: AbortSignal.timeout(ANSWER_MS),
          },
        });
        return { model, data: schema.parse(JSON.parse(res.text ?? '')) };
      } catch (e) {
        const status = e instanceof ApiError ? e.status : undefined;
        this.logger.warn(`${model}: ${status ?? 'нет ответа'} ${(e as Error).message.slice(0, 300)}`);
        if (status !== undefined && !TRY_NEXT_STATUSES.includes(status)) return null;
        this.markFailed(model, status);
      }
    }
    return null;
  }

  /** Эмбеддинги текстов в том же порядке. Префикс с типом задачи добавляет вызывающий код. */
  async embed(texts: string[], timeoutMs: number): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH);
      const { embeddings = [] } = await this.embedContent({
        model: this.embeddingModel,
        // Каждый текст — отдельный Content: список строк эта модель склеила бы в один вектор
        contents: batch.map((text) => ({ parts: [{ text }] })),
        config: { outputDimensionality: EMBEDDING_DIM, abortSignal: AbortSignal.timeout(timeoutMs) },
      });
      if (embeddings.length !== batch.length || embeddings.some((e) => e.values?.length !== EMBEDDING_DIM)) {
        throw new Error(`Ждали ${batch.length} векторов по ${EMBEDDING_DIM}, пришло ${embeddings.length}`);
      }
      vectors.push(...embeddings.map((e) => e.values!));
    }
    return vectors;
  }

  // ---------- сами вызовы Google: только их подменяют тесты ----------

  stream(params: GenerateContentParameters): Promise<AsyncGenerator<GenerateContentResponse>> {
    return this.models.generateContentStream(params);
  }

  generate(params: GenerateContentParameters): Promise<GenerateContentResponse> {
    return this.models.generateContent(params);
  }

  embedContent(params: EmbedContentParameters): Promise<EmbedContentResponse> {
    return this.models.embedContent(params);
  }

  private get models() {
    this.client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    return this.client.models;
  }
}
