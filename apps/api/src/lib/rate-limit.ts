// Isolate-local bounded rate limiting and IP normalisation helpers.

export interface Bucket {
  hits: number[];
  windowMs: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 4_000;

export function checkLocalRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      const last = b.hits[b.hits.length - 1] ?? 0;
      if (now - last >= b.windowMs) buckets.delete(k);
    }
    while (buckets.size > MAX_BUCKETS) {
      const oldest = buckets.keys().next();
      if (oldest.done) break;
      buckets.delete(oldest.value);
    }
  }
  let bucket = buckets.get(key);
  if (bucket) {
    buckets.delete(key);
  } else {
    bucket = { hits: [], windowMs };
  }
  const hits = bucket.hits;
  let kept = 0;
  for (const hit of hits) {
    if (now - hit < windowMs) {
      hits[kept] = hit;
      kept += 1;
    }
  }
  hits.length = kept;
  buckets.set(key, bucket);
  if (bucket.hits.length >= limit) return false;
  bucket.hits.push(now);
  return true;
}

function isIPv4(ip: string): boolean {
  const parts = ip.split(".");
  return (
    parts.length === 4 &&
    parts.every(
      (p) => /^\d{1,3}$/.test(p) && Number(p) <= 255 && String(Number(p)) === p,
    )
  );
}

function expandIPv6(raw: string): number[] | null {
  let ip = raw.split("%")[0] ?? "";
  if (!/^[0-9a-fA-F:.]+$/.test(ip)) return null;

  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!isIPv4(tail)) return null;
    const o = tail.split(".").map(Number);
    const hi = ((o[0] ?? 0) << 8) | (o[1] ?? 0);
    const lo = ((o[2] ?? 0) << 8) | (o[3] ?? 0);
    ip = `${ip.slice(0, lastColon + 1)}${hi.toString(16)}:${lo.toString(16)}`;
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parsePart = (s: string) => (s === "" ? [] : s.split(":"));
  const head = parsePart(halves[0] ?? "");
  const rest = halves.length === 2 ? parsePart(halves[1] ?? "") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;

  const groups = [
    ...head,
    ...Array<string>(halves.length === 2 ? missing : 0).fill("0"),
    ...rest,
  ];
  if (
    groups.length !== 8 ||
    !groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))
  ) {
    return null;
  }
  return groups.map((g) => Number.parseInt(g, 16));
}

export function normalizeIp(raw: string): string {
  const ip = raw.trim();
  if (isIPv4(ip)) return `v4:${ip}`;
  const groups = expandIPv6(ip);
  if (!groups) return `raw:${ip || "anon"}`;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    return `v4:${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
  }
  const prefix = groups
    .slice(0, 4)
    .map((g) => g.toString(16).padStart(4, "0"))
    .join(":");
  return `v6:${prefix}::/64`;
}

export function clientIpKey(headers: Headers, scope: string): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  const realIp = headers.get("x-real-ip")?.trim();
  const forwardedIp = headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .at(-1);
  const ip = cfIp || realIp || forwardedIp;
  return `${scope}:${ip ? normalizeIp(ip) : "anon"}`;
}
