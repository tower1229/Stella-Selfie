import { describe, expect, it } from "vitest";
import { localActionHint, normalizeNativeError } from "../scripts/errors";

describe("safe native errors", () => {
  it.each([
    [{ code: "HOST_QUERY_FAILED", message: "secret-key=private" }, "HOST_QUERY_FAILED"],
    [{ code: "CITY_CATALOG_UNAVAILABLE", message: "private file path" }, "CITY_CATALOG_UNAVAILABLE"],
    [{ status: 401 }, "AUTH_FAILED"],
    [{ error: { status: "UNAUTHENTICATED" } }, "AUTH_FAILED"],
    [{ statusCode: "403", message: "secret-key=private" }, "PERMISSION_DENIED"],
    [{ code: "PERMISSION_DENIED" }, "PERMISSION_DENIED"],
    [{ error: { code: 429 } }, "RATE_LIMITED"],
    [{ code: "DEADLINE_EXCEEDED" }, "TIMEOUT"],
    [{ status: 504 }, "TIMEOUT"],
    [{ status: 400 }, "INPUT_INVALID"],
    [{ status: 404 }, "RESOURCE_NOT_FOUND"],
    [{ code: "SAFETY_BLOCKED" }, "SAFETY_BLOCKED"],
    [{ code: "NO_OUTPUT" }, "NO_OUTPUT"],
    [{ status: 503 }, "UPSTREAM_UNAVAILABLE"],
    [new Error("deadline_exceeded: secret-key=private"), "UNKNOWN"],
  ])("classifies %j without returning raw diagnostics", (error, code) => {
    const result = normalizeNativeError(error);
    expect(result.code).toBe(code);
    expect(result.message).toBeTruthy();
    expect(result.actionHint).toBeTruthy();
    expect(JSON.stringify(result)).not.toMatch(/secret-key|raw response|private|stack/);
  });
  it.each([
    "INPUT_INVALID", "CONFIG_INVALID", "AGENT_NOT_FOUND",
    "IDENTITY_UNREADABLE", "NO_VALID_REFERENCE", "MEDIA_UNAVAILABLE", "OUTPUT_INVALID",
  ])("keeps local %s hints off the upstream network classification path", code => {
    const hint = localActionHint(code);
    expect(hint).toBeTruthy();
    expect(hint).not.toMatch(/网络|provider、模型及网络/);
  });
});
