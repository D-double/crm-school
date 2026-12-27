// Вход для Vercel: весь API — одна serverless-функция (SPEC.md, раздел 12).
// dist собирается командой build до упаковки функции.
const { createApp } = require('../dist/create-app');

let ready;

module.exports = async (req, res) => {
  ready ??= createApp()
    .then(async (app) => {
      await app.init();
      return app.getHttpAdapter().getInstance();
    })
    .catch((e) => {
      ready = undefined; // следующий запрос попробует запустить приложение ещё раз
      throw e;
    });
  (await ready)(req, res);
};
