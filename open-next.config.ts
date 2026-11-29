import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No R2/D1/KV caches: every page is dynamic.
export default defineCloudflareConfig({});
