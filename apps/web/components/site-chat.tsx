'use client';

import { useEffect, useRef, useState } from 'react';
import {
  MAX_SITE_QUESTION_LENGTH,
  type SiteAnswerDto,
  type SiteChatInput,
  type SiteCourseDto,
  type SiteLeadInput,
  type SiteSourceDto,
} from '@crm/shared';
import { api } from '@/lib/api-client';

type Message =
  | { from: 'user'; text: string }
  | { from: 'bot'; text: string; sources?: SiteSourceDto[]; offerLead?: boolean; error?: boolean };

const EXAMPLES = ['Сколько стоит курс Python?', 'Есть ли пробный урок?', 'Как вернуть деньги?'];
const fieldClass = 'w-full rounded-md border border-border bg-surface px-3';

/** Чат для будущих студентов: отвечает по документам о курсах, заявку принимает обычной формой. */
export function SiteChat({ courses }: { courses: SiteCourseDto[] }) {
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(false); // после закрытия фокус возвращается на кнопку
  const [leadForm, setLeadForm] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const session = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && !leadForm) input.current?.focus();
  }, [open, leadForm]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages, busy, open, leadForm]);

  const close = () => {
    setOpen(false);
    setClosed(true);
  };
  const say = (m: Message) => setMessages((all) => [...all, m]);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    session.current ??= crypto.randomUUID();
    setQuestion('');
    setBusy(true);
    say({ from: 'user', text: message });
    try {
      const body: SiteChatInput = { sessionId: session.current, message };
      const reply = await api<SiteAnswerDto>('/public/chat', 'POST', body);
      say({ from: 'bot', text: reply.answer, sources: reply.sources, offerLead: !reply.answered });
    } catch (e) {
      say({ from: 'bot', text: (e as Error).message, error: true, offerLead: true });
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  if (!open) {
    return (
      <button
        autoFocus={closed}
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-40 h-12 rounded-full bg-primary px-5 font-medium text-on-primary shadow-[0_8px_24px_rgba(16,24,40,.2)] hover:bg-primary-hover sm:right-6 sm:bottom-6"
      >
        Задать вопрос
      </button>
    );
  }

  const lastQuestion = messages.filter((m) => m.from === 'user').at(-1)?.text ?? '';
  return (
    <section
      aria-label="Чат с консультантом"
      onKeyDown={(e) => e.key === 'Escape' && close()}
      className="fixed inset-x-2 bottom-2 z-40 flex h-[560px] max-h-[calc(100dvh-16px)] flex-col overflow-hidden rounded-lg border border-border bg-bg shadow-[0_8px_24px_rgba(16,24,40,.2)] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[380px]"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
        <h2 className="flex-1 text-base font-semibold">{leadForm ? 'Заявка' : 'Вопросы о курсах'}</h2>
        <button
          type="button"
          aria-label="Закрыть чат"
          onClick={close}
          className="h-8 w-8 rounded-md text-lg leading-none hover:bg-surface-muted"
        >
          ×
        </button>
      </div>

      {leadForm ? (
        <LeadForm
          courses={courses}
          question={lastQuestion}
          onCancel={() => setLeadForm(false)}
          onSent={() => {
            setLeadForm(false);
            say({ from: 'bot', text: 'Спасибо! Заявка принята, менеджер свяжется с вами.' });
          }}
        />
      ) : (
        <>
          <div ref={list} role="log" aria-live="polite" aria-busy={busy} className="flex-1 space-y-3 overflow-y-auto p-4">
            <p className="text-text-muted">
              Спросите о курсах, ценах и правилах. ИИ-консультант отвечает только по документам центра и показывает источники.
            </p>
            {messages.map((m, i) =>
              m.from === 'user' ? (
                <div key={i} className="ml-8 rounded-lg bg-primary-soft px-3 py-2 break-words whitespace-pre-wrap">
                  {m.text}
                </div>
              ) : (
                <div key={i} className="mr-4 space-y-2">
                  <div
                    className={`rounded-lg border px-3 py-2 break-words whitespace-pre-wrap ${
                      m.error ? 'border-danger bg-danger-soft text-danger' : 'border-border bg-surface'
                    }`}
                  >
                    {m.text}
                  </div>
                  {!!m.sources?.length && <Sources sources={m.sources} />}
                  {m.offerLead && (
                    <button
                      type="button"
                      onClick={() => setLeadForm(true)}
                      className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover"
                    >
                      Оставить заявку
                    </button>
                  )}
                </div>
              ),
            )}
            {busy && <p className="text-text-muted">Ищу в документах…</p>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
            className="shrink-0 space-y-2 border-t border-border bg-surface p-3"
          >
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => void ask(example)}
                    className="rounded-full border border-border px-3 py-1 text-left text-xs hover:bg-surface-muted"
                  >
                    {example}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                ref={input}
                rows={2}
                value={question}
                maxLength={MAX_SITE_QUESTION_LENGTH}
                aria-label="Вопрос консультанту"
                placeholder="Ваш вопрос"
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  void ask(question);
                }}
                className="min-w-0 flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2"
              />
              <button
                type="submit"
                disabled={busy || !question.trim()}
                className="h-9 rounded-md bg-primary px-3 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
              >
                Отправить
              </button>
            </div>
            <div className="flex items-start justify-between gap-3 text-xs">
              <p className="text-text-muted">Не пишите в чат личные данные: вопрос обрабатывает Google Gemini.</p>
              <button type="button" onClick={() => setLeadForm(true)} className="shrink-0 text-primary hover:underline">
                Оставить заявку
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

function Sources({ sources }: { sources: SiteSourceDto[] }) {
  return (
    <div className="text-xs">
      <p className="mb-1 font-medium text-text-muted">Источники</p>
      <ul className="space-y-1">
        {sources.map((s) => (
          <li key={s.n}>
            <details className="group rounded-md border border-border bg-surface px-3 py-1.5">
              <summary className="cursor-pointer">
                [{s.n}] {s.title}
                {s.page && `, стр. ${s.page}`}
                <span className="mt-0.5 line-clamp-2 text-text-muted group-open:hidden">{s.snippet}</span>
              </summary>
              <p className="mt-2 max-h-48 overflow-y-auto border-t border-border pt-2 break-words whitespace-pre-wrap">
                {s.snippet}
              </p>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LeadForm({
  courses,
  question,
  onCancel,
  onSent,
}: {
  courses: SiteCourseDto[];
  question: string;
  onCancel: () => void;
  onSent: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as unknown as SiteLeadInput;
    setError(null);
    setBusy(true);
    try {
      await api('/public/leads', 'POST', body);
      onSent();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex-1 space-y-3 overflow-y-auto p-4">
      <p className="text-text-muted">Менеджер перезвонит и ответит на вопросы.</p>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">Имя *</span>
        <input name="fullName" required autoFocus maxLength={200} autoComplete="name" className={`${fieldClass} h-9`} />
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">Телефон *</span>
        <input name="phone" type="tel" required autoComplete="tel" placeholder="+998 90 000-00-00" className={`${fieldClass} h-9`} />
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">Курс</span>
        <select name="courseId" className={`${fieldClass} h-9`}>
          <option value="">Пока не знаю</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">Вопрос</span>
        <textarea name="question" rows={3} maxLength={MAX_SITE_QUESTION_LENGTH} defaultValue={question} className={`${fieldClass} resize-none py-2`} />
      </label>
      {/* Ловушка для ботов: человек этого поля не видит и клавишей Tab в него не попадёт */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px]" />
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? 'Отправляем…' : 'Отправить заявку'}
        </button>
        <button type="button" onClick={onCancel} className="h-9 rounded-md px-3 hover:bg-surface-muted">
          Назад к чату
        </button>
      </div>
    </form>
  );
}
