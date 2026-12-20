/**
 * Runs once when a server starts, before it takes a request (Next.js instrumentation). Loading
 * the server config checks the environment: a bad value is logged at start-up as `Failed to
 * prepare server` with the key and the reason, and every request then answers 500 until it is
 * fixed and the server restarted. Then it logs where each service routes.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { SERVICES, serverConfig } = await import("@/lib/core-config/server");
    const { logger } = await import("@/lib/core-logger");
    if (serverConfig.dataSource !== "static") {
      const routes = [...SERVICES.values()].map((s) => `${s.name} → ${s.address}`);
      logger.withContext("CORE").info(`Services: ${routes.join(", ")}`);
    }
  }
}
