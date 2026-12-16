// Lightweight in-memory cache for HR system.
// Survives client-side route/page switches and automatically resets on full page refresh (F5).

const cache = new Map();
const inFlight = new Map();

/**
 * Get cached data by key, or execute fetcher() once and cache the result.
 * Concurrent calls for the same key share the same in-flight promise.
 */
export async function getCached(key, fetcher) {
  if (cache.has(key)) {
    return cache.get(key);
  }
  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(() => fetcher())
    .then((data) => {
      cache.set(key, data);
      inFlight.delete(key);
      return data;
    })
    .catch((err) => {
      inFlight.delete(key);
      throw err;
    });

  inFlight.set(key, promise);
  return promise;
}

/**
 * Invalidate a specific cache key or all keys starting with a prefix.
 */
export function invalidateCache(keyOrPrefix) {
  if (!keyOrPrefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
      cache.delete(key);
    }
  }
}
