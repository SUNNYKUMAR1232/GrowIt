import { FastifyReply, FastifyRequest } from "fastify";
import { siteConfig } from "../../lib/siteConfig.js";

export async function getTrackingConfig(request: FastifyRequest<{ Params: { siteId: string } }>, reply: FastifyReply) {
  try {
    const config = await siteConfig.getConfig(request.params.siteId);

    // Return 404 if site doesn't exist
    if (!config) {
      return reply.status(404).send({ error: "Site not found" });
    }

    return reply.send({
      type: config.type,
      featureFlagsEnabled: false,
      sessionReplay: false,
      webVitals: false,
      trackErrors: false,
      trackOutbound: config.trackOutbound,
      trackUrlParams: config.trackUrlParams,
      trackUrlFragments: config.trackUrlFragments,
      trackInitialPageView: config.trackInitialPageView,
      trackSpaNavigation: config.trackSpaNavigation,
      trackButtonClicks: false,
      trackCopy: false,
      trackFormInteractions: false,
    });
  } catch (error) {
    request.log.error({ err: error }, "Error getting tracking config");
    return reply.status(500).send({ error: "Failed to get tracking configuration" });
  }
}
