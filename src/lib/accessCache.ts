const TTL_MS = 15_000;
const MAX_ENTRIES = 500;

const entries = new Map<string, { at: number; value: unknown }>();

export function readAccessCache<T>(key: string): T | undefined {
  const hit = entries.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL_MS) {
    entries.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function writeAccessCache(key: string, value: unknown): void {
  if (entries.size >= MAX_ENTRIES) entries.clear();
  entries.set(key, { at: Date.now(), value });
}

export function clearAccessCache(): void {
  entries.clear();
}
