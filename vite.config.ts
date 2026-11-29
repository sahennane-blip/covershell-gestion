import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

// Own Cloudflare account: set D1_DATABASE_ID (and optionally WORKER_NAME) in the
// build environment. Without them the local placeholder database is used.
const localBindingConfig = {
  name: process.env.WORKER_NAME || "covershell-gestion",
  main: "vinext/server/fetch-handler",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: true,
  // Keep variables/secrets set in the Cloudflare dashboard across deploys.
  keep_vars: true,
  // Production (Cloudflare Workers Builds): Cloudflare Access identifiers (not secrets).
  vars: (process.env.WORKERS_CI
    ? {
        HOSTING: "cloudflare",
        CF_ACCESS_TEAM_DOMAIN: "winter-meadow-c7fc.cloudflareaccess.com",
        CF_ACCESS_AUD:
          "971f78a74568ac3dbe5064601475ca576a51dfa99864e3675c9af81b330e8e9c",
      }
    : {}) as Record<string, string>,
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: process.env.D1_DATABASE_NAME || "covershell",
          database_id:
            process.env.D1_DATABASE_ID ||
            (process.env.WORKERS_CI
              ? "e14ac3b2-bb1f-4f5f-a835-6e48b57d8e71" // CoverShell production D1
              : SITE_CREATOR_PLACEHOLDER_DATABASE_ID),
          migrations_dir: "../../drizzle",
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async () => {
  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  // One id per build: the page compares it with the server to offer a refresh.
  const buildId = process.env.WORKERS_CI_COMMIT_SHA || String(Date.now());
  return {
    define: { __BUILD_ID__: JSON.stringify(buildId) },
    server: {
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : {}),
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
