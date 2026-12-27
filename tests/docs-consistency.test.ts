import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";

function readRepoFile(...parts: string[]): string {
  return fs.readFileSync(path.resolve(__dirname, "..", ...parts), "utf-8");
}

describe("selfie/timeline documentation contract", () => {
  it("keeps third_person as the canonical third mode in SKILL.md", () => {
    const skill = readRepoFile("SKILL.md");

    expect(skill).toContain("Mode 3: Third-Person Photo");
    expect(skill).toContain("`mirror`, `direct`, or `third_person`");
    expect(skill).toContain("[third_person] A natural third-person photo");
    expect(skill).not.toContain("Mode 3: Tourist Photo");
    expect(skill).not.toContain("[tourist]");
    expect(skill).toContain("Legacy keywords: travel photo, tourist photo, 旅拍, 打卡照, 风景合影 | `third_person`");
  });

  it("documents mirror as the default outfit/full-body mode and timeline recall paths", () => {
    const skill = readRepoFile("SKILL.md");

    expect(skill).toContain(
      "Use `mirror` by default for outfit / full-body / self-presentation requests"
    );
    expect(skill).toContain("### Step 2: Enrich with Timeline Context Or Recent Scene Recall");
    expect(skill).toContain('If the request is a current-state `Sparse` prompt');
    expect(skill).toContain("If the current request clearly refers back to a single recently resolved timeline scene");
    expect(skill).toContain("Skip timeline lookup for a standalone scene");
    expect(skill).toContain("Camera, expression, ratio or an outfit edit alone can preserve the current scene");
    expect(skill).toContain("A photo alone never calls `timeline_transition`");
    expect(skill).not.toContain("when the user provided only partial scene details");
  });

  it("defines timeline query rules and recent-scene reuse", () => {
    const timelineDoc = readRepoFile("references", "timeline-integration.md");

    expect(timelineDoc).toContain("## Eligibility");
    expect(timelineDoc).toContain("Typical recent-scene callbacks");
    expect(timelineDoc).toContain("## Recent Scene Reuse");
    expect(timelineDoc).toContain("## Timeline Query Strategy");
    expect(timelineDoc).toContain("Use the fixed query `现在`.");
    expect(timelineDoc).toContain("do not introduce names such as `小刘`, `Leon`, or other third-person substitutions");
    expect(timelineDoc).not.toContain("prefer `third_person` when the recovered scene does not plausibly read as a selfie");
    expect(timelineDoc).toContain(
      "This skill does not enable search grounding or add a weather lookup."
    );
    expect(timelineDoc).not.toContain("must display the real-time weather conditions");
    expect(timelineDoc).not.toContain("Make it feel like this was just captured");
    expect(timelineDoc).not.toContain("partial scene details");
    expect(timelineDoc).not.toContain("fresh_moment");
    expect(timelineDoc).not.toContain("prefer `tourist`");
  });

  it("keeps README and README_CN aligned with third-person wording and timeline usage", () => {
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");

    expect(readme).toContain("third-person photo");
    expect(readme).toContain("Sparse");
    expect(readme).toContain("The current scene cannot replace a past one.");
    expect(readme).not.toContain("tourist photo");
    expect(readmeCn).toContain("第三人称照片");
    expect(readmeCn).toContain("Sparse");
    expect(readmeCn).toContain("不用当前场景替代过去的场景");
    expect(readmeCn).not.toContain("旅拍照");
  });

  it("uses third-person smoke prompts instead of generic travel-photo prompts", () => {
    const smoke = readRepoFile("scripts", "smoke.ts");

    expect(smoke).toContain("A natural third-person photo of this person");
    expect(smoke).not.toContain("A travel photo of this person");
  });
  it("documents native chat reference optimization separately from direct plugin buffers", () => {
    const skill = readRepoFile("SKILL.md");
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");
    const plugin = readRepoFile("references", "plugin-integration.md");
    for (const doc of [skill, readme, plugin]) expect(doc).toContain("native image tool may resize or re-encode");
    expect(skill).not.toContain("File checks and uploads use the same validated bytes.");
    expect(skill).toContain("Original-byte upload is not guaranteed.");
    expect(readme).toContain("Original-byte upload is not guaranteed.");
    expect(readmeCn).toContain("不保证原始字节上传");
    expect(plugin).toContain("does not invoke that chat-tool optimization");
  });

  it("keeps the public runtime entry generic", () => {
    const skill = readRepoFile("SKILL.md");
    const plugin = readRepoFile("references", "plugin-integration.md");
    const ignore = readRepoFile(".clawhubignore");
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");
    for (const doc of [skill, plugin, ignore, readme, readmeCn]) {
      expect(doc).not.toContain("bili.js");
      expect(doc).not.toContain("generateForBili");
    }
    expect(plugin).not.toContain("stellaAgentId");
    expect(skill).toContain("dist/scripts/plugin.js");
    expect(plugin).toContain("generateForPlugin");
    expect(plugin).toContain("callerConfig.agentId");
    expect(readme).toContain("generateForPlugin");
    expect(readmeCn).toContain("generateForPlugin");
    expect(ignore).toContain("!references/plugin-integration.md");
    expect(ignore).toContain("!dist/scripts/plugin.js");
  });

  it("keeps README chat Agent, failed cleanup, plugin adapter and SOUL fragment aligned", () => {
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");
    const skill = readRepoFile("SKILL.md");
    const soul = readRepoFile("templates", "SOUL.fragment.md");
    const soulClose = "is incomplete, explain what is missing before generating or sending an image.";

    expect(skill).toContain("chat has no main fallback");
    expect(readme).toContain("chat has no main fallback");
    expect(readme).toContain("exact `main` when omitted");
    expect(readme).toContain("This plugin default does not apply to chat.");
    expect(readmeCn).toContain("不会回退到 `main`");
    expect(readmeCn).toContain("未传 `agentId` 时使用 `main`");
    expect(readmeCn).toContain("这条 plugin 默认不适用于聊天");

    expect(skill).toContain("Failed preparation attempts to remove every file it created");
    expect(readme).toContain("Failed preparation cleans up files it created, including partial writes");
    expect(readme).toContain("incomplete cleanup reports the directory for explicit cleanup");
    expect(readmeCn).toContain("准备失败会清理本次创建的文件，包括部分写入的文件");
    expect(readmeCn).toContain("无法清理时报告目录供明确清理");

    expect(readme).toContain("Call `generateForPlugin`");
    expect(readme).toContain("The adapter resolves the actual Agent identity, workspace and auth directory, calls `api.runtime.imageGeneration.generate` once");
    expect(readmeCn).toContain("调用 `generateForPlugin`");
    expect(readmeCn).toContain("适配器解析实际 Agent 身份、工作区和认证目录，单次调用 `api.runtime.imageGeneration.generate`");

    expect(soul).toContain(soulClose);
    expect(readme).toContain(soulClose);
    expect(readmeCn).toContain(soulClose);
  });

  it("keeps native provider selection capability-based rather than Google-locked", () => {
    const skill = readRepoFile("SKILL.md");
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");
    const plugin = readRepoFile("references", "plugin-integration.md");
    expect(skill).toContain("using the returned toolInput exactly");
    expect(skill).toContain("Do not swap the model or use message send");
    expect(skill).not.toContain("explicit Google model");
    expect(skill).not.toContain("Do not swap the model, use message send");
    expect(skill).not.toContain("Do not use message send, another provider");
    expect(readme).not.toContain("Google's official native image provider");
    expect(readmeCn).not.toContain("Stella 用 Google 官方原生图片生成");
    expect(plugin).not.toContain("Select only a model declared by the native Google provider");
  });

  it("enforces first-person front-camera POV and framing crop rules for direct selfies", () => {
    const skill = readRepoFile("SKILL.md");
    const timelineDoc = readRepoFile("references", "timeline-integration.md");
    const smoke = readRepoFile("scripts", "smoke.ts");

    expect(skill).toContain("A first-person front-camera POV selfie of this person taken at arm's length");
    expect(skill).toContain("close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame.");
    expect(skill).toContain("Never describe holding a phone, extending an arm to take the selfie");
    expect(skill).toContain("Actively omit lower-body garments");

    expect(timelineDoc).toContain("drop lower-body garments");
    expect(timelineDoc).toContain('never carry timeline activity text about "taking a selfie" or "holding a phone"');
    expect(timelineDoc).toContain("A first-person front-camera POV selfie of this person taken at arm's length");
    expect(timelineDoc).toContain("no phone or selfie-taking hand visible in frame");

    expect(smoke).toContain("A first-person front-camera POV selfie of this person taken at arm's length");
    expect(smoke).toContain("no phone or selfie-taking hand visible in frame");
  });

  it("enforces silent execution without leaking internal workflow narration", () => {
    const skill = readRepoFile("SKILL.md");
    const timelineDoc = readRepoFile("references", "timeline-integration.md");

    expect(skill).toContain("### Silent Execution (Persona Immersion)");
    expect(skill).toContain("Do **not** send step-by-step progress narration before tool batches");
    expect(skill).toContain("Never mention internal mechanics in normal user-facing replies");
    expect(skill).toContain("Send no intermediate messages during the initiating turn.");

    expect(timelineDoc).toContain("Calling or reusing `timeline_resolve` is a silent background step");
    expect(timelineDoc).toContain("do not narrate timeline lookups, scene syncs, or fallback details to the user");
  });

  it("documents 4-level prompt fusion and [TIMELINE_ACTIVE_SCENE] reuse", () => {
    const skill = readRepoFile("SKILL.md");
    const timelineDoc = readRepoFile("references", "timeline-integration.md");
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");

    expect(skill).toContain("explicit user requirements > active timeline scene > `persona/PERSONA_PROFILE.md`");
    expect(skill).toContain("[TIMELINE_ACTIVE_SCENE]");
    for (const doc of [skill, timelineDoc]) {
      expect(doc).toContain('timeline_resolve({ query: "现在", mode: "read_only_fast" })');
      expect(doc).toContain('timeline_resolve({ query: originalAnchor, mode: "read_only" })');
      expect(doc).not.toContain('timeline_resolve({ query: "现在" })');
      expect(doc).toContain('fact.status === "present"');
      expect(doc).toContain("geography");
    }
    expect(skill).toContain("The conversation Agent owns the final prompt");
    expect(skill).toContain('skill.js" persona "<actual current conversation Agent>"');
    expect(skill).toContain("after** merging all sources");
    expect(skill).not.toMatch(/timelineActiveScene|sceneKind|skipPersonaOverlay/);
    expect(timelineDoc).toContain("Discard malformed fields");
    expect(timelineDoc).toContain("The Agent performs the final crop");
    expect(timelineDoc).toContain("a red top by the café window");

    expect(timelineDoc).toContain("persona/PERSONA_PROFILE.md");
    expect(timelineDoc).toContain("aesthetic_bias");
    expect(timelineDoc).toContain("style_constraints");
    expect(timelineDoc).toContain("[TIMELINE_ACTIVE_SCENE]");
    expect(timelineDoc).toContain("expectedEventId");
    expect(timelineDoc).toContain("previousEventId");
    expect(skill).toContain("CITY_UNVERIFIED");
    expect(skill).toContain("Never read `USER.md`");

    for (const doc of [readme, readmeCn]) {
      expect(doc).toContain("PERSONA_PROFILE.md");
      expect(doc).toContain("[TIMELINE_ACTIVE_SCENE]");
      expect(doc).toContain("persona <agentId>");
      expect(doc).not.toContain("skipPersonaOverlay");
    }
  });

  it("requires the primary avatar and keeps supplementary images optional", () => {
    for (const doc of [readRepoFile("SKILL.md"), readRepoFile("README.md"), readRepoFile("references", "plugin-integration.md")]) {
      expect(doc).toContain("`Avatar` is required");
      expect(doc).toContain("`AvatarsDir` is optional");
      expect(doc).not.toMatch(/bootstrap-(?:prepare|commit)/);
    }
    const cn = readRepoFile("README_CN.md");
    expect(cn).toContain("`Avatar` 必填");
    expect(cn).toContain("`AvatarsDir` 可选");
    expect(cn).not.toMatch(/bootstrap-(?:prepare|commit)/);
  });
});
