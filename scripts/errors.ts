export class InputError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const LOCAL_ACTION_HINTS = {
  CITY_UNVERIFIED: "请确认城市名和国家或地区。重名时补充省州，或使用 CC/area/city。",
  INPUT_INVALID: "请检查请求字段、分辨率和画幅。",
  CONFIG_INVALID: "请检查 Stella 的模型、参考图数量及授权目录配置。",
  AGENT_NOT_FOUND: "请检查绑定的 Agent ID 是否存在。",
  IDENTITY_UNREADABLE: "请检查绑定 Agent 的工作区和 IDENTITY.md，确保只有一行 Avatar，最多一行 AvatarsDir。",
  NO_VALID_REFERENCE: "请在当前 Agent 的 IDENTITY.md 中设置 Avatar，指向授权目录内不超过 20 MiB 的有效 JPEG、PNG 或 WebP 主头像。AvatarsDir 仅可提供补充参考图。",
  MEDIA_UNAVAILABLE: "请检查 OpenClaw 本地图片处理能力，未请求生成。",
  OUTPUT_INVALID: "请先核实生成状态，重复请求可能再次收费。",
} as const;

/** Local validation hints. Do not reuse upstream provider/network classification. */
export function localActionHint(code: string): string {
  return Object.hasOwn(LOCAL_ACTION_HINTS, code)
    ? LOCAL_ACTION_HINTS[code as keyof typeof LOCAL_ACTION_HINTS]
    : "请检查请求、Agent 绑定及参考图配置。";
}

/** Safe workflow errors. Never return upstream response text or credentials. */
export function normalizeNativeError(error: unknown): { code: string; message: string; actionHint: string } {
  const value = error && typeof error === "object" ? error as Record<string, unknown> : {};
  if (value.code === "CITY_CATALOG_UNAVAILABLE") return {
    code: "CITY_CATALOG_UNAVAILABLE", message: "离线城市表缺失或与当前程序版本不一致。",
    actionHint: "请重新安装完整的 Stella-Selfie 包，保留同版本的 assets/cities.json 和运行脚本。",
  };
  if (value.code === "HOST_QUERY_FAILED") return {
    code: "HOST_QUERY_FAILED", message: "无法读取 OpenClaw 宿主元数据。",
    actionHint: "请检查宿主配置、支持的 Node 版本及 CLI 访问权限；必要时设置 OPENCLAW_CLI_PATH 指向已安装的 openclaw.mjs。",
  };
  const nested = value.error && typeof value.error === "object" ? value.error as Record<string, unknown> : {};
  const rawStatus = value.status ?? value.statusCode ?? nested.code;
  const status = typeof rawStatus === "string" ? Number(rawStatus) : rawStatus;
  const fault = value.code ?? nested.status ?? nested.code ?? value.name;
  const [code, message, actionHint] = classify(status, fault);
  return { code, message, actionHint };
}

// Only host and provider status fields are machine-readable. Arbitrary failure
// text may contain private request data and cannot authorize another attempt.
function classify(status: unknown, fault: unknown) {
  if (fault === "SAFETY" || fault === "SAFETY_BLOCKED") {
    return ["SAFETY_BLOCKED", "图片服务阻止了本次请求。", "请检查服务的内容要求。"];
  }
  if (status === 401 || fault === "UNAUTHENTICATED") {
    return ["AUTH_FAILED", "宿主原生图片认证不可用。", "请检查当前 Agent 的图片服务授权。"];
  }
  if (status === 403 || fault === "PERMISSION_DENIED") {
    return ["PERMISSION_DENIED", "服务拒绝了请求。", "请检查模型权限和网络策略。"];
  }
  if (status === 429 || fault === "RESOURCE_EXHAUSTED") {
    return ["RATE_LIMITED", "图片服务限流。", "请检查当前额度。"];
  }
  if (status === 408 || status === 504 || ["TIMEOUT", "TimeoutError", "ETIMEDOUT", "DEADLINE_EXCEEDED"].includes(String(fault))) {
    return ["TIMEOUT", "生成等待超时。", "结果未知，新请求可能重复收费。"];
  }
  if (status === 400) return ["INPUT_INVALID", "模型不接受本次参数。", "请检查参考图及模型参数。"];
  if (status === 404 || fault === "NOT_FOUND") {
    return ["RESOURCE_NOT_FOUND", "请求的资源不存在。", "请检查可用的原生图像模型。"];
  }
  if (fault === "NO_OUTPUT") return ["NO_OUTPUT", "图片服务没有返回图片。", "请先核对执行结果。"];
  if (status === 500 || status === 502 || status === 503 || fault === "UNAVAILABLE") {
    return ["UPSTREAM_UNAVAILABLE", "图片服务暂不可用。", "请检查宿主的服务连接。"];
  }
  return ["UNKNOWN", "原生图片请求未成功完成。", "请检查宿主原生图片服务状态。"];
}
