export { MailServer, type MailServerConfig } from './server/index.js';
export { createSMTPServer, OutboundSMTP, type SMTPConfig } from './smtp/index.js';
export { MessageProcessor, type ProcessingResult, type InboundContext } from './processing/index.js';
export { MongoDBStorage, type MongoDBConfig, type StorageAdapter, type StorageQuery } from './storage/index.js';
export { SearchEngine, type SearchOptions, type SearchResult, type SearchFacets } from './search/index.js';
export { SecurityEngine, type ThreatLevel, type ScanTarget, type ScanResult, type SecurityContext } from './security/index.js';
export { logger } from './logger.js';
