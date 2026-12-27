'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MIN_PASSWORD_LENGTH, ROLES, ROLE_LABELS, STAFF_ROLES, isDemoAccount, type Role, type UserDto } from '@crm/shared';
import { cardClass, headClass } from '@/components/billing';
import {
  ActiveBadge,
  ActiveField,
  Field,
  PanelForm,
  SidePanel,
  inputClass,
  plainButton,
  primaryButton,
} from '@/components/edit-panel';
import { api } from '@/lib/api-client';
import { generatePassword } from '@/lib/password';

type Open = { mode: 'new' } | { mode: 'edit' | 'password'; user: UserDto };
const TITLE = { new: 'Новый пользователь', edit: 'Изменить пользователя', password: 'Новый пароль' };

export function UsersClient({ users, meId }: { users: UserDto[]; meId: string }) {
  const router = useRouter();
  const [role, setRole] = useState<Role | ''>('');
  const [open, setOpen] = useState<Open | null>(null);
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const visible = users.filter((u) => !role || u.role === role);

  // Заблокированный демо-аккаунт можно вернуть, заблокировать активный — нет: то же проверяет API
  const canBlock = (u: UserDto) => u.id !== meId && !(u.isActive && isDemoAccount(u.email));

  const close = () => {
    setOpen(null);
    setIssued(null);
  };

  async function create(data: FormData) {
    const input = Object.fromEntries(data) as Record<'fullName' | 'phone' | 'email' | 'password' | 'role', string>;
    const user = await api<UserDto>('/users', 'POST', input);
    router.refresh();
    setIssued({ email: user.email, password: input.password });
  }

  async function update(user: UserDto, data: FormData) {
    await api(`/users/${user.id}`, 'PATCH', {
      fullName: data.get('fullName'),
      phone: data.get('phone'),
      ...(canBlock(user) && { isActive: data.has('isActive') }),
    });
    router.refresh();
    close();
  }

  async function reset(user: UserDto, data: FormData) {
    const password = String(data.get('password'));
    await api(`/users/${user.id}/reset-password`, 'POST', { password });
    setIssued({ email: user.email, password });
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Пользователи</h1>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-xs font-medium">Роль</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role | '')}
              className="h-9 rounded-md border border-border bg-surface px-3"
            >
              <option value="">Все</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => setOpen({ mode: 'new' })} className={primaryButton}>
            + Добавить пользователя
          </button>
        </div>
      </div>
      <p className="text-text-muted">Студенты появляются здесь сами, когда лид становится студентом. Демо-аккаунты нельзя заблокировать или сменить им пароль.</p>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Имя</th>
              <th className="px-4 py-2 font-medium">Роль</th>
              <th className="px-4 py-2 font-medium">Логин</th>
              <th className="px-4 py-2 font-medium">Телефон</th>
              <th className="px-4 py-2 font-medium">Статус</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-text-muted">Пользователей с этой ролью нет.</td>
              </tr>
            )}
            {visible.map((u) => (
              <tr key={u.id} className="h-11 border-t border-border hover:bg-surface-muted">
                <td className="px-4 font-medium">
                  {u.fullName}
                  {u.id === meId && <span className="font-normal text-text-muted"> (вы)</span>}
                </td>
                <td className="px-4">{ROLE_LABELS[u.role]}</td>
                <td className="px-4">{u.email}</td>
                <td className="px-4 whitespace-nowrap tabular-nums">{u.phone ?? '—'}</td>
                <td className="px-4"><ActiveBadge active={u.isActive} on="Активен" off="Заблокирован" /></td>
                <td className="px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setOpen({ mode: 'edit', user: u })}
                    aria-label={`Изменить: ${u.fullName}`}
                    className="text-primary hover:underline"
                  >
                    Изменить
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen({ mode: 'password', user: u })}
                    disabled={isDemoAccount(u.email)}
                    title={isDemoAccount(u.email) ? 'Пароль демо-аккаунта сменить нельзя' : undefined}
                    aria-label={`Сбросить пароль: ${u.fullName}`}
                    className="ml-4 text-primary hover:underline disabled:text-text-muted disabled:no-underline"
                  >
                    Сбросить пароль
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <SidePanel title={TITLE[open.mode]} onClose={close}>
          {issued ? (
            <Issued {...issued} onClose={close} />
          ) : open.mode === 'new' ? (
            <PanelForm submitLabel="Создать" onSubmit={create} onClose={close}>
              <Field label="Имя *">
                <input name="fullName" required maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
              <Field label="Роль *">
                <select name="role" required defaultValue="" className={inputClass}>
                  <option value="" disabled>Выберите роль</option>
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Email для входа *">
                <input name="email" type="email" required maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
              <PhoneField />
              <PasswordField />
            </PanelForm>
          ) : open.mode === 'edit' ? (
            <PanelForm onSubmit={(data) => update(open.user, data)} onClose={close}>
              <p className="text-text-muted">{open.user.email} · {ROLE_LABELS[open.user.role]}</p>
              <Field label="Имя *">
                <input name="fullName" required maxLength={200} defaultValue={open.user.fullName} className={inputClass} />
              </Field>
              <PhoneField value={open.user.phone} />
              {canBlock(open.user) ? (
                <ActiveField label="Активен: может входить в CRM" defaultChecked={open.user.isActive} />
              ) : (
                <p className="text-text-muted">
                  {open.user.id === meId ? 'Заблокировать самого себя нельзя.' : 'Демо-аккаунт заблокировать нельзя.'}
                </p>
              )}
            </PanelForm>
          ) : (
            <PanelForm submitLabel="Сменить пароль" onSubmit={(data) => reset(open.user, data)} onClose={close}>
              <p className="text-text-muted">
                {open.user.fullName} · {open.user.email}. Старый пароль перестанет подходить сразу. Уже открытая сессия
                проработает до 8 часов; чтобы закрыть доступ немедленно, заблокируйте пользователя.
              </p>
              <PasswordField />
            </PanelForm>
          )}
        </SidePanel>
      )}
    </section>
  );
}

function PhoneField({ value }: { value?: string | null }) {
  return (
    <Field label="Телефон">
      <input name="phone" type="tel" defaultValue={value ?? ''} placeholder="+998 90 123-45-67" className={inputClass} />
    </Field>
  );
}

function PasswordField() {
  const [password, setPassword] = useState(generatePassword);
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1">
        <Field label="Пароль *">
          <input
            name="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={200}
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </Field>
      </div>
      <button type="button" onClick={() => setPassword(generatePassword())} className={plainButton}>
        Другой
      </button>
    </div>
  );
}

function Issued({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  return (
    <div role="status" className="space-y-4">
      <dl className="space-y-2">
        <div>
          <dt className="text-xs text-text-muted">Логин</dt>
          <dd className="font-medium">{email}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">Пароль</dt>
          <dd className="font-mono font-medium">{password}</dd>
        </div>
      </dl>
      <p className="text-text-muted">
        Передайте эти данные пользователю. Пароль хранится только в виде хеша, после закрытия посмотреть его нельзя.
      </p>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className={primaryButton}>Готово</button>
      </div>
    </div>
  );
}
