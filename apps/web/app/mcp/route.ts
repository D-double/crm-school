import { createMcpHandler } from 'mcp-handler';
import { z } from 'zod';
import {
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  ROLE_LABELS,
  ROOM_GAP_MINUTES,
  isoDate,
  type McpApiTool,
  type McpUserDto,
} from '@crm/shared';
import { McpApiError, mcpTool, mcpUser } from '@/lib/mcp-api';
import { addDays, today, weekStart } from '@/lib/week';

/**
 * MCP-сервер CRM (SPEC.md, раздел 9): http://localhost:3000/mcp, транспорт Streamable HTTP.
 * Токен проверяется до разбора запроса, поэтому без него не видно даже списка инструментов.
 * Своей логики доступа здесь нет: каждый инструмент ходит в API с токеном владельца.
 */

const date = (what: string) => isoDate(`${what}: нужна дата в формате ГГГГ-ММ-ДД`).describe(`${what}, ГГГГ-ММ-ДД`);
const time = (what: string) =>
  z
    .string({ error: `${what}: укажите время в формате ЧЧ:ММ` })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${what}: нужно время в формате ЧЧ:ММ`)
    .describe(`${what}, ЧЧ:ММ`);
const text = (what: string) =>
  z.string({ error: `${what}: не заполнено` }).trim().min(1, `${what}: не заполнено`).max(200, `${what}: слишком длинно`).describe(what);

function serverFor(token: string, user: McpUserDto) {
  const now = today();

  /** Данные — JSON-текстом; ошибка — понятным текстом с пометкой isError, чтобы Claude её объяснил. */
  async function run(name: McpApiTool, args: Record<string, unknown>) {
    try {
      const data = await mcpTool(token, name, args);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (e) {
      if (!(e instanceof McpApiError)) console.error('MCP:', (e as Error).message);
      const message =
        !(e instanceof McpApiError) ? 'Не удалось получить данные из CRM. Попробуйте ещё раз.'
        : e.status === 403 ? `${e.message}: их видят админ и менеджер, а токен принадлежит роли «${ROLE_LABELS[user.role]}» (${user.fullName}).`
        : e.message;
      return { isError: true, content: [{ type: 'text' as const, text: `Ошибка: ${message}` }] };
    }
  }

  return createMcpHandler(
    (server) => {
      const annotations = { readOnlyHint: true, openWorldHint: false };

      server.registerTool(
        'group_week_schedule',
        {
          title: 'Расписание группы на неделю',
          description:
            'Уроки одной группы с понедельника по воскресенье: дата, время, аудитория, преподаватель, статус. ' +
            'Преподавателю доступны только его группы.',
          inputSchema: z.object({
            group: text('Название группы'),
            week: date('Любой день нужной недели').optional().describe('Любой день нужной недели, ГГГГ-ММ-ДД. Без него — текущая неделя'),
          }),
          annotations,
        },
        ({ group, week }) => {
          const from = weekStart(week);
          return run('get_schedule', { group, from, to: addDays(from, 6) });
        },
      );

      server.registerTool(
        'list_debtors',
        {
          title: 'Список должников',
          description:
            'Студенты с долгом, от большего к меньшему, и общая сумма. Долг = начислено − оплачено. ' +
            'Доступно админу и менеджеру.',
          inputSchema: z.object({
            group: text('Название группы').optional().describe('Название группы. Без него — все группы'),
            date: date('Дата').optional().describe('Долг на конец этого дня, ГГГГ-ММ-ДД. Без даты — на сегодня'),
          }),
          annotations,
        },
        (args) => run('list_debtors', args),
      );

      server.registerTool(
        'student_attendance',
        {
          title: 'Посещаемость студента',
          description:
            'Процент посещаемости, число пропусков и отметки по урокам за период. ' +
            'Преподаватель видит только отметки в своих группах.',
          inputSchema: z.object({
            student: text('Имя и фамилия студента или их часть'),
            from: date('Начало периода').optional().describe('Начало периода, ГГГГ-ММ-ДД. Без него — за 30 дней до конца'),
            to: date('Конец периода').optional().describe('Конец периода включительно, ГГГГ-ММ-ДД. Без него — сегодня'),
          }),
          annotations,
        },
        ({ student, from, to = now }) => run('get_student_attendance', { student, from: from ?? addDays(to, -30), to }),
      );

      server.registerTool(
        'leads_by_stage',
        {
          title: 'Лиды по этапам',
          description: 'Сколько лидов на каждом этапе воронки и кто они. Доступно админу и менеджеру.',
          inputSchema: z.object({
            stage: z
              .enum(LEAD_STATUSES, { error: `Этап: один из ${LEAD_STATUSES.join(', ')}` })
              .optional()
              .describe(`Только один этап: ${LEAD_STATUSES.map((s) => `${s} — ${LEAD_STATUS_LABELS[s]}`).join(', ')}`),
            createdFrom: date('Лид создан не раньше').optional(),
            createdTo: date('Лид создан не позже').optional(),
          }),
          annotations,
        },
        ({ stage, ...period }) => run('list_leads', { status: stage, ...period }),
      );

      server.registerTool(
        'free_rooms',
        {
          title: 'Свободные аудитории',
          description:
            `Какие аудитории свободны в указанное время, а какие заняты. Перерыв ${ROOM_GAP_MINUTES} минут ` +
            'до соседних уроков уже учтён.',
          inputSchema: z.object({ date: date('Дата'), startTime: time('Начало'), endTime: time('Конец') }),
          annotations,
        },
        (args) => run('find_free_rooms', args),
      );
    },
    {
      serverInfo: { name: 'crm-school', version: '1.0.0' },
      instructions:
        `CRM учебного центра, только чтение. Сегодня ${now}. ` +
        `Токен принадлежит пользователю ${user.fullName} (${ROLE_LABELS[user.role]}), данные отдаются с его правами. ` +
        'Если инструмент вернул ошибку, перескажи её пользователю и не придумывай данные. ' +
        'count — сколько записей всего, shown — сколько из них показано.',
      maxSubscriptions: 0,
    },
  );
}

const fail = (status: number, message: string) =>
  Response.json(
    { jsonrpc: '2.0', id: null, error: { code: status === 401 ? -32001 : -32603, message } },
    { status, headers: status === 401 ? { 'WWW-Authenticate': 'Bearer realm="crm-school"' } : undefined },
  );

async function handle(request: Request): Promise<Response> {
  const token = /^Bearer +(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) {
    return fail(401, 'Нужен токен: добавьте заголовок «Authorization: Bearer <токен>». Токен выдаёт админ на странице «Настройки».');
  }
  let user: McpUserDto;
  try {
    user = await mcpUser(token);
  } catch (e) {
    return e instanceof McpApiError ? fail(e.status, e.message) : fail(500, 'Не удалось проверить токен. Попробуйте ещё раз.');
  }
  return serverFor(token, user)(request);
}

export { handle as GET, handle as POST, handle as DELETE };
