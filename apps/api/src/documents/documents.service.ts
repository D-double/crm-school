import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { courses, documentChunks, documents, type Db } from '@crm/db';
import type { DocumentDto, DocumentInput, UploadedDocumentDto } from '@crm/shared';
import { GeminiService } from '../ai/gemini.service';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { StorageService } from '../storage/storage.service';
import { extractText, type Page } from './extract-text';
import { splitText } from './split-text';

const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};
const MAX_CHUNKS = 500;
const EMBED_MS = 60_000;
const NOT_INDEXED = 'Файл сохранён, но чат его пока не видит: Gemini сейчас недоступен. Нажмите «Проиндексировать» через минуту.';

const extOf = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase();

/**
 * Документы о курсах для чата на сайте (SPEC.md, раздел 8). Файл лежит в Neon Object Storage,
 * в базе — запись с ключом объекта, фрагменты текста и их эмбеддинги.
 */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly storage: StorageService,
    private readonly gemini: GeminiService,
  ) {}

  async list(): Promise<DocumentDto[]> {
    const rows = await this.db
      .select({
        id: documents.id,
        title: documents.title,
        courseName: courses.name,
        createdAt: documents.createdAt,
        chunks: sql<number>`count(${documentChunks.id})::int`,
      })
      .from(documents)
      .leftJoin(courses, eq(courses.id, documents.courseId))
      // Фрагменты прошлой модели эмбеддингов чат не ищет, поэтому и здесь они не считаются
      .leftJoin(
        documentChunks,
        and(
          eq(documentChunks.documentId, documents.id),
          sql`${documentChunks.metadata}->>'model' = ${this.gemini.embeddingModel}`,
        ),
      )
      .groupBy(documents.id, courses.name)
      .orderBy(desc(documents.createdAt), asc(documents.id))
      .limit(100);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async upload(
    actor: AuthUser,
    file: { name: string; buffer: Buffer },
    { title: customTitle, courseId }: DocumentInput,
  ): Promise<UploadedDocumentDto> {
    const ext = extOf(file.name);
    const contentType = CONTENT_TYPES[ext];
    if (!contentType) throw new BadRequestException('Допустимы файлы .pdf, .docx, .txt и .md');
    if (courseId && (await this.db.$count(courses, eq(courses.id, courseId))) === 0) {
      throw new BadRequestException('Курс не найден');
    }
    const pages = await extractText(ext, file.buffer); // до сохранения: нечитаемый файл хранить незачем

    const id = randomUUID();
    const key = `documents/${id}${ext}`;
    const title = customTitle || file.name;
    await this.storage.put(key, file.buffer, contentType);
    try {
      await this.db
        .insert(documents)
        .values({ id, title, courseId: courseId || null, sourceFile: key, uploadedBy: actor.id });
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined); // не оставляем «сиротский» файл
      throw e;
    }
    return { id, title, ...(await this.index(id, title, pages)) };
  }

  /** Повтор индексации: после сбоя Gemini или смены модели эмбеддингов. */
  async reindex(id: string): Promise<UploadedDocumentDto> {
    const { title, sourceFile } = await this.find(id);
    if (!sourceFile) throw new NotFoundException('У документа нет файла');
    const pages = await extractText(extOf(sourceFile), Buffer.from(await this.storage.getBytes(sourceFile)));
    return { id, title, ...(await this.index(id, title, pages)) };
  }

  async download(id: string) {
    const { title, sourceFile } = await this.find(id);
    if (!sourceFile) throw new NotFoundException('У документа нет файла');
    const ext = extOf(sourceFile);
    const name = title.toLowerCase().endsWith(ext) ? title : title + ext;
    return { url: await this.storage.signedUrl(sourceFile, name), expiresIn: 300 };
  }

  async remove(id: string) {
    const doc = await this.find(id);
    await this.db.delete(documents).where(eq(documents.id, id)); // фрагменты удаляются каскадом
    if (doc.sourceFile) await this.storage.delete(doc.sourceFile);
    return { ok: true };
  }

  /** Текст → фрагменты → эмбеддинги. Старые фрагменты заменяются, только когда готовы все новые. */
  private async index(id: string, title: string, pages: Page[]): Promise<Pick<UploadedDocumentDto, 'chunks' | 'warning'>> {
    const chunks = splitText(pages);
    if (chunks.length > MAX_CHUNKS) {
      return { chunks: 0, warning: 'Документ слишком большой для чата. Разделите его на несколько файлов.' };
    }
    const model = this.gemini.embeddingModel;
    let vectors: number[][];
    try {
      if (!this.gemini.configured) throw new Error('не задан GEMINI_API_KEY');
      // Формат для gemini-embedding-2: тип задачи передаётся текстом
      vectors = await this.gemini.embed(chunks.map((c) => `title: ${title} | text: ${c.content}`), EMBED_MS);
    } catch (e) {
      this.logger.warn(`Индексация «${title}»: ${(e as Error).message.slice(0, 300)}`);
      return { chunks: 0, warning: NOT_INDEXED };
    }
    await this.db.transaction(async (tx) => {
      // Блокировка: две индексации подряд не должны записать фрагменты дважды
      const [doc] = await tx.select({ id: documents.id }).from(documents).where(eq(documents.id, id)).for('update');
      if (!doc) throw new NotFoundException('Документ не найден');
      await tx.delete(documentChunks).where(eq(documentChunks.documentId, id));
      await tx.insert(documentChunks).values(
        chunks.map((c, i) => ({
          documentId: id,
          chunkIndex: i,
          content: c.content,
          embedding: vectors[i],
          metadata: { model, page: c.page },
        })),
      );
    });
    return { chunks: chunks.length };
  }

  private async find(id: string) {
    const [doc] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!doc) throw new NotFoundException('Документ не найден');
    return doc;
  }
}
