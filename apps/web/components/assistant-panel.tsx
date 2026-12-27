'use client';

import { useEffect, useRef, useState } from 'react';
import { ASSISTANT_EXAMPLES, MAX_QUESTION_LENGTH, type Role } from '@crm/shared';
import { askAssistant } from '@/lib/assistant';

interface Message {
  from: 'user' | 'assistant';
  text: string;
  /** Чем ассистент занят прямо сейчас */
  status?: string;
  error?: boolean;
}

/** Кнопка «Спросить ИИ» и панель справа. Живёт в общем каркасе, поэтому диалог не теряется при переходах. */
export function AssistantPanel({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const session = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages, open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    session.current ??= crypto.randomUUID();
    setQuestion('');
    setBusy(true);
    setMessages((all) => [...all, { from: 'user', text: message }, { from: 'assistant', text: '', status: 'Думаю' }]);
    const change = (patch: (m: Message) => Message) => setMessages((all) => [...all.slice(0, -1), patch(all[all.length - 1])]);
    try {
      await askAssistant({ sessionId: session.current, message }, (e) => {
        if (e.type === 'text') change((m) => ({ ...m, text: m.text + e.text, status: undefined }));
        if (e.type === 'tool') change((m) => ({ ...m, status: e.label }));
        if (e.type === 'reset') change((m) => ({ ...m, text: '', status: 'Думаю' }));
      });
      change((m) => ({ ...m, status: undefined }));
    } catch (e) {
      change(() => ({ from: 'assistant', text: (e as Error).message, error: true }));
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="assistant-panel"
        onClick={() => (open ? close() : setOpen(true))}
        className="h-8 shrink-0 rounded-md bg-primary px-3 whitespace-nowrap font-medium text-on-primary hover:bg-primary-hover"
      >
        Спросить ИИ
      </button>
      {open && (
        <aside
          id="assistant-panel"
          aria-label="ИИ-ассистент"
          onKeyDown={(e) => e.key === 'Escape' && close()}
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l border-border bg-bg shadow-[0_8px_24px_rgba(16,24,40,.12)]"
        >
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
            <h2 className="flex-1 text-base font-semibold">ИИ-ассистент</h2>
            {messages.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  session.current = null;
                  setMessages([]);
                  input.current?.focus();
                }}
                className="h-8 rounded-md px-2 text-primary hover:bg-surface-muted disabled:opacity-50"
              >
                Новый диалог
              </button>
            )}
            <button
              type="button"
              aria-label="Закрыть ассистента"
              onClick={close}
              className="h-8 w-8 rounded-md text-lg leading-none hover:bg-surface-muted"
            >
              ×
            </button>
          </div>

          <div ref={list} role="log" aria-live="polite" aria-busy={busy} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <p className="text-text-muted">
                Спросите о данных CRM обычными словами. Ассистент только читает данные и видит то же, что доступно вашей роли.
              </p>
            )}
            {messages.map((m, i) =>
              m.from === 'user' ? (
                <div key={i} className="ml-8 rounded-lg bg-primary-soft px-3 py-2 break-words whitespace-pre-wrap">
                  {m.text}
                </div>
              ) : (
                <div key={i} className="mr-8">
                  <div
                    className={`rounded-lg border px-3 py-2 break-words whitespace-pre-wrap ${
                      m.error ? 'border-danger bg-danger-soft text-danger' : 'border-border bg-surface'
                    }`}
                  >
                    {m.text}
                    {m.status && <span className="text-text-muted">{m.status}…</span>}
                  </div>
                  {!m.error && !m.status && !(busy && i === messages.length - 1) && (
                    <p className="mt-1 text-xs text-text-muted">Ответ по данным CRM, доступным вашей роли</p>
                  )}
                </div>
              ),
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
            className="shrink-0 space-y-2 border-t border-border bg-surface p-4"
          >
            <div className="flex flex-wrap gap-2">
              {ASSISTANT_EXAMPLES[role].map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={busy}
                  onClick={() => void ask(example)}
                  className="rounded-full border border-border px-3 py-1 text-left text-xs hover:bg-surface-muted disabled:opacity-50"
                >
                  {example}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <textarea
                ref={input}
                rows={2}
                value={question}
                maxLength={MAX_QUESTION_LENGTH}
                aria-label="Вопрос ассистенту"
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
          </form>
        </aside>
      )}
    </>
  );
}
