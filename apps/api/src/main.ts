import { BillingService } from './billing/billing.service';
import { createApp } from './create-app';

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.API_PORT || process.env.PORT || 4000);
  await app.listen(port);
  console.log(`API запущен: http://localhost:${port}/api`);
  app.get(BillingService).startAutoCharge();
}

bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
