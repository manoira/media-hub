import app from "./app";
import { logger } from "./lib/logger";
import { repairBookLibrary } from "./lib/book-library-repair";
import { startOpenLibrarySync } from "./lib/open-library";
import { startLibrisSync } from "./lib/libris";
import { startCoverFill } from "./lib/book-cover-fill";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const host = process.env.API_LISTEN_HOST || undefined;

const bookRepair = await repairBookLibrary();
logger.info({ bookRepair }, "Book library duplicate repair checked");

app.listen({ port, host }, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  startOpenLibrarySync();
  startLibrisSync();
  startCoverFill();
});
