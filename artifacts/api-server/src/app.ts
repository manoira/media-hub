import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { ownerGate } from "./lib/owner-session";
import { registerStaticFrontend } from "./lib/static-frontend";
import { runningInWorkers } from "./lib/workers-runtime";

function allowedOrigins(): Set<string> {
  const configured = process.env.ALLOWED_ORIGINS
    ?? "http://localhost:5174,http://127.0.0.1:5174";
  return new Set(configured.split(",").map((origin) => origin.trim()).filter(Boolean));
}

const app: Express = express();
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
const origins = allowedOrigins();
app.use(cors({
  origin(origin, callback) {
    if (!origin || origins.has(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  credentials: true,
}));
app.use("/api/books/import", express.json({ limit: "5mb" }));
app.use("/api/integrations/netflix/sync-runs", (req, res, next) => {
  express.json({ limit: "3mb" })(req, res, (error) => {
    if (!error) { next(); return; }
    const tooLarge = typeof error === "object" && error && "type" in error && (error as { type?: string }).type === "entity.too.large";
    res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? "The Netflix sync report is too large." : "The Netflix sync report could not be read.",
    });
  });
});
app.use("/api/books/:bookId/cover", (req, res, next) => {
  if (req.method !== "POST") { next(); return; }
  const type = String(req.headers["content-type"] ?? "");
  if (type.includes("application/json")) { next(); return; }
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp", "image/gif", "application/octet-stream"],
    limit: "2mb",
  })(req, res, (error) => {
    if (!error) { next(); return; }
    const tooLarge = typeof error === "object" && error && "type" in error && (error as { type?: string }).type === "entity.too.large";
    res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? "Choose an image smaller than 2 MB." : "The cover image could not be read." });
  });
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", ownerGate);
app.use("/api", router);

if (!process.env.VERCEL && !runningInWorkers() && registerStaticFrontend(app)) {
  logger.info("Serving Media Tracker frontend from static build");
}

export default app;
