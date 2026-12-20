// Runs before every E2E file. The E2E suite talks to a REAL PostgreSQL database, so it must never
// point at your development data: the database name has to end with "_test".
import { config } from 'dotenv';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

config({ path: join(__dirname, '..', '.env.test'), quiet: true });

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ??= 'e2e-secret-e2e-secret-e2e-secret-1234';
process.env.DB_HOST ??= 'localhost';
process.env.DB_PORT ??= '5432';
process.env.DB_USERNAME ??= 'postgres';
process.env.DB_PASSWORD ??= 'postgres';
process.env.DB_DATABASE ??= 'fixflow_test';
process.env.UPLOAD_DIR ??= mkdtempSync(join(tmpdir(), 'fixflow-e2e-'));

if (!/_test$/.test(process.env.DB_DATABASE)) {
  throw new Error(
    `Refusing to run E2E tests on database "${process.env.DB_DATABASE}". ` +
      'Use a separate database whose name ends with "_test" (see .env.test.example).',
  );
}
