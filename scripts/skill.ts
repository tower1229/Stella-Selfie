import * as fs from "node:fs";
import { AGENT_ID, InputError } from "./plugin";
import {
  commitBootstrapAvatar,
  prepareBootstrapAvatar,
  prepareChat,
  readChatState,
  releaseReferences,
  type BootstrapCommitRequest,
  type BootstrapPrepareRequest,
  type ChatRequest,
} from "./chat";
import { readAgentLocations } from "./native-cli";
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
  if (args.length === 2 && args[0] === "prepare") {
    const body = readJsonRequestFile(args[1]) as unknown as ChatRequest;
    if (typeof body.agentId !== "string" || !AGENT_ID.test(body.agentId)) {
      throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent; chat has no default Agent.");
    }
    return prepareChat(body, await readChatState(body.agentId));
  }
  if (args.length === 2 && args[0] === "bootstrap-prepare") {
    const body = readJsonRequestFile(args[1]) as unknown as BootstrapPrepareRequest;
    if (typeof body.agentId !== "string" || !AGENT_ID.test(body.agentId)) {
      throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent; chat has no default Agent.");
    }
    return prepareBootstrapAvatar(body, await readChatState(body.agentId));
  }
  if (args.length === 2 && args[0] === "bootstrap-commit") {
    const body = readJsonRequestFile(args[1]) as unknown as BootstrapCommitRequest;
    if (typeof body.agentId !== "string" || !AGENT_ID.test(body.agentId)) {
      throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent; chat has no default Agent.");
    }
    const agent = (await readAgentLocations()).find((a) => a.id === body.agentId);
    if (!agent) throw new InputError("AGENT_NOT_FOUND", "The conversation Agent does not exist.");
    return commitBootstrapAvatar(agent, body);
  }
  if (args.length === 3 && args[0] === "release") {
    const agent = (await readAgentLocations()).find((a) => a.id === args[1]);
    if (!agent) throw new InputError("AGENT_NOT_FOUND", "The conversation Agent does not exist.");
    return releaseReferences(agent, args[2]);
  }
  throw new InputError(
    "INPUT_INVALID",
    "Use: skill.js prepare <request.json>, skill.js release <agentId> <referenceToken>, skill.js bootstrap-prepare <request.json>, or skill.js bootstrap-commit <request.json>. Legacy targets, batches and save-dir are unsupported.",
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
