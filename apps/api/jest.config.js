/** Флаг --experimental-vm-modules в скрипте test нужен pdf-parse: он подгружает свой модуль через import(). */
/** Тесты API. Нужна база из DATABASE_URL с применёнными миграциями и сидом. */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
  setupFilesAfterEnv: ['<rootDir>/test/storage-setup.ts'],
  testTimeout: 30000,
};
