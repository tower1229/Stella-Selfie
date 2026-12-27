// Compile-only test for the host API that Stella consumes.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import type { listAgentIds } from "openclaw/plugin-sdk/agent-scope-runtime";
import type {
  NativeGenerateParams, NativeImageResult, PluginIntegration, StellaHost,
} from "../../../../../scripts/plugin.js";

type Config = OpenClawPluginApi["config"];
type Images = OpenClawPluginApi["runtime"]["imageGeneration"];

// Refuse a false positive if a missing declaration resolves to an untyped API.
type Checked<T> = unknown extends T ? never : T;
declare const api: OpenClawPluginApi;
declare const ids: typeof listAgentIds;
declare const params: NativeGenerateParams<Config>;
declare const result: Awaited<ReturnType<Images["generate"]>>;

api satisfies Checked<OpenClawPluginApi> & StellaHost<Config>;
ids satisfies Checked<typeof listAgentIds> & PluginIntegration<Config>["listAgentIds"];
api.runtime.imageGeneration satisfies Checked<Images>;
({ config: api.config }) satisfies Checked<NonNullable<Parameters<Images["listProviders"]>[0]>>;
params satisfies Checked<Parameters<Images["generate"]>[0]>;
result satisfies Checked<typeof result> & NativeImageResult;
