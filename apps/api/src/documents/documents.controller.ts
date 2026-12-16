import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Body,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { documents, type Db } from '@crm/db';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { StorageService } from '../storage/storage.service';

const MAX_SIZE = 10 * 1024 * 1024;
const ALLOWED = new Map([
  ['.pdf', 'application/pdf'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

/** Имя файла из multipart приходит в latin1 — восстанавливаем UTF-8 (кириллица). */
function decodeName(name: string): string {
  return Buffer.from(name, 'latin1').toString('utf8');
}

/**
 * Документы о курсах для RAG (SPEC.md, раздел 8): загружает только админ.
 * Файл лежит в Neon Object Storage, в базе — запись с ключом объекта в source_file.
 * Индексация (фрагменты + эмбеддинги) — задача 11 из SPEC.md, раздел 13.
 */
@Controller('documents')
@Roles('admin')
export class DocumentsController {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly storage: StorageService,
  ) {}

  @Get()
  list() {
    return this.db
      .select({ id: documents.id, title: documents.title, courseId: documents.courseId, createdAt: documents.createdAt })
      .from(documents)
      .orderBy(desc(documents.createdAt))
      .limit(100);
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SIZE } }))
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { title?: string; courseId?: string },
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Прикрепите файл (поле file)');
    const original = decodeName(file.originalname);
    const ext = original.slice(original.lastIndexOf('.')).toLowerCase();
    const contentType = ALLOWED.get(ext);
    if (!contentType) throw new BadRequestException('Допустимы файлы .pdf, .md и .txt');

    const id = randomUUID();
    const key = `documents/${id}${ext}`;
    await this.storage.put(key, file.buffer, contentType);
    try {
      const [row] = await this.db
        .insert(documents)
        .values({
          id,
          title: body.title?.trim() || original,
          courseId: body.courseId || null,
          sourceFile: key,
          uploadedBy: user.id,
        })
        .returning({ id: documents.id, title: documents.title, createdAt: documents.createdAt });
      return { ...row, size: file.size };
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined); // не оставляем «сиротский» файл
      throw e;
    }
  }

  @Get(':id/download')
  async download(@Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.find(id);
    if (!doc.sourceFile) throw new NotFoundException('У документа нет файла');
    const ext = doc.sourceFile.slice(doc.sourceFile.lastIndexOf('.'));
    return { url: await this.storage.signedUrl(doc.sourceFile, doc.title.endsWith(ext) ? doc.title : doc.title + ext), expiresIn: 300 };
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.find(id);
    await this.db.delete(documents).where(eq(documents.id, id));
    if (doc.sourceFile) await this.storage.delete(doc.sourceFile);
    return { ok: true };
  }

  private async find(id: string) {
    const [doc] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!doc) throw new NotFoundException('Документ не найден');
    return doc;
  }
}
