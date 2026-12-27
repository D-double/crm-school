import type { Page } from './extract-text';

/** Около 800 токенов: в русском тексте на токен приходится примерно 3 символа. */
export const CHUNK_CHARS = 2400;
/** Около 100 токенов из конца прошлого фрагмента, чтобы мысль на стыке не терялась. */
export const OVERLAP_CHARS = 300;

export interface Chunk {
  /** Страница, на которой фрагмент начинается */
  page?: number;
  content: string;
}

/** Где можно резать: лучше по абзацам, иначе по строкам, предложениям, словам. */
const BREAKS = [/(?<=\n\n)/, /(?<=\n)/, /(?<=[.!?…] )/, /(?<= )/];

export function splitText(pages: Page[]): Chunk[] {
  const chunks: Chunk[] = [];
  let current = '';
  let page: number | undefined;
  let fresh = false; // в current есть новый текст, а не только хвост прошлого фрагмента
  const flush = () => {
    if (fresh) chunks.push({ page, content: current.trim() });
    fresh = false;
  };
  for (const p of pages) {
    // Страница PDF начинает новый фрагмент, чтобы источник указывал на верную страницу.
    // Хвост прошлой нужен, только если предложение на ней оборвалось.
    if (fresh) {
      flush();
      current = /[.!?…]$/.test(current.trimEnd()) ? '' : tail(current);
    }
    for (const piece of pieces(`${p.text}\n\n`, CHUNK_CHARS - OVERLAP_CHARS)) {
      if (current.length + piece.length > CHUNK_CHARS) {
        flush();
        current = tail(current);
      }
      if (!fresh) page = p.page;
      current += piece;
      fresh = true;
    }
  }
  flush();
  return chunks;
}

/** Куски не длиннее max; вместе дают исходный текст. */
function pieces(text: string, max: number, level = 0): string[] {
  if (text.length <= max) return [text];
  if (level === BREAKS.length) return text.match(new RegExp(`[^]{1,${max}}`, 'g')) ?? [];
  return text.split(BREAKS[level]).flatMap((part) => pieces(part, max, level + 1));
}

/** Конец фрагмента, начиная с целого предложения или хотя бы слова. */
function tail(text: string): string {
  const end = text.slice(-OVERLAP_CHARS);
  if (end.length === text.length) return end;
  const start = /\n|[.!?…] /.exec(end.trimEnd()) ?? /\s/.exec(end.trimEnd());
  return start ? end.slice(start.index + start[0].length) : '';
}
