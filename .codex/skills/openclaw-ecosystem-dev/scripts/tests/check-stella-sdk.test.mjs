import assert from "node:assert/strict";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkSdk } from "../check-stella-sdk.mjs";

test("the selected SDK must accept Stella's provider query and generate request", t => {
  const fixture = mkdtempDisposableSync(join(tmpdir(), "stella sdk "));
  t.after(() => fixture.remove());
  const write = (file, text) => writeFileSync(join(fixture.path, file), text);
  const exports = {
    "./plugin-sdk/plugin-entry": { types: "./api.d.ts" },
    "./plugin-sdk/agent-scope-runtime": { types: "./ids.d.ts" },
  };
  const manifest = () => write("package.json", JSON.stringify({ name: "openclaw", version: "fixture", exports }));
  manifest();
  write("ids.d.ts", "export declare function listAgentIds(config: object): string[];");
  const sdk = `
    export interface OpenClawPluginApi {
      config: object;
      runtime: {
        agent: {
          resolveAgentDir(config: object, id: string): string;
          resolveAgentWorkspaceDir(config: object, id: string): string;
        };
        imageGeneration: {
          listProviders(input?: { config?: object }): never[];
          generate(input: { cfg: object }): Promise<{
            images: never[]; model: string; provider: string; ignoredOverrides: never[];
          }>;
        };
      };
    }`;
  write("api.d.ts", sdk);
  assert.deepEqual(checkSdk(fixture.path), { version: "fixture", diagnostics: "" });

  write("api.d.ts", sdk.replace("config?: object", "cfg?: object"));
  assert.ok(checkSdk(fixture.path).diagnostics, "listProviders must accept config");
  write("api.d.ts", sdk.replace("cfg: object", "config: object"));
  assert.ok(checkSdk(fixture.path).diagnostics, "generate must accept cfg");

  write("api.d.ts", 'export { OpenClawPluginApi } from "./missing.js";');
  assert.ok(checkSdk(fixture.path).diagnostics, "unresolved declarations must not pass");
  delete exports["./plugin-sdk/plugin-entry"];
  manifest();
  assert.throws(() => checkSdk(fixture.path), /plugin-entry/);
});
