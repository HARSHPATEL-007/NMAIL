/**
 * @n0va/shared/constants
 * Global constants for N0VA MAIL platform
 */

export const PROTOCOL = {
  SMTP: { PORT: 25, SECURITY: 'STARTTLS' },
  SMTPS: { PORT: 465, SECURITY: 'TLS1.3' },
  SUBMISSION: { PORT: 587, SECURITY: 'STARTTLS' },
  IMAP: { PORT: 143, SECURITY: 'STARTTLS' },
  IMAPS: { PORT: 993, SECURITY: 'TLS1.3' },
  POP3: { PORT: 110, SECURITY: 'STARTTLS' },
  POP3S: { PORT: 995, SECURITY: 'TLS1.3' },
  ACTIVESYNC: { PORT: 443, SECURITY: 'TLS1.3' },
  JMAP: { PORT: 443, SECURITY: 'TLS1.3' },
} as const;

export const STORAGE = {
  DEFAULT_USER_QUOTA_BYTES: 100 * 1024 * 1024 * 1024, // 100GB
  MAX_USER_QUOTA_BYTES: 50 * 1024 * 1024 * 1024 * 1024, // 50TB
  MAX_ATTACHMENT_SMTP: 250 * 1024 * 1024, // 250MB
  MAX_ATTACHMENT_WEB: 50 * 1024 * 1024 * 1024, // 50GB
  DEDUPLICATION_TARGET: 0.65, // 65% average dedup
  COMPRESSION_TARGET: 5, // 5:1 zstd
  ERASURE_CODING_DATA: 12,
  ERASURE_CODING_PARITY: 4,
} as const;

export const QUOTA_WARNINGS = [0.60, 0.75, 0.85, 0.95, 1.0] as const;

export const CACHE_TTL = {
  BROWSER: 3600,
  CDN: 86400,
  EDGE: 7200,
  APPLICATION: 3600,
  AI_MODEL: 172800,
} as const;

export const SECURITY = {
  KEY_ROTATION_DAYS: 15,
  PQ_KEY_ROTATION_DAYS: 30,
  SESSION_REAUTH_SECONDS: 900,
  RISK_SCORE_INTERVAL_SECONDS: 30,
  MAX_LOGIN_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
} as const;

export const SPAM_CLASSIFIER = {
  MODELS: ['transformer', 'xgboost', 'bayesian', 'neural'] as const,
  WEIGHTS: { transformer: 0.40, xgboost: 0.25, bayesian: 0.15, neural: 0.20 },
  TARGET_ACCURACY: 0.9992,
  TARGET_FALSE_POSITIVE: 0.0001,
  MAX_LATENCY_MS: 100,
  RETRAIN_FREQUENCY_DAYS: 7,
} as const;

export const TIERS = {
  FREE: {
    emails_per_day: 100,
    custom_domains: 1,
    storage_gb: 5,
    max_attachment_mb: 25,
    rules: 5,
    ai_summaries_per_day: 10,
    sla: 0,
  },
  GROWTH: {
    emails_per_day: 1000,
    custom_domains: Infinity,
    storage_gb: 50,
    max_attachment_mb: 100,
    rules: 100,
    ai_summaries_per_day: 100,
    price_per_user: 6,
    sla: 0.9999,
  },
  PRO: {
    emails_per_day: 5000,
    custom_domains: Infinity,
    storage_gb: 100,
    max_attachment_mb: 250,
    rules: 1000,
    ai_summaries_per_day: Infinity,
    price_per_user: 12,
    sla: 0.99999,
  },
  ENTERPRISE: {
    emails_per_day: 50000,
    custom_domains: Infinity,
    storage_gb: 500,
    max_attachment_mb: 50000,
    rules: Infinity,
    ai_summaries_per_day: Infinity,
    price_per_user: 20,
    sla: 0.999999,
  },
} as const;

export const ENCRYPTION = {
  AT_REST: 'AES-256-GCM',
  IN_TRANSIT: 'TLS1.3+PQ',
  IN_QUANTUM: 'CRYSTALS-Kyber-1024',
  SIGNATURE: 'CRYSTALS-Dilithium-5',
  KEY_EXCHANGE: 'X25519Kyber768',
} as const;
