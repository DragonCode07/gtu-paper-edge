export const DOWNLOAD_CONFIG = {
  archiveBaseUrl: "https://www.gtu.ac.in/api/v1/question-papers/archive",
  // GTU's bucket uses this spelling.
  syllabusBaseUrl:
    "https://s3-ap-southeast-1.amazonaws.com/gtusitecirculars/Syallbus",
  lookupTimeoutMs: 8_000,
  fetchTimeoutMs: 20_000,
  mergeFetchConcurrency: 4,
  maxSubjectsPerRequest: 5,
} as const;
