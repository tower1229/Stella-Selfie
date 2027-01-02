# In-process integration v2

A trusted native plugin can call `generateForPlugin(api, integration, request)` from `dist/scripts/plugin.js`. Supply the live OpenClaw API and `listAgentIds` from the public agent scope runtime. The native caller owns scoped access, deduplication, charges, persistence and publishing. The function has no chat delivery state. Do not use it to retry a rejected camera request.

```json
{"schemaVersion":2,"agentId":"demo","prompt":"City: Tomorrow — a portrait through a rain-streaked window.","aspectRatio":"3:4","resolution":"2K"}
```

An explicit existing `agentId` is required. The host resolves its authentication directory and workspace. Omit `integration.camera` to use `plugins.entries.stella-selfie.config`. The default model is `google/gemini-nano-banana-3`. Native callers may provide structured `geography` with `source`, `city` and optional `country / area / timezone / id / visible`. Only validated visible labels are appended. Free text remains unchanged. The camera uses `resolvePublished` only for specific published observations.

The supplied API must include [`runtime.media.resizeToJpeg`](https://docs.openclaw.ai/plugins/sdk-runtime/media). Stella decodes a tiny local preview of each sanitized reference and of the returned image. This preview is discarded. The provider receives full-size reference bytes, and the caller receives a byte-for-byte snapshot of a valid output. The host's decoding limits apply. A missing media API or unusable primary reference stops before submission. An invalid result after generation returns `OUTPUT_INVALID` with `generationOutcome` set to `succeeded`. It may have been billed.

The native result has `schemaVersion: 2` and `ok`. Success includes `agentId`, `generatedAt` and an in-memory `image` containing `buffer` and `mimeType`. Failure includes `error.code`, `stage`, `generationOutcome` and a safe hint. A provider timeout leaves the outcome unknown. No retries, path handoff, external delivery or material library is provided. A v1 request fails closed. Update each consumer before upgrading.
