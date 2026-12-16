#!/usr/bin/env node
/**
 * Запуск официального GitHub MCP-сервера (github/github-mcp-server) локально по stdio.
 * Токен берётся из GITHUB_ACCESS_TOKEN в .env в корне проекта и передаётся серверу
 * как GITHUB_PERSONAL_ACCESS_TOKEN — так его ожидает сервер. Остальные переменные .env серверу не передаются.
 * stdout занят протоколом MCP, поэтому сообщения пишем только в stderr.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = resolve(root, '.env');
const exe = resolve(root, '.tools/github-mcp-server', process.platform === 'win32' ? 'github-mcp-server.exe' : 'github-mcp-server');

function readEnvVar(file, name) {
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || m[1] !== name) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    return value.trim();
  }
  return undefined;
}

function fail(message) {
  process.stderr.write(`[github-mcp] ${message}\n`);
  process.exit(1);
}

const token = readEnvVar(envFile, 'GITHUB_ACCESS_TOKEN');
if (!token) fail(`GITHUB_ACCESS_TOKEN не задан в ${envFile}. Создайте токен на https://github.com/settings/personal-access-tokens/new и впишите его в .env.`);
if (!existsSync(exe)) fail(`Не найден ${exe}. Скачайте релиз github/github-mcp-server в .tools/github-mcp-server (см. CLAUDE.md).`);

const child = spawn(exe, ['stdio', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, GITHUB_PERSONAL_ACCESS_TOKEN: token },
  windowsHide: true,
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('error', (e) => fail(`не удалось запустить сервер: ${e.message}`));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
