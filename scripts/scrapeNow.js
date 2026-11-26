import 'dotenv/config';
import mongoose from 'mongoose';
import { runNow } from '../scheduler/cron.js';
import { logger } from '../utils/logger.js';

// One-off scrape from the command line. Needs its own DB connection, otherwise every
// query buffers and times out ("buffering timed out after 10000ms") and nothing is saved.
try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  logger.info('[DB] Connected to MongoDB');
  const stats = await runNow();
  logger.info(`[ScrapeNow] Done: ${JSON.stringify(stats)}`);
} catch (err) {
  logger.error(`[ScrapeNow] Failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
