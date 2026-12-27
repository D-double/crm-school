import { headers } from 'next/headers';
import { TOKEN_ROLES, type SessionUser, type TokenDto } from '@crm/shared';
import { apiServerFetch } from '@/lib/api-server';
import { TokensClient } from './tokens-client';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const [tokens, users, h] = await Promise.all([apiServerFetch('/tokens'), apiServerFetch('/users'), headers()]);
  if (!tokens.ok || !users.ok) {
    return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">Не удалось загрузить настройки. Обновите страницу.</p>;
  }
  const owners = ((await users.json()) as SessionUser[]).filter((u) => (TOKEN_ROLES as readonly string[]).includes(u.role));
  const url = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}/mcp`;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Настройки</h1>
      <h2 className="text-lg font-semibold">Токены для Claude (MCP)</h2>
      <p className="text-text-muted">
        По токену Claude читает данные CRM с правами владельца: преподаватель увидит только свои группы, долги и лиды — только админ и менеджер.
        Менять данные по токену нельзя. Адрес сервера: <code className="text-text">{url}</code>
      </p>
      <TokensClient tokens={(await tokens.json()) as TokenDto[]} owners={owners} url={url} />
    </section>
  );
}
