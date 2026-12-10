// Types
export * from "./types";

// Overview types
export type {
  GetOverviewResponse,
  GetOverviewBucketedResponse,
  MetricResponse,
  LiveUserCountResponse,
} from "./overview";

// Events endpoints
export { fetchSiteEventCount } from "./events";
export type {
  Event,
  EventBucketedPoint,
  NewEventsResponse,
  CursorEventsResponse,
  EventName,
  EventNameStat,
  EventNameStats,
  EventTrendBucket,
  EventsOverview,
  SilentEvent,
  EventProperty,
  AutocaptureEvent,
  AutocaptureValue,
  OutboundLink,
  EventBucketedParams,
  EventPropertiesParams,
  SiteEventCountPoint,
  SiteEventCountParams,
} from "./events";

// Custom query endpoints
export { generateCustomQuery, runCustomQuery } from "./customQuery";
export type {
  CustomQueryGenerationMessage,
  CustomQueryRow,
  GenerateCustomQueryRequest,
  GenerateCustomQueryResponse,
  RunCustomQueryResponse,
} from "./customQuery";

// Goals endpoints
export { createGoal, updateGoal, deleteGoal } from "./goals";
export type {
  Goal,
  GoalType,
  GoalConfig,
  GoalDefinition,
  GoalPreview,
  GoalsSummary,
  GoalTimeSeriesPoint,
  PaginationMeta,
  GoalsResponse,
  GoalsParams,
  GoalTimeSeriesParams,
  GoalSessionsParams,
  CreateGoalParams,
  UpdateGoalParams,
} from "./goals";

// Bots types
export type {
  BotAiSummaryRow,
  BotDimensionKey,
  BotDimensionItem,
  BotDimensionParams,
  BotLayerKey,
  BotOverviewParams,
  BotPurpose,
  BotTimeSeriesParams,
  BotTimeSeriesPoint,
  GetBotAiSummaryResponse,
  GetBotOverviewResponse,
  GetBotTimeSeriesResponse,
  PaginatedBotDimensionResponse,
} from "./bots";

// Sessions endpoints
export { fetchSessions } from "./sessions";
export type {
  GetSessionsResponse,
  SessionDetails,
  SessionEvent,
  SessionEventProps,
  SessionGoal,
  SessionPageviewsAndEvents,
  SessionSort,
  SessionsSummary,
  SessionView,
  SessionViewCounts,
  LiveSessionLocation,
  SessionsParams,
  SessionDetailsParams,
} from "./sessions";

// Misc endpoints (retention, page titles, org event count)
export { fetchOrgEventCount } from "./misc";
export type {
  ProcessedRetentionData,
  RetentionMode,
  RetentionParams,
  PageTitleItem,
  PageTitlesPaginatedResponse,
  PageTitlesParams,
  OrgEventCountResponse,
  GetOrgEventCountResponse,
  OrgEventCountParams,
} from "./misc";

// Export endpoints
export { eventExportUrl, exportPdfReport, fetchEventExportCount } from "./export";
export type { EventExportCount, EventExportFormat, EventExportParams, ExportPdfParams } from "./export";
