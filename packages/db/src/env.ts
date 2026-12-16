import { config } from 'dotenv';
import { resolve } from 'node:path';

// Общий .env в корне монорепозитория
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
