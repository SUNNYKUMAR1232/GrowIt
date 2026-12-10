import { BasePayload, FeatureFlagAssignment, ScriptConfig, TrackingPayload } from "./types.js";
import { findMatchingPattern, truncateText } from "./utils.js";
import { getBotScore, getBotSignalMask } from "./botSignals.js";
import { getTrackedPathname } from "./url.js";

const FEATURE_FLAG_REQUEST_TIMEOUT_MS = 2000;

// The server's limits (services/tracker/trackingPayload.ts). A value past one
// used to fail validation, dropping the whole event. The path and query string
// are sent whole: the server matches Site Exclusions against them before it
// cuts them for storage, and a cut here could drop the parameter one names.
const MAX_REFERRER_LENGTH = 2048;
const MAX_PAGE_TITLE_LENGTH = 512;
const MAX_PROPERTIES_LENGTH = 2048;
const MAX_OUTBOUND_TEXT_LENGTH = 500;

export class Tracker {
  private config: ScriptConfig;
  private customUserId: string | null = null;
  private errorDedupeCache: Map<string, number> = new Map();
  private errorDedupeLastCleanup = 0;
  private exposedFeatureFlags = new Set<string>();
  private lastPageviewUrl: string;
  constructor(config: ScriptConfig) {
    this.config = config;
    this.lastPageviewUrl = this.getPageviewUrl();
    this.loadUserId();
  }

  private serializeFeatureFlagValue(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);

