import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { logger } from './logger.js';

declare global {
  var prisma: PrismaClient | undefined;
  var pgPool: pg.Pool | undefined;
}

const pool =
  global.pgPool ||
  new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: Math.max(2, parseInt(process.env.DB_POOL_MAX || '20', 10) || 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  });

pool.on('error', (err) => {
  logger.error('Erro inesperado em conexão ociosa do PostgreSQL', { error: err.message });
});

if (process.env.NODE_ENV !== 'production') {
  global.pgPool = pool;
}

const adapter = new PrismaPg(pool);

export const prisma = global.prisma || new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') {
  global.prisma = prisma;
}

export async function closePrisma(): Promise<void> {
  await prisma.$disconnect();
  await pool.end();
}

export default prisma;
