import * as fs from "node:fs";
import { AGENT_ID, InputError } from "./plugin";
import {
  prepareChat,
  readChatState,
  releaseReferences,
  type ChatRequest,
} from "./chat";
import { readAgentLocations } from "./native-cli";
import { readPersonaVisualStyle } from "./persona-style";
import { photoScene } from "./photo-scene";
import { localActionHint, normalizeNativeError } from "./errors";

function readJsonRequestFile(filePath: string): Record<string, unknown> {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) {
    throw new InputError("INPUT_INVALID", "Input must be a JSON file no larger than 2 MiB.");
  }
  let request: unknown;
  try {
    request = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    throw new InputError("INPUT_INVALID", "Invalid request JSON.");
  }
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent; chat has no default Agent.");
  }
  return request as Record<string, unknown>;
}

export async function runSkill(args: string[] = process.argv.slice(2)) {
  if (args.length === 2 && args[0] === "scene") {
    return { schemaVersion: 1, ok: true, ...photoScene(readJsonRequestFile(args[1])) };
  }
  if (args.length === 2 && args[0] === "prepare") {
    const body = readJsonRequestFile(args[1]) as unknown as ChatRequest;
    if (typeof body.agentId !== "string" || !AGENT_ID.test(body.agentId)) {
      throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent; chat has no default Agent.");
    }
    return prepareChat(body, await readChatState(body.agentId));
  }
  const [command, agentId, token] = args;
  if ((command === "persona" && args.length === 2) || (command === "release" && args.length === 3)) {
    if (!AGENT_ID.test(agentId)) throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent ID.");
    const agent = (await readAgentLocations()).find((a) => a.id === agentId);
    if (!agent) throw new InputError("AGENT_NOT_FOUND", "The conversation Agent does not exist.");
    if (command === "persona") {
      return { schemaVersion: 1, ok: true, agentId, style: readPersonaVisualStyle(agent.workspace) };
    }
    return releaseReferences(agent, token);
  }
  throw new InputError(
    "INPUT_INVALID",
    "Use: skill.js prepare <request.json>, skill.js scene <scene.json>, skill.js persona <agentId> or skill.js release <agentId> <referenceToken>. Legacy targets, batches and save-dir are unsupported.",
  );
}

if (require.main === module) {
  runSkill()
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      const safe =
        error instanceof InputError
          ? { code: error.code, message: error.message, actionHint: localActionHint(error.code) }
          : normalizeNativeError(error);
      console.log(JSON.stringify({ schemaVersion: 1, ok: false, error: safe }));
      process.exitCode = error instanceof InputError ? 2 : 1;
    });
}