    try {
      return JSON.stringify(value);
    } catch (e) {
      return "";
    }
  }

  private isUnassignedVariant(assignment: FeatureFlagAssignment): boolean {
    return assignment.flagType === "multivariate" && typeof assignment.value !== "string";
  }

  private getFeatureFlagEventPayload(): Record<string, string> {
    const payload: Record<string, string> = {};

    for (const [key, assignment] of Object.entries(this.config.featureFlags || {})) {
      if (this.isUnassignedVariant(assignment)) continue;
      payload[key] = this.serializeFeatureFlagValue(assignment.value);
    }

    return payload;
  }

  private getCurrentUrlContext() {
    const url = new URL(window.location.href);
    const pathname = getTrackedPathname(url, this.config.trackUrlFragments);

    return {
      hostname: url.hostname,
      pathname,
      querystring: url.search,
      query: Object.fromEntries(url.searchParams.entries()),
      referrer: document.referrer,
      language: navigator.language,
      screenWidth: screen.width,
      screenHeight: screen.height,
    };
  }

  private async refreshFeatureFlags(): Promise<void> {
    if (!this.config.featureFlagsEnabled) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FEATURE_FLAG_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${this.config.analyticsHost}/site/${this.config.siteId}/feature-flags/evaluate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          anonymousId: this.config.visitorId,
          identifiedUserId: this.customUserId || undefined,
          ...this.getCurrentUrlContext(),
        }),
        mode: "cors",
        credentials: "omit",
        keepalive: true,
        signal: controller.signal,
      });

      if (!response.ok) return;
      const data = await response.json();
      this.config.featureFlags = data?.flags && typeof data.flags === "object" ? data.flags : {};
      if (data?.featureFlagsEnabled === false) {
        this.config.featureFlagsEnabled = false;
      }
    } catch (e) {
      // Feature flag refresh is best-effort and should never affect analytics collection.
    } finally {
      window.clearTimeout(timeout);
    }
  }

  private loadUserId(): void {
    try {
      const storedUserId = localStorage.getItem(`${this.config.namespace}-user-id`);
      if (storedUserId) {
        this.customUserId = storedUserId;
      }
    } catch (e) {
      // localStorage not available
    }
  }

  createBasePayload(): BasePayload | null {
    const url = new URL(window.location.href);
    let pathname = getTrackedPathname(url, this.config.trackUrlFragments);

    // Check skip patterns
    if (findMatchingPattern(pathname, this.config.skipPatterns)) {
      return null;
    }

    // Apply mask patterns
    const maskMatch = findMatchingPattern(pathname, this.config.maskPatterns);
    if (maskMatch) {
      pathname = maskMatch;
    }

    const payload: BasePayload = {
      site_id: this.config.siteId,
      hostname: url.hostname,
      pathname: pathname,
      querystring: this.config.trackQuerystring ? url.search : "",
      screenWidth: screen.width,
      screenHeight: screen.height,
      language: navigator.language,
      page_title: truncateText(document.title, MAX_PAGE_TITLE_LENGTH),
      referrer: truncateText(document.referrer, MAX_REFERRER_LENGTH),
      _bs: getBotScore(),
      _bsm: getBotSignalMask(),
    };

    if (this.customUserId) {
      payload.user_id = this.customUserId;
    }

    if (this.config.tag) {
      payload.tag = this.config.tag;
    }

    const featureFlagPayload = this.getFeatureFlagEventPayload();
    if (Object.keys(featureFlagPayload).length > 0) {
      payload.feature_flags = featureFlagPayload;
    }

    if (this.config.featureFlagsEnabled) {
      payload.visitor_id = this.config.visitorId;
    }

    return payload;
  }

  async sendTrackingData(payload: TrackingPayload): Promise<void> {
    try {
      await fetch(`${this.config.analyticsHost}/track`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        mode: "cors",
        keepalive: true,
      });
    } catch (error) {
      console.error("Failed to send tracking data:", error);
    }
  }

  track(eventType: TrackingPayload["type"], eventName: string = "", properties: Record<string, any> = {}): void {
    if (eventType === "custom_event" && (!eventName || typeof eventName !== "string")) {
      console.error("Event name is required and must be a string for custom events");
      return;
    }

    const basePayload = this.createBasePayload();
    if (!basePayload) {
      return; // Skip tracking
    }

    const typesWithProperties = [
      "custom_event",
      "outbound",
      "error",
      "button_click",
      "copy",
      "form_submit",
      "input_change",
    ];
    const payload: TrackingPayload = {
      ...basePayload,
      type: eventType,
      event_name: eventName,
      properties: typesWithProperties.includes(eventType) ? JSON.stringify(properties) : undefined,
    };

    this.sendTrackingData(payload);
  }

  trackPageview(): void {
    this.lastPageviewUrl = this.getPageviewUrl();
    this.track("pageview");
  }

  trackPageviewIfUrlChanged(): void {
    if (this.getPageviewUrl() !== this.lastPageviewUrl) {
      this.trackPageview();
    }
  }

  private getPageviewUrl(): string {
    const url = new URL(window.location.href);
    return JSON.stringify([
      url.hostname,
      getTrackedPathname(url, this.config.trackUrlFragments),
      this.config.trackQuerystring ? url.search : "",
    ]);
  }

  trackEvent(name: string, properties: Record<string, any> = {}): void {
    this.track("custom_event", name, properties);
  }

  getFeatureFlag<T = unknown>(key: string, fallback?: T): T {
    const assignment = this.config.featureFlags?.[key];

    if (!assignment || this.isUnassignedVariant(assignment)) {
      return fallback as T;
    }

    const exposureKey = `${key}:${assignment.version}:${this.serializeFeatureFlagValue(assignment.value)}`;
    if (!this.exposedFeatureFlags.has(exposureKey)) {
      this.exposedFeatureFlags.add(exposureKey);
      this.trackEvent("feature_flag_exposure", {
        key,
        value: this.serializeFeatureFlagValue(assignment.value),
        version: assignment.version,
        reason: assignment.reason,
      });
    }

    return assignment.value as T;
  }

  getFeatureFlags(): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(this.config.featureFlags || {})
        .filter(([, assignment]) => !this.isUnassignedVariant(assignment))
        .map(([key, assignment]) => [key, assignment.value])
    );
  }

  getFeatureFlagPayload<T = unknown>(key: string, fallback?: T): T {
    const assignment = this.config.featureFlags?.[key];

    if (!assignment || assignment.payload === undefined) {
      return fallback as T;
    }

    return assignment.payload as T;
  }

  getFeatureFlagPayloads(): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(this.config.featureFlags || {})
        .filter(([, assignment]) => assignment.payload !== undefined)
        .map(([key, assignment]) => [key, assignment.payload])
    );
  }

  trackOutbound(url: string, text: string = "", target: string = "_self"): void {
    // A link wrapping a whole card carries all of its text, and the serialized
    // properties must fit the server's limit. Text goes first; a URL still too
    // long is cut by the overflow, which stays a parseable URL.
    const properties = { url, text: truncateText(text, MAX_OUTBOUND_TEXT_LENGTH), target };
    const overflow = JSON.stringify(properties).length - MAX_PROPERTIES_LENGTH;
    if (overflow > 0) {
      properties.url = truncateText(url, Math.max(0, url.length - overflow));
    }
    this.track("outbound", "", properties);
  }

  // Handle page changes for SPA
  onPageChange(): void {}

  // Cleanup
  cleanup(): void {}
}
