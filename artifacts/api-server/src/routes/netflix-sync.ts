import { Router, type IRouter, type Request, type Response } from "express";
import { isOwnerRequest } from "../lib/owner-session";
import {
  NetflixSyncValidationError,
  parseNetflixSyncRun,
  readTitleNetflixSync,
  upsertNetflixSyncRun,
  type NetflixMediaType,
} from "../lib/netflix-sync";

const router: IRouter = Router();

async function requireOwnerSession(req: Request, res: Response): Promise<boolean> {
  if (await isOwnerRequest(req)) return true;
  res.status(401).json({ error: "Sign in to continue." });
  return false;
}

function parseMediaParams(mediaType: string, tmdbIdRaw: string): { mediaType: NetflixMediaType; tmdbId: number } | null {
  if (mediaType !== "tv" && mediaType !== "movie") return null;
  const tmdbId = Number(tmdbIdRaw);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  return { mediaType, tmdbId };
}

router.post("/integrations/netflix/sync-runs", async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  if (!(await requireOwnerSession(req, res))) return;
  try {
    const input = parseNetflixSyncRun(req.body);
    const saved = await upsertNetflixSyncRun(input);
    res.json({ ok: true, id: saved.id });
  } catch (error) {
    if (error instanceof NetflixSyncValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Netflix sync run store failed");
    res.status(500).json({ error: "The Netflix sync report could not be stored." });
  }
});

router.get("/media/:mediaType/:tmdbId/netflix-sync", async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  if (!(await requireOwnerSession(req, res))) return;
  const params = parseMediaParams(String(req.params.mediaType), String(req.params.tmdbId));
  if (!params) {
    res.status(400).json({ error: "Use media type movie or tv and a positive TMDB id." });
    return;
  }
  try {
    res.json(await readTitleNetflixSync(params.mediaType, params.tmdbId));
  } catch (error) {
    req.log.error({ err: error }, "Netflix sync status lookup failed");
    res.status(500).json({ error: "Netflix sync status could not be loaded." });
  }
});

export default router;
