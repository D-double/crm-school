import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiError,
  FinishReason,
  FunctionCallingConfigMode,
  ThinkingLevel,
  type Content,
  type Part,
} from '@google/genai';
import { and, desc, eq, isNull, ne, or } from 'drizzle-orm';
import { aiMessages, type Db } from '@crm/db';
import type { AssistantEvent, AssistantInput } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { AssistantToolsService } from './assistant-tools.service';
import { GeminiService } from './gemini.service';
import { systemPrompt } from './system-prompt';

const MAX_TOOL_CALLS = 6;
/** С запасом: сюда же входят «размышления» модели. Краткость ответа задаёт инструкция. */
const MAX_OUTPUT_TOKENS = 4096;
const HISTORY_MESSAGES = 10;
/** Сколько ждать очередной кусок ответа, прежде чем считать модель недоступной. */
const SILENCE_MS = 15_000;
/** Модели нет, лимит исчерпан или сбой у Google — пробуем следующую. Остальные ошибки она не исправит. */
const TRY_NEXT_STATUSES = [404, 408, 429, 500, 502, 503, 504];

const UNAVAILABLE = 'Ассистент временно недоступен. Попробуйте ещё раз через минуту.';
const NO_ANSWER = 'Не получилось составить ответ. Попробуйте спросить по-другому.';

interface ToolLog {
  name: string;
  args: unknown;
  ok: boolean;
}

