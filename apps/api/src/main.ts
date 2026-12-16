import { createApp } from './create-app';

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`API запущен: http://localhost:${port}/api`);
}

bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
