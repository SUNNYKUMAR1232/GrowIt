"use strict";
(() => {
  // utils.ts
  function patternToRegex(pattern) {
    const REGEX_PREFIX = "re:";
    if (pattern.startsWith(REGEX_PREFIX)) {
      const rawRegex = pattern.slice(REGEX_PREFIX.length);
      if (!rawRegex) {
        throw new Error("Empty regex pattern");
      }
      return new RegExp(rawRegex);
    }
    const DOUBLE_WILDCARD_TOKEN = "__DOUBLE_ASTERISK_TOKEN__";
    const SINGLE_WILDCARD_TOKEN = "__SINGLE_ASTERISK_TOKEN__";
    let tokenized = pattern.replace(/\*\*/g, DOUBLE_WILDCARD_TOKEN).replace(/\*/g, SINGLE_WILDCARD_TOKEN);
    let escaped = tokenized.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    escaped = escaped.replace(new RegExp(`/${DOUBLE_WILDCARD_TOKEN}/`, "g"), "/(?:.+/)?");
    escaped = escaped.replace(new RegExp(DOUBLE_WILDCARD_TOKEN, "g"), ".*");
    escaped = escaped.replace(/\//g, "\\/");
    let regexPattern = escaped.replace(new RegExp(SINGLE_WILDCARD_TOKEN, "g"), "[^/]+");
    return new RegExp("^" + regexPattern + "$");
  }
  function findMatchingPattern(path, patterns) {
    for (const pattern of patterns) {
      try {
        const regex = patternToRegex(pattern);
        if (regex.test(path)) {
          return pattern;
        }
      } catch (e) {
        console.error(`Invalid pattern: ${pattern}`, e);
      }
    }
    return null;
  }
  function debounce(func, wait) {
    let timeout = null;
    return (...args) => {
      if (timeout) {
        clearTimeout(timeout);
      }
      timeout = setTimeout(() => func(...args), wait);
    };
  }
  function isOutboundLink(url) {
    try {
      const currentHost = window.location.hostname;
      const linkHost = new URL(url).hostname;
      return linkHost !== currentHost && linkHost !== "";
    } catch (e) {
      return false;
    }
  }
  function truncateText(value, maxLength) {
    if (value.length <= maxLength) return value;
    const lastCode = value.charCodeAt(maxLength - 1);
    return value.slice(0, lastCode >= 55296 && lastCode <= 56319 ? maxLength - 1 : maxLength);
  }
  function parseJsonSafely(value, fallback) {
    if (!value) return fallback;
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(fallback) && !Array.isArray(parsed) ? fallback : parsed;
    } catch (e) {
      console.error("Error parsing JSON:", e);
      return fallback;
    }
  }

  // url.ts
  function getTrackedPathname(url, trackUrlFragments = false) {
    if (url.hash.startsWith("#/")) {
      return url.hash.substring(1);
    }
    if (url.hash.startsWith("#!/")) {
      return url.hash.substring(2);
    }
    return url.pathname + (trackUrlFragments ? url.hash : "");
  }

  // config.ts
  var FEATURE_FLAG_REQUEST_TIMEOUT_MS = 2e3;
  function createVisitorId() {
    try {
      if (crypto?.randomUUID) {
        return crypto.randomUUID();
      }
    } catch (e) {
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  var MAX_VISITOR_ID_LENGTH = 64;
  function getOrCreateVisitorId(namespace) {
    const key = `${namespace}-visitor-id`;
    try {
      const stored = localStorage.getItem(key);
      if (stored && stored.length <= MAX_VISITOR_ID_LENGTH) return stored;
      const visitorId = createVisitorId();
      localStorage.setItem(key, visitorId);
      return visitorId;
    } catch (e) {
      return createVisitorId();
    }
  }
  function getIdentifiedUserId(namespace) {
    try {
      return localStorage.getItem(`${namespace}-user-id`) || void 0;
    } catch (e) {
      return void 0;
    }
  }
  async function fetchFeatureFlags(analyticsHost, siteId, namespace, visitorId, trackUrlFragments) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FEATURE_FLAG_REQUEST_TIMEOUT_MS);
    try {
      const url = new URL(window.location.href);
      const response = await fetch(`${analyticsHost}/site/${siteId}/feature-flags/evaluate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "omit",
        signal: controller.signal,
        body: JSON.stringify({
          anonymousId: visitorId,
          identifiedUserId: getIdentifiedUserId(namespace),
          hostname: url.hostname,
          pathname: getTrackedPathname(url, trackUrlFragments),
          querystring: url.search,
          query: Object.fromEntries(url.searchParams.entries()),
          referrer: document.referrer,
          language: navigator.language,
          screenWidth: screen.width,
          screenHeight: screen.height
        })
      });
      if (!response.ok) {
        return { enabled: true, flags: {} };
      }
      const data = await response.json();
      return {
        enabled: data?.featureFlagsEnabled !== false,
        flags: data?.flags && typeof data.flags === "object" ? data.flags : {}
      };
    } catch (e) {
      return { enabled: true, flags: {} };
    } finally {
      window.clearTimeout(timeout);
    }
  }
  function getSiteIdFromSrc(src) {
    try {
      const url = new URL(src, window.location.href);
      return url.searchParams.get("siteId") || url.searchParams.get("site-id") || url.searchParams.get("site_id");
    } catch (e) {
      return null;
    }
  }
  async function parseScriptConfig(scriptTag) {
    const src = scriptTag.getAttribute("src");
    if (!src) {
      console.error("Script src attribute is missing");
      return null;
    }
    const analyticsHost = src.split("/script.js")[0];
    if (!analyticsHost) {
      console.error("Please provide a valid analytics host");
      return null;
    }
    const siteId = getSiteIdFromSrc(src) || scriptTag.getAttribute("data-site-id") || scriptTag.getAttribute("site-id");
    if (!siteId) {
      console.error("Please provide a valid site ID using the ?siteId= query parameter or the data-site-id attribute");
      return null;
    }
    const namespace = scriptTag.getAttribute("data-namespace") || "rybbit";
    const visitorId = createVisitorId();
    const skipPatterns = parseJsonSafely(scriptTag.getAttribute("data-skip-patterns"), []);
    const maskPatterns = parseJsonSafely(scriptTag.getAttribute("data-mask-patterns"), []);
    const sessionReplayMaskTextSelectors = parseJsonSafely(
      scriptTag.getAttribute("data-replay-mask-text-selectors"),
      []
    );
    const debounceDuration = scriptTag.getAttribute("data-debounce") ? Math.max(0, parseInt(scriptTag.getAttribute("data-debounce"))) : 500;
    const sessionReplayBatchSize = scriptTag.getAttribute("data-replay-batch-size") ? Math.max(1, parseInt(scriptTag.getAttribute("data-replay-batch-size"))) : 250;
    const sessionReplayBatchInterval = scriptTag.getAttribute("data-replay-batch-interval") ? Math.max(1e3, parseInt(scriptTag.getAttribute("data-replay-batch-interval"))) : 5e3;
    const sessionReplayBlockClass = scriptTag.getAttribute("data-replay-block-class") || void 0;
    const sessionReplayBlockSelector = scriptTag.getAttribute("data-replay-block-selector") || void 0;
    const sessionReplayIgnoreClass = scriptTag.getAttribute("data-replay-ignore-class") || void 0;
    const sessionReplayIgnoreSelector = scriptTag.getAttribute("data-replay-ignore-selector") || void 0;
    const sessionReplayMaskTextClass = scriptTag.getAttribute("data-replay-mask-text-class") || void 0;
    const maskAllInputsAttr = scriptTag.getAttribute("data-replay-mask-all-inputs");
    const sessionReplayMaskAllInputs = maskAllInputsAttr !== null ? maskAllInputsAttr !== "false" : void 0;
    const maskInputOptionsAttr = scriptTag.getAttribute("data-replay-mask-input-options");
    const sessionReplayMaskInputOptions = maskInputOptionsAttr ? parseJsonSafely(maskInputOptionsAttr, { password: true, email: true }) : void 0;
    const collectFontsAttr = scriptTag.getAttribute("data-replay-collect-fonts");
    const sessionReplayCollectFonts = collectFontsAttr !== null ? collectFontsAttr !== "false" : void 0;
    const samplingAttr = scriptTag.getAttribute("data-replay-sampling");
    const sessionReplaySampling = samplingAttr ? parseJsonSafely(samplingAttr, {}) : void 0;
    const slimDOMAttr = scriptTag.getAttribute("data-replay-slim-dom-options");
    const sessionReplaySlimDOMOptions = slimDOMAttr ? parseJsonSafely(slimDOMAttr, {}) : void 0;
    const sampleRateAttr = scriptTag.getAttribute("data-replay-sample-rate");
    const sessionReplaySampleRate = sampleRateAttr ? Math.min(100, Math.max(0, parseInt(sampleRateAttr, 10))) : void 0;
    const tag = scriptTag.getAttribute("data-tag") || "";
    const defaultConfig = {
      namespace,
      analyticsHost,
      siteId,
      visitorId,
      debounceDuration,
      sessionReplayBatchSize,
      sessionReplayBatchInterval,
      sessionReplayMaskTextSelectors,
      skipPatterns,
      maskPatterns,
      // Default all tracking to true initially (will be updated from API)
      autoTrackPageview: true,
      autoTrackSpa: true,
      trackQuerystring: true,
      trackUrlFragments: false,
      trackOutbound: true,
      enableWebVitals: false,
      trackErrors: false,
      enableSessionReplay: false,
      trackButtonClicks: false,
      trackCopy: false,
      trackFormInteractions: false,
      tag,
      featureFlagsEnabled: false,
      featureFlags: {},
      // rrweb session replay options (undefined means use rrweb defaults)
      sessionReplayBlockClass,
      sessionReplayBlockSelector,
      sessionReplayIgnoreClass,
      sessionReplayIgnoreSelector,
      sessionReplayMaskTextClass,
      sessionReplayMaskAllInputs,
      sessionReplayMaskInputOptions,
      sessionReplayCollectFonts,
      sessionReplaySampling,
      sessionReplaySlimDOMOptions,
      sessionReplaySampleRate
    };
    let resolvedConfig = defaultConfig;
    try {
      const configUrl = `${analyticsHost}/site/tracking-config/${siteId}`;
      const response = await fetch(configUrl, {
        method: "GET",
        // Include credentials if needed for authentication
        credentials: "omit"
      });
      if (response.ok) {
        const apiConfig = await response.json();
        resolvedConfig = {
          ...defaultConfig,
          // Map API field names to script config field names
          autoTrackPageview: apiConfig.trackInitialPageView ?? defaultConfig.autoTrackPageview,
          autoTrackSpa: apiConfig.trackSpaNavigation ?? defaultConfig.autoTrackSpa,
          trackQuerystring: apiConfig.trackUrlParams ?? defaultConfig.trackQuerystring,
          trackUrlFragments: apiConfig.trackUrlFragments ?? defaultConfig.trackUrlFragments,
          trackOutbound: apiConfig.trackOutbound ?? defaultConfig.trackOutbound,
          enableWebVitals: apiConfig.webVitals ?? defaultConfig.enableWebVitals,
          trackErrors: apiConfig.trackErrors ?? defaultConfig.trackErrors,
          enableSessionReplay: apiConfig.sessionReplay ?? defaultConfig.enableSessionReplay,
          trackButtonClicks: apiConfig.trackButtonClicks ?? defaultConfig.trackButtonClicks,
          trackCopy: apiConfig.trackCopy ?? defaultConfig.trackCopy,
          trackFormInteractions: apiConfig.trackFormInteractions ?? defaultConfig.trackFormInteractions,
          featureFlagsEnabled: apiConfig.featureFlagsEnabled === true
        };
      } else {
        console.warn("Failed to fetch tracking config from API, using defaults");
      }
    } catch (error) {
      console.warn("Error fetching tracking config:", error);
    }
    if (resolvedConfig.featureFlagsEnabled) {
      resolvedConfig.visitorId = getOrCreateVisitorId(namespace);
      const result = await fetchFeatureFlags(
        analyticsHost,
        siteId,
        namespace,
        resolvedConfig.visitorId,
        resolvedConfig.trackUrlFragments
      );
      resolvedConfig.featureFlagsEnabled = result.enabled;
      resolvedConfig.featureFlags = result.flags;
    }
    return resolvedConfig;
  }

  // ../../../shared/src/botSignalContract.ts
  var CLIENT_BOT_SIGNAL_MASKS = {
    automationApi: 1 << 0,
    zeroOuterDimensions: 1 << 1,
    missingChrome: 1 << 2,
    swiftShader: 1 << 3,
    emptyPlugins: 1 << 4,
    defaultViewport800x600: 1 << 5,
    defaultViewport1024x768: 1 << 6,
    impossibleDimensions: 1 << 7,
    outerDimensionsWeird: 1 << 8,
    pluginApiAbsence: 1 << 9,
    defaultViewport1280x1200: 1 << 10,
    squareScreen: 1 << 11,
    missingScreenDimensions: 1 << 12
  };
  var CLIENT_BOT_SIGNAL_NAMES = Object.keys(CLIENT_BOT_SIGNAL_MASKS);
  var CLIENT_BOT_SIGNAL_WEIGHTS = {
    automationApi: 3,
    zeroOuterDimensions: 2,
    missingChrome: 1,
    swiftShader: 1,
    emptyPlugins: 1,
    defaultViewport800x600: 3,
    defaultViewport1024x768: 3,
    impossibleDimensions: 3,
    outerDimensionsWeird: 2,
    pluginApiAbsence: 0,
    defaultViewport1280x1200: 3,
    squareScreen: 3,
    missingScreenDimensions: 1
  };
  var ALL_CLIENT_BOT_SIGNAL_BITS = CLIENT_BOT_SIGNAL_NAMES.reduce(
    (mask, name) => mask | CLIENT_BOT_SIGNAL_MASKS[name],
    0
  );
  var STRONG_CLIENT_BOT_SIGNAL_BITS = CLIENT_BOT_SIGNAL_MASKS.automationApi | CLIENT_BOT_SIGNAL_MASKS.impossibleDimensions | CLIENT_BOT_SIGNAL_MASKS.defaultViewport800x600 | CLIENT_BOT_SIGNAL_MASKS.defaultViewport1024x768 | CLIENT_BOT_SIGNAL_MASKS.defaultViewport1280x1200 | CLIENT_BOT_SIGNAL_MASKS.squareScreen;
  var MAX_CLIENT_BOT_SCORE = 10;
  var MIN_PLAUSIBLE_SCREEN_DIMENSION = 200;
  var MAX_PLAUSIBLE_SCREEN_DIMENSION = 8192;
  var IMPLAUSIBLE_DESKTOP_VIEWPORTS = [
    { width: 800, height: 600, signal: "defaultViewport800x600" },
    { width: 1024, height: 768, signal: "defaultViewport1024x768" },
    { width: 1280, height: 1200, signal: "defaultViewport1280x1200" }
  ];
  function isPlausibleScreenDimensions(width, height) {
    return Number.isFinite(width) && Number.isFinite(height) && width >= MIN_PLAUSIBLE_SCREEN_DIMENSION && height >= MIN_PLAUSIBLE_SCREEN_DIMENSION && width <= MAX_PLAUSIBLE_SCREEN_DIMENSION && height <= MAX_PLAUSIBLE_SCREEN_DIMENSION;
  }
  function isDesktopUserAgent(userAgent) {
    return /Windows NT|Macintosh|X11|Linux x86_64/.test(userAgent) && !/Mobile|Android|iPhone|iPad/.test(userAgent);
  }
  function getScreenDimensionSignals(width, height, userAgent) {
    if (!isPlausibleScreenDimensions(width, height)) {
      return ["impossibleDimensions"];
    }
    const signals = [];
    if (width === height) {
      signals.push("squareScreen");
    }
    if (isDesktopUserAgent(userAgent)) {
      for (const viewport of IMPLAUSIBLE_DESKTOP_VIEWPORTS) {
        if (width === viewport.width && height === viewport.height) {
          signals.push(viewport.signal);
        }
      }
    }
    return signals;
  }

  // botSignals.ts
  var cachedBotSignals = null;
  function getBotScore() {
    return getBotSignals().score;
  }
  function getBotSignalMask() {
    return getBotSignals().mask;
  }
  function isPrerendering() {
    return document.prerendering === true;
  }
  function getBotSignals() {
    if (isPrerendering()) {
      return calculateBotSignals();
    }
    cachedBotSignals ?? (cachedBotSignals = calculateBotSignals());
    return cachedBotSignals;
  }
  function calculateBotSignals() {
    let score = 0;
    let mask = 0;
    function addSignal(name) {
      const signalMask = CLIENT_BOT_SIGNAL_MASKS[name];
      if ((mask & signalMask) !== 0) {
        return;
      }
      mask |= signalMask;
      score += CLIENT_BOT_SIGNAL_WEIGHTS[name];
    }
    try {
      const userAgent = navigator.userAgent;
      const isChromeLike = /Chrome\//.test(userAgent) && !/\bwv\b|; wv\)/.test(userAgent);
      const screenWidth = Number(window.screen?.width);
      const screenHeight = Number(window.screen?.height);
      const outerWidth = Number(window.outerWidth);
      const outerHeight = Number(window.outerHeight);
      const innerWidth = Number(window.innerWidth);
      const innerHeight = Number(window.innerHeight);
      const automationGlobalNames = [
        "__webdriver_evaluate",
        "__selenium_evaluate",
        "__webdriver_script_function",
        "__webdriver_script_func",
        "__webdriver_script_fn",
        "__fxdriver_evaluate",
        "__driver_unwrapped",
        "__webdriver_unwrapped",
        "__driver_evaluate",
        "__selenium_unwrapped",
        "__fxdriver_unwrapped",
        "_phantom",
        "callPhantom",
        "__nightmare",
        "domAutomation",
        "domAutomationController"
      ];
      const hasAutomationGlobal = automationGlobalNames.some((name) => name in window || name in document);
      if (navigator.webdriver === true || hasAutomationGlobal) {
        addSignal("automationApi");
      }
      if ((outerHeight === 0 || outerWidth === 0) && !isPrerendering()) {
        addSignal("zeroOuterDimensions");
      }
      for (const signal of getScreenDimensionSignals(screenWidth, screenHeight, userAgent)) {
        addSignal(signal);
      }
      if (Number.isFinite(outerWidth) && Number.isFinite(outerHeight) && Number.isFinite(innerWidth) && Number.isFinite(innerHeight) && outerWidth > 0 && outerHeight > 0 && innerWidth > 0 && innerHeight > 0 && (outerWidth + 8 < innerWidth || outerHeight + 8 < innerHeight)) {
        addSignal("outerDimensionsWeird");
      }
      let hasPluginOrApiAbsence = false;
      if (!window.chrome && isChromeLike) {
        addSignal("missingChrome");
        hasPluginOrApiAbsence = true;
      }
      try {
        const canvas = document.createElement("canvas");
        const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
        if (gl) {
          try {
            const rendererParts = [];
            const rendererRaw = gl.getParameter(gl.RENDERER);
            if (typeof rendererRaw === "string") {
              rendererParts.push(rendererRaw);
            }
            try {
              const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
              if (debugInfo) {
                const unmaskedRaw = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
                if (typeof unmaskedRaw === "string") {
                  rendererParts.push(unmaskedRaw);
                }
              }
            } catch {
            }
            if (rendererParts.join(" ").toLowerCase().includes("swiftshader")) {
              addSignal("swiftShader");
            }
          } finally {
            releaseWebGlContext(canvas, gl);
          }
        }
      } catch {
      }
      if ((!navigator.plugins || navigator.plugins.length === 0) && isChromeLike) {
        addSignal("emptyPlugins");
        hasPluginOrApiAbsence = true;
      }
      if (hasPluginOrApiAbsence) {
        addSignal("pluginApiAbsence");
      }
    } catch (e) {
    }
    return {
      score: Math.min(score, MAX_CLIENT_BOT_SCORE),
      mask
    };
  }
  function releaseWebGlContext(canvas, gl) {
    try {
      const loseContextExt = gl.getExtension("WEBGL_lose_context");
      loseContextExt?.loseContext?.();
    } catch {
    }
    canvas.width = 0;
    canvas.height = 0;
  }

  // tracking.ts
  var FEATURE_FLAG_REQUEST_TIMEOUT_MS2 = 2e3;
  var MAX_REFERRER_LENGTH = 2048;
  var MAX_PAGE_TITLE_LENGTH = 512;
  var MAX_PROPERTIES_LENGTH = 2048;
  var MAX_OUTBOUND_TEXT_LENGTH = 500;
  var Tracker = class {
    constructor(config) {
      this.customUserId = null;
      this.errorDedupeCache = /* @__PURE__ */ new Map();
      this.errorDedupeLastCleanup = 0;
      this.exposedFeatureFlags = /* @__PURE__ */ new Set();
      this.config = config;
      this.lastPageviewUrl = this.getPageviewUrl();
      this.loadUserId();
    }
    serializeFeatureFlagValue(value) {
      if (value === null || value === void 0) return "";
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
      try {
        return JSON.stringify(value);
      } catch (e) {
        return "";
      }
    }
    isUnassignedVariant(assignment) {
      return assignment.flagType === "multivariate" && typeof assignment.value !== "string";
    }
    getFeatureFlagEventPayload() {
      const payload = {};
      for (const [key, assignment] of Object.entries(this.config.featureFlags || {})) {
        if (this.isUnassignedVariant(assignment)) continue;
        payload[key] = this.serializeFeatureFlagValue(assignment.value);
      }
      return payload;
    }
    getCurrentUrlContext() {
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
        screenHeight: screen.height
      };
    }
    async refreshFeatureFlags() {
      if (!this.config.featureFlagsEnabled) return;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), FEATURE_FLAG_REQUEST_TIMEOUT_MS2);
      try {
        const response = await fetch(`${this.config.analyticsHost}/site/${this.config.siteId}/feature-flags/evaluate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            anonymousId: this.config.visitorId,
            identifiedUserId: this.customUserId || void 0,
            ...this.getCurrentUrlContext()
          }),
          mode: "cors",
          credentials: "omit",
          keepalive: true,
          signal: controller.signal
        });
        if (!response.ok) return;
        const data = await response.json();
        this.config.featureFlags = data?.flags && typeof data.flags === "object" ? data.flags : {};
        if (data?.featureFlagsEnabled === false) {
          this.config.featureFlagsEnabled = false;
        }
      } catch (e) {
      } finally {
        window.clearTimeout(timeout);
      }
    }
    loadUserId() {
      try {
        const storedUserId = localStorage.getItem(`${this.config.namespace}-user-id`);
        if (storedUserId) {
          this.customUserId = storedUserId;
        }
      } catch (e) {
      }
    }
    createBasePayload() {
      const url = new URL(window.location.href);
      let pathname = getTrackedPathname(url, this.config.trackUrlFragments);
      if (findMatchingPattern(pathname, this.config.skipPatterns)) {
        return null;
      }
      const maskMatch = findMatchingPattern(pathname, this.config.maskPatterns);
      if (maskMatch) {
        pathname = maskMatch;
      }
      const payload = {
        site_id: this.config.siteId,
        hostname: url.hostname,
        pathname,
        querystring: this.config.trackQuerystring ? url.search : "",
        screenWidth: screen.width,
        screenHeight: screen.height,
        language: navigator.language,
        page_title: truncateText(document.title, MAX_PAGE_TITLE_LENGTH),
        referrer: truncateText(document.referrer, MAX_REFERRER_LENGTH),
        _bs: getBotScore(),
        _bsm: getBotSignalMask()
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
    async sendTrackingData(payload) {
      try {
        await fetch(`${this.config.analyticsHost}/track`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload),
          mode: "cors",
          keepalive: true
        });
      } catch (error) {
        console.error("Failed to send tracking data:", error);
      }
    }
    track(eventType, eventName = "", properties = {}) {
      if (eventType === "custom_event" && (!eventName || typeof eventName !== "string")) {
        console.error("Event name is required and must be a string for custom events");
        return;
      }
      const basePayload = this.createBasePayload();
      if (!basePayload) {
        return;
      }
      const typesWithProperties = [
        "custom_event",
        "outbound",
        "error",
        "button_click",
        "copy",
        "form_submit",
        "input_change"
      ];
      const payload = {
        ...basePayload,
        type: eventType,
        event_name: eventName,
        properties: typesWithProperties.includes(eventType) ? JSON.stringify(properties) : void 0
      };
      this.sendTrackingData(payload);
    }
    trackPageview() {
      this.lastPageviewUrl = this.getPageviewUrl();
      this.track("pageview");
    }
    trackPageviewIfUrlChanged() {
      if (this.getPageviewUrl() !== this.lastPageviewUrl) {
        this.trackPageview();
      }
    }
    getPageviewUrl() {
      const url = new URL(window.location.href);
      return JSON.stringify([
        url.hostname,
        getTrackedPathname(url, this.config.trackUrlFragments),
        this.config.trackQuerystring ? url.search : ""
      ]);
    }
    trackEvent(name, properties = {}) {
      this.track("custom_event", name, properties);
    }
    getFeatureFlag(key, fallback) {
      const assignment = this.config.featureFlags?.[key];
      if (!assignment || this.isUnassignedVariant(assignment)) {
        return fallback;
      }
      const exposureKey = `${key}:${assignment.version}:${this.serializeFeatureFlagValue(assignment.value)}`;
      if (!this.exposedFeatureFlags.has(exposureKey)) {
        this.exposedFeatureFlags.add(exposureKey);
        this.trackEvent("feature_flag_exposure", {
          key,
          value: this.serializeFeatureFlagValue(assignment.value),
          version: assignment.version,
          reason: assignment.reason
        });
      }
      return assignment.value;
    }
    getFeatureFlags() {
      return Object.fromEntries(
        Object.entries(this.config.featureFlags || {}).filter(([, assignment]) => !this.isUnassignedVariant(assignment)).map(([key, assignment]) => [key, assignment.value])
      );
    }
    getFeatureFlagPayload(key, fallback) {
      const assignment = this.config.featureFlags?.[key];
      if (!assignment || assignment.payload === void 0) {
        return fallback;
      }
      return assignment.payload;
    }
    getFeatureFlagPayloads() {
      return Object.fromEntries(
        Object.entries(this.config.featureFlags || {}).filter(([, assignment]) => assignment.payload !== void 0).map(([key, assignment]) => [key, assignment.payload])
      );
    }
    trackOutbound(url, text = "", target = "_self") {
      const properties = { url, text: truncateText(text, MAX_OUTBOUND_TEXT_LENGTH), target };
      const overflow = JSON.stringify(properties).length - MAX_PROPERTIES_LENGTH;
      if (overflow > 0) {
        properties.url = truncateText(url, Math.max(0, url.length - overflow));
      }
      this.track("outbound", "", properties);
    }
    // Handle page changes for SPA
    onPageChange() {
    }
    // Cleanup
    cleanup() {
    }
  };

  // index.ts
  function hasOptedOut(optOutKey) {
    if (window.__RYBBIT_OPTOUT__) return true;
    try {
      return localStorage.getItem(optOutKey) !== null;
    } catch {
      return false;
    }
  }
  (async function() {
    const scriptTag = document.currentScript || document.querySelector('script[src*="/script.js"]');
    if (!scriptTag) {
      console.error("Could not find current script tag");
      return;
    }
    const namespace = scriptTag.getAttribute("data-namespace") || "rybbit";
    const optOutKey = `disable-${namespace}`;
    if (hasOptedOut(optOutKey)) {
      window[namespace] = {
        pageview: () => {
        },
        event: () => {
        },
        error: () => {
        },
        trackOutbound: () => {
        },
        identify: () => {
        },
        setTraits: () => {
        },
        clearUserId: () => {
        },
        getUserId: () => null,
        flag: (_key, fallback) => fallback,
        flagPayload: (_key, fallback) => fallback,
        flags: () => ({}),
        flagPayloads: () => ({}),
        onReady: () => {
        },
        startSessionReplay: () => {
        },
        stopSessionReplay: () => {
        },
        isSessionReplayActive: () => false
      };
      return;
    }
    const earlyQueue = [];
    const queueMethod = (method) => (...args) => {
      earlyQueue.push([method, args]);
    };
    window[namespace] = {
      pageview: queueMethod("pageview"),
      event: queueMethod("event"),
      error: queueMethod("error"),
      trackOutbound: queueMethod("trackOutbound"),
      identify: queueMethod("identify"),
      setTraits: queueMethod("setTraits"),
      clearUserId: queueMethod("clearUserId"),
      getUserId: () => null,
      flag: (_key, fallback) => fallback,
      flagPayload: (_key, fallback) => fallback,
      flags: () => ({}),
      flagPayloads: () => ({}),
      onReady: queueMethod("onReady"),
      startSessionReplay: queueMethod("startSessionReplay"),
      stopSessionReplay: queueMethod("stopSessionReplay"),
      isSessionReplayActive: () => false
    };
    const config = await parseScriptConfig(scriptTag);
    if (!config) {
      return;
    }
    const tracker = new Tracker(config);
    const trackPageview = () => tracker.trackPageviewIfUrlChanged();
    const debouncedTrackPageview = config.debounceDuration > 0 ? debounce(trackPageview, config.debounceDuration) : trackPageview;
    function setupEventListeners() {
      document.addEventListener("click", function(e) {
        let target = e.target;
        while (target && target !== document.documentElement) {
          if (target.hasAttribute("data-rybbit-event")) {
            const eventName = target.getAttribute("data-rybbit-event");
            if (eventName) {
              const properties = {};
              for (const attr of target.attributes) {
                if (attr.name.startsWith("data-rybbit-prop-")) {
                  const propName = attr.name.replace("data-rybbit-prop-", "");
                  properties[propName] = attr.value;
                }
              }
              tracker.trackEvent(eventName, properties);
            }
            break;
          }
          target = target.parentElement;
        }
        if (config.trackOutbound) {
          const link = e.target.closest("a");
          if (link?.href && isOutboundLink(link.href)) {
            tracker.trackOutbound(link.href, link.innerText || link.textContent || "", link.target || "_self");
          }
        }
      });
      if (config.autoTrackSpa) {
        const originalPushState = history.pushState;
        const originalReplaceState = history.replaceState;
        history.pushState = function(...args) {
          originalPushState.apply(this, args);
          debouncedTrackPageview();
          tracker.onPageChange();
        };
        history.replaceState = function(...args) {
          originalReplaceState.apply(this, args);
          debouncedTrackPageview();
          tracker.onPageChange();
        };
        window.addEventListener("popstate", () => {
          debouncedTrackPageview();
          tracker.onPageChange();
        });
        window.addEventListener("hashchange", () => {
          debouncedTrackPageview();
          tracker.onPageChange();
        });
      }
    }
    window[config.namespace] = {
      pageview: () => tracker.trackPageview(),
      event: (name, properties = {}) => tracker.trackEvent(name, properties),
      error: (_error, _properties = {}) => {
      },
      trackOutbound: (url, text = "", target = "_self") => tracker.trackOutbound(url, text, target),
      identify: () => {
      },
      setTraits: () => {
      },
      clearUserId: () => {
      },
      getUserId: () => null,
      flag: (_key, fallback) => fallback,
      flagPayload: (_key, fallback) => fallback,
      flags: () => ({}),
      flagPayloads: () => ({}),
      onReady: (callback) => callback(window[config.namespace]),
      startSessionReplay: () => {
      },
      stopSessionReplay: () => {
      },
      isSessionReplayActive: () => false
    };
    const api = window[config.namespace];
    for (const [method, args] of earlyQueue) {
      api[method](...args);
    }
    setupEventListeners();
    if (config.autoTrackPageview) {
      tracker.trackPageview();
    }
  })();
})();
