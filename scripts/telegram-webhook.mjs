// Подключает бота к опубликованному сайту: pnpm bot:set-webhook https://ваш-домен
// Берёт TELEGRAM_BOT_TOKEN и TELEGRAM_WEBHOOK_SECRET из .env и не печатает их.
import { existsSync } from 'node:fs';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;
if (!token) stop('Заполните TELEGRAM_BOT_TOKEN в .env: токен выдаёт @BotFather.');
if (!/^[\w-]{16,256}$/.test(secret ?? '')) {
  stop('Заполните TELEGRAM_WEBHOOK_SECRET в .env: от 16 символов, только латинские буквы, цифры, _ и -.');
}
const site = URL.parse(process.argv[2] ?? '');
if (site?.protocol !== 'https:') stop('Укажите адрес сайта с https: pnpm bot:set-webhook https://ваш-домен');

async function call(method, params) {
  let data;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params ?? {}),
      signal: AbortSignal.timeout(20_000),
    });
    data = await res.json();
  } catch {
    stop(`${method}: Telegram не отвечает. Проверьте интернет.`);
  }
  if (!data.ok) stop(`${method}: ${data.error_code === 401 || data.error_code === 404 ? 'неверный токен бота' : data.description}`);
  return data.result;
}

const { username } = await call('getMe');
const url = `${site.origin}/api/telegram/webhook`;
// У бота может быть только один webhook: новый молча отключил бы бота от другого проекта
const current = (await call('getWebhookInfo')).url;
if (current && current !== url && !process.argv.includes('--replace')) {
  stop(
    `Бот @${username} уже подключён к другому адресу: ${current}\n` +
      'Создайте для CRM отдельного бота в @BotFather. Если тот адрес больше не нужен, повторите команду с --replace в конце.',
  );
}
await call('setWebhook', { url, secret_token: secret, allowed_updates: ['message'] });
await call('setMyCommands', {
  commands: [
    { command: 'schedule', description: 'Расписание на неделю' },
    { command: 'debt', description: 'Текущий долг' },
    { command: 'absences', description: 'Пропуски за месяц' },
    { command: 'help', description: 'Что умеет бот' },
  ],
});
console.log(`Бот @${username} подключён: ${url}`);

// Проверяем сам сайт: с нашим секретом он должен ответить 200
const check = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
  body: '{}',
  signal: AbortSignal.timeout(30_000),
}).catch(() => null);
if (check?.status === 200) console.log('Сайт отвечает боту правильно. Напишите боту /start');
else if (check?.status === 403) stop('Сайт отклонил запрос: TELEGRAM_WEBHOOK_SECRET на Vercel не совпадает с .env.');
else stop(`Сайт не принял запрос бота (${check ? `код ${check.status}` : 'нет ответа'}). Проверьте адрес, деплой API и API_URL.`);
