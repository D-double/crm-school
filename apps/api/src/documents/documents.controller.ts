import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentInput } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { DocumentsService } from './documents.service';

/** Vercel не пропускает в функцию запросы больше 4,5 МБ. */
const MAX_SIZE = 4 * 1024 * 1024;

/** Имя файла из multipart приходит в latin1 — восстанавливаем UTF-8 (кириллица). */
const decodeName = (name: string) => Buffer.from(name, 'latin1').toString('utf8');

/** Документы, по которым отвечает чат на сайте. Только админ. */
@Controller('documents')
@Roles('admin')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  list() {
    return this.documents.list();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SIZE } }))
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Прикрепите файл (поле file)');
    return this.documents.upload(
      user,
      { name: decodeName(file.originalname), buffer: file.buffer },
      parse(DocumentInput, body),
    );
  }

  @Post(':id/index')
  @HttpCode(200)
  reindex(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.reindex(id);
  }

  @Get(':id/download')
  download(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.download(id);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.remove(id);
  }
}
