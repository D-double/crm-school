/**
 * Без ключей хранилища (GitHub Actions) файлы лежат в памяти теста: индексация документов и чат проверяются,
 * а само Neon Object Storage — только там, где заданы AWS_* (neon-services.e2e.test.ts).
 */
import '../src/env';
import { StorageService } from '../src/storage/storage.service';

if (!process.env.AWS_ENDPOINT_URL_S3) {
  const files = new Map<string, Uint8Array>();
  jest.spyOn(StorageService.prototype, 'put').mockImplementation(async (key, body) => void files.set(key, body));
  jest.spyOn(StorageService.prototype, 'getBytes').mockImplementation(async (key) => files.get(key) ?? new Uint8Array());
  jest.spyOn(StorageService.prototype, 'delete').mockImplementation(async (key) => void files.delete(key));
}
