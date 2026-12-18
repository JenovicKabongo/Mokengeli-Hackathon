import { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../src/demo/seed-data';

const prisma = new PrismaClient();
seedDatabase(prisma)
  .then(() => console.log('[SEED] done'))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
