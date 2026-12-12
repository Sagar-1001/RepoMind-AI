import { connectDb, disconnectDb } from './config/db.js';
import { createScanWorker } from './modules/scanning/scan.worker.js';
import { createAnalysisWorker } from './modules/analysis/analysis.worker.js';
import { createIndexingWorker } from './modules/indexing/indexing.worker.js';
import { createReviewWorker } from './modules/review/review.worker.js';
import { createCicdWorker } from './modules/cicd/cicd.worker.js';
import { logger } from './common/logger.js';

async function main() {
  await connectDb();
  const workers = [
    createScanWorker(),
    createAnalysisWorker(),
    createIndexingWorker(),
    createReviewWorker(),
    createCicdWorker(),
  ];
  logger.info('Workers started, waiting for jobs');

  const shutdown = async (signal) => {
    logger.info(`${signal} received, closing workers`);
    await Promise.all(workers.map((w) => w.close())); // lets current jobs finish
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});