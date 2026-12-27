import { BadRequestException, Logger } from '@nestjs/common';
import mammoth from 'mammoth';
import type { PDFParse } from 'pdf-parse';

export interface Page {
  /** Номер страницы — только у PDF */
  page?: number;
  text: string;
}

/** Текст документа. Повреждённый файл или файл без текста (скан) — ошибка 400 с понятной причиной. */
export async function extractText(ext: string, file: Buffer): Promise<Page[]> {
  let pages: Page[];
  try {
    if (ext === '.pdf') pages = await pdfPages(file);
    else if (ext === '.docx') pages = [{ text: (await mammoth.extractRawText({ buffer: file })).value }];
    else pages = [{ text: decode(file) }];
  } catch (e) {
    new Logger('extractText').warn(`${ext}: ${(e as Error).message}`);
    throw new BadRequestException('Не удалось прочитать файл: он повреждён или защищён паролем');
  }
  pages = pages.map((p) => ({ ...p, text: clean(p.text) })).filter((p) => p.text);
  if (pages.length === 0) {
    throw new BadRequestException('В файле нет текста. Если это скан, загрузите документ, в котором текст можно выделить');
  }
  return pages;
}

/**
 * Библиотека PDF загружается, только когда она нужна: на Vercel это ускоряет запуск API.
 * worker подключается первым: он приносит canvas и DOMMatrix, без которых pdf-parse на сервере не запускается.
 */
function loadPdfParse() {
  const worker = require('pdf-parse/worker') as { CanvasFactory: new () => object; getData: () => string };
  const lib = require('pdf-parse') as { PDFParse: typeof PDFParse };
  lib.PDFParse.setWorker(worker.getData());
  return { ...lib, CanvasFactory: worker.CanvasFactory };
}

async function pdfPages(file: Buffer): Promise<Page[]> {
  const { PDFParse, CanvasFactory } = loadPdfParse();
  const parser = new PDFParse({ data: new Uint8Array(file), CanvasFactory });
  try {
    const { pages } = await parser.getText();
    return pages.map((p) => ({ page: p.num, text: p.text }));
  } finally {
    await parser.destroy();
  }
}

/** Блокнот в русской Windows мог сохранить файл не в UTF-8. */
function decode(file: Buffer): string {
  if (file[0] === 0xff && file[1] === 0xfe) return new TextDecoder('utf-16le').decode(file);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    return new TextDecoder('windows-1251').decode(file);
  }
}

function clean(text: string): string {
  return text
    .replace(/\0/g, '') // Postgres не хранит нулевой символ
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