/** Что записывается в ai_messages.sources у ответа. */
interface AnswerSources {
  model?: string;
  tools: ToolLog[];
  error?: true;
}

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly gemini: GeminiService,
    private readonly tools: AssistantToolsService,
  ) {}

  /** Проверки и запись вопроса — до начала потока, чтобы ошибка ушла обычным ответом API. */
  async start(actor: AuthUser, { sessionId, message }: AssistantInput): Promise<AsyncGenerator<AssistantEvent>> {
    if (!this.gemini.configured) {
      throw new ServiceUnavailableException('Ассистент не настроен: добавьте GEMINI_API_KEY в .env и перезапустите API');
    }
    // Номер диалога приходит из браузера: чужой диалог продолжить или прочитать нельзя
    const foreign = await this.db.$count(
      aiMessages,
      and(
        eq(aiMessages.sessionId, sessionId),
        or(isNull(aiMessages.userId), ne(aiMessages.userId, actor.id), ne(aiMessages.channel, 'crm')),
      ),
    );
    if (foreign > 0) throw new NotFoundException('Диалог не найден');

    const history = await this.history(actor, sessionId);
    await this.save(actor, sessionId, 'user', message);
    return this.answer(actor, sessionId, [...history, { role: 'user', parts: [{ text: message }] }]);
  }

  private async *answer(actor: AuthUser, sessionId: string, dialog: Content[]): AsyncGenerator<AssistantEvent> {
    const tools: ToolLog[] = [];
    for (const model of this.gemini.modelsToTry()) {
      let shown = false;
      let text: string;
      try {
        // Каждая модель начинает вопрос заново: подписи рассуждений другой модели ей не подходят
        const run = this.runModel(actor, model, [...dialog], tools);
        let step = await run.next();
        while (!step.done) {
          shown ||= step.value.type === 'text';
          yield step.value;
          step = await run.next();
        }
        text = step.value;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : undefined;
        this.logger.warn(`${model}: ${status ?? 'нет ответа'} ${(e as Error).message.slice(0, 300)}`);
        if (shown) yield { type: 'reset' };
        if (status !== undefined && !TRY_NEXT_STATUSES.includes(status)) break;
        this.gemini.markFailed(model, status);
        continue;
      }
      await this.save(actor, sessionId, 'assistant', text, { model, tools });
      yield { type: 'done' };
      return;
    }
    await this.save(actor, sessionId, 'assistant', UNAVAILABLE, { tools, error: true });
    yield { type: 'error', message: UNAVAILABLE };
  }

  /** Вопрос → инструменты → ответ на одной модели. Возвращает готовый текст. */
  private async *runModel(
    actor: AuthUser,
    model: string,
    contents: Content[],
    log: ToolLog[],
  ): AsyncGenerator<AssistantEvent, string> {
    const functionDeclarations = this.tools.declarations(actor.role);
    const systemInstruction = systemPrompt(actor);
    let used = 0;
    // Каждый круг либо тратит вызовы инструментов, либо заканчивается ответом
    for (let round = 0; round <= MAX_TOOL_CALLS; round++) {
      const abort = new AbortController();
      const parts: Part[] = [];
      let text = '';
      let truncated = false;
      let timer = setTimeout(() => abort.abort(), SILENCE_MS);
      try {
        const stream = await this.gemini.stream({
          model,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations }],
            // Лимит исчерпан — модель обязана ответить по тому, что уже есть
            ...(used >= MAX_TOOL_CALLS && {
              toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } },
            }),
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: abort.signal,
          },
        });
        for await (const chunk of stream) {
          clearTimeout(timer);
          timer = setTimeout(() => abort.abort(), SILENCE_MS);
          const candidate = chunk.candidates?.[0];
          truncated ||= candidate?.finishReason === FinishReason.MAX_TOKENS;
          for (const part of candidate?.content?.parts ?? []) {
            parts.push(part); // без склейки: подпись рассуждений привязана к своей части
            if (part.text && !part.thought) {
              text += part.text;
              yield { type: 'text', text: part.text };
            }
          }
        }
      } finally {
        clearTimeout(timer);
      }

      const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
      if (calls.length === 0) {
        if (!text.trim()) break;
        const tail = truncated ? '… (ответ обрезан, спросите короче)' : '';
        if (tail) yield { type: 'text', text: tail };
        return text + tail;
      }

      if (text) yield { type: 'reset' }; // «сейчас посмотрю» перед вызовом — ещё не ответ
      for (const label of new Set(calls.map((c) => this.tools.label(c.name ?? '')))) yield { type: 'tool', label };
      const responses = await Promise.all(
        calls.map(async ({ id, name = '', args = {} }): Promise<Part> => {
          if (++used > MAX_TOOL_CALLS) {
            const error = 'Лимит запросов исчерпан, ответь по уже полученным данным';
            return { functionResponse: { id, name, response: { error } } };
          }
          const { ok, response } = await this.tools.execute(actor, name, args);
          log.push({ name, args, ok });
          return { functionResponse: { id, name, response } };
        }),
      );
      contents.push({ role: 'model', parts }, { role: 'user', parts: responses });
    }
    yield { type: 'text', text: NO_ANSWER };
    return NO_ANSWER;
  }

  /** Последние сообщения диалога. Сбои («ассистент недоступен») модели не показываем. */
  private async history(actor: AuthUser, sessionId: string): Promise<Content[]> {
    const rows = await this.db
      .select({ role: aiMessages.role, content: aiMessages.content, sources: aiMessages.sources })
      .from(aiMessages)
      .where(and(eq(aiMessages.sessionId, sessionId), eq(aiMessages.userId, actor.id), eq(aiMessages.channel, 'crm')))
      .orderBy(desc(aiMessages.createdAt))
      .limit(HISTORY_MESSAGES);
    const dialog = rows
      .reverse()
      .filter((m) => !(m.sources as AnswerSources | null)?.error)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] }));
    // Диалог для модели начинается с вопроса пользователя
    return dialog.slice(Math.max(0, dialog.findIndex((m) => m.role === 'user')));
  }

  private async save(
    actor: AuthUser,
    sessionId: string,
    role: 'user' | 'assistant',
    content: string,
    sources?: AnswerSources,
  ) {
    await this.db.insert(aiMessages).values({ userId: actor.id, channel: 'crm', sessionId, role, content, sources });
  }
}
