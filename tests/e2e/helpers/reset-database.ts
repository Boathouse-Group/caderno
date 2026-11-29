/**
 * Empties and migrates the end-to-end database named in DATABASE_URL, before the first app of
 * the run starts (playwright.config.ts). Playwright starts its web servers before the global
 * setup, so this runs as part of that server's command.
 */
import { resetDatabase } from '../../setup/database.ts';

await resetDatabase(process.env.DATABASE_URL, '_e2e');
