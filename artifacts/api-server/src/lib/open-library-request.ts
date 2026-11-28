let queue: Promise<void> = Promise.resolve();
let nextRequest = 0;

// Share pacing between interactive searches and the background ISBN worker.
export function openLibraryRequest(url: URL): Promise<unknown> {
  const request = queue.then(async () => {
    const delay = nextRequest - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    nextRequest = Date.now() + 1100;
    const response = await fetch(url, {
      headers: { "User-Agent": "MediaHub/1.0 (https://media.emmyzettergren.se)", Accept: "application/json" },
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error(`Open Library returned HTTP ${response.status}.`);
    return response.json() as Promise<unknown>;
  });
  queue = request.then(() => undefined, () => undefined);
  return request;
}
