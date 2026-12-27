import type { AssistantEvent, AssistantInput } from '@crm/shared';

const BROKEN = 'Связь с сервером прервалась. Попробуйте ещё раз.';

/** Задаёт вопрос ассистенту и передаёт события ответа по мере поступления. Любой сбой — Error с русским текстом. */
export async function askAssistant(input: AssistantInput, onEvent: (e: AssistantEvent) => void): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error('Сервер недоступен. Попробуйте позже.');
  }
  if (res.status === 401) throw new Error('Сессия истекла, войдите снова');
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || 'Что-то пошло не так. Попробуйте ещё раз.');
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error(BROKEN);
    });
    if (done) throw new Error(BROKEN); // нормальный ответ всегда заканчивается событием done или error
    buffer += value;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop()!; // последний кусок мог прийти не целиком
    for (const block of blocks) {
      const event = JSON.parse(block.replace(/^data: /, '')) as AssistantEvent;
      if (event.type === 'error') throw new Error(event.message);
      if (event.type === 'done') return;
      onEvent(event);
    }
  }
}
