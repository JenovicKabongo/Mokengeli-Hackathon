import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import * as path from 'node:path';

/** Fresh throw-away SQLite file for the test run (prisma/test.db), then schema push. */
export default function globalSetup() {
  const root = path.resolve(__dirname, '..');
  for (const f of ['test.db', 'test.db-journal']) rmSync(path.join(root, 'prisma', f), { force: true });
  execSync('npx prisma db push --skip-generate', {
    cwd: root,
    env: { ...process.env, DATABASE_URL: 'file:./test.db', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: 'ignore',
  });
}
