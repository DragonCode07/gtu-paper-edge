export const TIMETABLE_CONFIG = {
  portalUrl: "https://timetable.gtu.ac.in/",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  initTimeoutMs: 8_000,
  examTimeoutMs: 15_000,
  // Large GTU result pages can send headers quickly but take longer to download.
  searchTimeoutMs: 150_000,
  maxAttempts: 2,
  searchAttempts: 1,
  retryDelayMs: 400,
  examsEdgeTtlSeconds: 900,
  semestersEdgeTtlSeconds: 900,
  searchEdgeTtlSeconds: 600,
  maxParamLength: 32,
} as const;
