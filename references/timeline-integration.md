# Timeline Integration for Stella

Load this document only when `timeline_resolve` is available in the current environment and either:

- the current selfie request is `Sparse`, or
- the current selfie request clearly refers back to a single recently resolved timeline scene in the current conversation.

If `timeline_resolve` is unavailable, fails, times out, returns `fact.status === "empty"`, or does not contain usable `result.consumption`, skip this document and continue with Stella's default prompt behavior from `SKILL.md`.

## Compatibility Boundary

- `timeline_resolve` is optional. Stella must work normally without it.
- Timeline enhancement is best-effort only.
- When timeline context is missing, continue with the skill's normal scene defaults and existing generation, configuration and safety rules.
- Keep timeline enhancement optional; it requires no additional environment variables or installation steps.
- Calling or reusing `timeline_resolve` is a silent background step: do not narrate timeline lookups, scene syncs, or fallback details to the user.

## Eligibility

Use this document in exactly two cases:

- `Sparse current-state requests`: the user asked for a photo without a clear scene, outfit, location, activity, or camera requirement.
- `Recent-scene callbacks`: the user is clearly asking for a photo of a scene that was just resolved through Timeline in the current conversation.

Typical Sparse current-state requests:

- “发张自拍”
- “发张照片”
- “想看看你”
- “send a selfie”
- “send a photo”
- “show me what you look like”

Typical recent-scene callbacks:

- “发一张你打球时的照片”
- “刚才那个场景来一张”
- “昨天上午那个状态发张照片”
- “show me a photo from that scene”

Standalone non-Sparse requests do **not** use timeline enhancement, even if timeline is available.

Typical standalone non-Sparse requests:

- “发张海边的自拍”
- “发张穿红裙子的自拍”
- “发张窗边的自拍”
- “send a mirror selfie in a black dress”
- “show me a third-person photo at the beach”

## Stable Input Contract

Use only `result.consumption` from timeline output.

Primary visual anchor:

- `consumption.selfie_ready`

Optional enhancement fields:

- `consumption.scene.city`
- `consumption.scene.calendar_date`
- `consumption.scene.local_timestamp`
- `consumption.scene.timezone`
- `consumption.scene.location_props`
- `consumption.scene.lighting_hint`
- `consumption.scene.framing_hint`
- `consumption.scene.activity_mode`
- `consumption.scene.continuity_relation`
- `consumption.scene.environment_mood`
- `consumption.scene.social_context`
- `consumption.scene.appearance_change_expected`
- `consumption.scene.appearance_change_reason`
- `consumption.fact.continuity`

Do not rely on:

- `episodes[0]`
- `state_snapshot`
- `trace`
- `notes`

## Timeline Role

Timeline is a fact-grounding layer for current-state Sparse requests and explicit callbacks to recently resolved scenes.

Use it to:

- recover a believable current scene from `result.consumption`
- supply concrete place / date / time anchors
- support realistic weather / lighting / indoor-outdoor coherence
- enrich mood, social context, and continuity details
- incorporate trusted weather details already present in the conversation or timeline; city/time alone are not weather evidence

Timeline does not own selfie semantics in general. Stella still owns the capture strategy and final prompt assembly.

Structured fields and natural-language fields may both influence the decision. When a natural-language field is decisive, rely on LLM semantic understanding rather than hardcoded script logic.

## Merge Strategy

Treat timeline as a reality anchor layer, not the source of truth for everything.

Priority order for eligible requests:

1. **User's explicit requirements** (explicit scene, outfit, location, activity, or camera wording)
2. **Active Timeline scene** — fresh `[TIMELINE_ACTIVE_SCENE]` injected in the current turn, or the most recent relevant Timeline `result.consumption.{selfie_ready, scene}` (`consumption.selfie_ready` as base skeleton, enriched by `consumption.scene`)
3. **`persona/PERSONA_PROFILE.md` visual & aesthetic priors** — `aesthetic_bias`, `style_constraints`, `default_home_style` / `default_outing_style` / `default_exercise_style`, `base_environment`, `appearance_priority`, and `home_city` (optional; silently degrade when absent)
4. **Stella's default fallback heuristics**

Merge rules:

- For sparse requests or when no active timeline event is available, construct a persona-fitting scene from `persona/PERSONA_PROFILE.md` (`aesthetic_bias`, `style_constraints`, `default_home_style` / `default_outing_style` / `default_exercise_style`, and `base_environment`) before falling back to generic defaults.
- When an active timeline event is present, strictly follow `result.consumption.{selfie_ready, scene}` (or the injected `[TIMELINE_ACTIVE_SCENE]`) as the base skeleton and reality details (city, time, props, lighting, mood, framing), and overlay `aesthetic_bias` and `style_constraints` to keep a unified photography aesthetic without overriding timeline facts.
- Do not claim real-world weather synchronization from city/date/time anchors alone. This skill does not enable search grounding or add a weather lookup.

## Recent Scene Reuse

### Reusing Injected `[TIMELINE_ACTIVE_SCENE]` (Her v3.0)

When the current turn context already contains a fresh `[TIMELINE_ACTIVE_SCENE]` block injected by Her v3.0 with complete visual fields (`location`, `activity`, `appearance`, plus optional `emotion`, `time_of_day`, `lighting`, `framing`, `props`), you may reuse it directly for current-state Sparse requests without making an extra `timeline_resolve` tool call.

If `[TIMELINE_ACTIVE_SCENE]` is absent, stale, missing core visual fields (`location`, `activity`, `appearance`), or the user is recalling a historical scene, still call `timeline_resolve({ query: "现在" })` (for current state) or the minimal callback query below.

### Reusing a Prior `timeline_resolve` Result

If the current conversation already contains a single recent successful Timeline result, and the user is clearly asking for a photo of that same scene, do not call `timeline_resolve` again.

Reuse the most recent relevant `result.consumption` directly when all of the following are true:

- the prior Timeline result succeeded and contains usable `consumption.selfie_ready` or `consumption.scene`
- the current request clearly refers back to that scene
- there is only one plausible recent scene candidate
- the conversation has not drifted to a different event

If any of those checks fail, do not guess. Either fall back to Stella's normal explicit-scene behavior, or call `timeline_resolve` using the query strategy below.

## Timeline Query Strategy

If you need a fresh Timeline call, use one of these paths:

1. Current-state Sparse request:
   Use the fixed query `现在`.

2. User-provided time or scene wording:
   Pass the user's exact wording through when it already contains the needed time or event anchor.

3. Elliptical callback without enough wording:
   Build a minimal natural-language anchor query that preserves only `你` plus the time anchor or event anchor.

Allowed minimal-anchor examples:

- `昨天上午你打球时的场景`
- `刚才那个场景`
- `你昨天上午那个状态`

Forbidden query rewrites:

- do not introduce names such as `小刘`, `Leon`, or other third-person substitutions
- do not expand into output-slot questions such as `你在哪`, `穿什么`, `看起来怎么样`
- do not inject a new time anchor such as `今晚九点左右` unless the user explicitly asked for that time
- do not rewrite a callback into a different subject

## Capture Strategy

When an eligible request enters timeline enhancement, let the recovered scene guide the most natural capture strategy:

- prefer `mirror` when the recovered scene naturally supports self-presentation or reflective capture, or when highlighting a full-body outfit (skirts, pants, shoes, socks, full sitting/standing pose) in an indoor space with a mirror
- prefer `direct` when the recovered scene feels naturally handheld and immediate, and crop `selfie_ready` / `scene` down to arm's-length close-up to chest-up details only (face, hair, expression, upper-body outfit, nearby props/background)
- when using `direct`, drop lower-body garments (skirts, trousers, shoes, socks), full-body floor/seating layouts, and wide room framing from the prompt; never carry timeline activity text about "taking a selfie" or "holding a phone" into the visual action, because that turns a direct selfie into a third-person shot of someone holding a phone
- for requests explicitly asking for a selfie, do not switch to `third_person`; keep the image selfie-coded even when the recovered scene is weakly staged

Do not encode brittle hard mappings such as “fresh moment means mirror.”

## Outdoor and Real-World Awareness

Keep environment, time, lighting and clothing coherent for eligible requests. Use weather facts only when a trusted source has actually supplied them.

Classify the scene into one of these buckets:

- `outdoor`: the subject is actually outside
- `indoor_with_outdoor_view`: the subject is inside but outdoors is visibly present through a window, balcony, terrace opening, train window, cafe window, etc.
- `indoor_closed`: the subject is in a normal enclosed interior without meaningful outdoor visibility

Signals can come from:

- `selfie_ready.location`
- `scene.location_props`
- `scene.framing_hint`
- natural-language semantic interpretation of the recovered scene

### Outdoor

When the scene is truly outdoor:

- include available city and local date/time as scene anchors
- use supplied weather facts when available; otherwise use a plausible general atmosphere without claiming observed or live weather
- keep outdoor light, sky, pavement, vegetation and clothing mutually coherent
- preserve the character's style and explicit outfit requests; do not invent a wardrobe change solely from an inferred forecast
- avoid conflicting weather/lighting details in the main sentence

Even exact city/date anchors do not prove weather. Do not instruct the model to retrieve real-time conditions implicitly.

### Indoor With Outdoor View

When the scene is indoors but the outside is visible:

- include city and local date/time anchors when available
- make the visible outdoors consistent with supplied facts, using the same weather-evidence rule as outdoor scenes
- keep clothing primarily appropriate for the indoor environment

### Indoor Closed

Do not invoke weather-based outfit changes.

You may still use:

- `time_of_day`
- `lighting_hint`
- `environment_mood`
- continuity-friendly appearance details

## Prompt Construction

If `consumption.selfie_ready` is present, use it as the base, and assemble it with the selected mode template from `SKILL.md`:

- The photographed subject is always Stella/the assistant, never the human user.
- If a timeline description appears to describe the user instead of the assistant, ignore the timeline enhancement and fall back to Stella's default selfie behavior for that request.
- Crop `[appearance]`, `[activity]`, and `[location]` to fit the chosen mode. For `direct`, keep only arm's-length close-up to chest-up details (upper-body clothing, hair, expression, immediate background) and omit lower-body items, full-room layout, or any phone/selfie-taking arm wording.


```text
[mirror] A mirror selfie of this person, [activity] at [location], wearing [appearance], with a [emotion] expression, [time_of_day] atmosphere, showing full body reflection.
[direct] A first-person front-camera POV selfie of this person taken at arm's length, [upper-body/close-up activity] at [nearby location], wearing [upper-body appearance], with a [emotion] expression, [time_of_day] atmosphere, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame.
[third_person] A natural third-person photo of this person, [activity] at [location], wearing [appearance], with a [emotion] expression, [time_of_day] atmosphere, natural composition, not a selfie.
```

Then enrich only when supported by timeline facts:

- add `city` and local date/time anchors when they clarify the scene
- add `location_props` as concrete scene details
- add `lighting_hint` for believable light behavior
- add `framing_hint` as a descriptive cue when it strengthens realism
- add `environment_mood` and `social_context` as subtle atmosphere cues
- keep atmosphere cues consistent with supplied facts; do not overwrite trusted weather or lighting details
- do not infer exact weather, season or sky state solely from city/time

For outdoor or outdoor-visible scenes, an optional coherence clause can be:

```text
Keep the visible environment, lighting and clothing consistent with the supplied scene facts and local time.
```

## Examples

### Sparse request, timeline resolves a home study

```text
A mirror selfie of this person, organizing work files at her home study, wearing a casual home outfit, soft warm indoor light, slightly tired but calm, with a focused expression.
```

### Sparse request, cafe by the window, outdoor visible

```text
A first-person front-camera POV selfie of this person taken at arm's length, relaxing by a cozy cafe window seat in Shanghai on 2026-03-28 at 17:40 local time, wearing a light casual top, relaxed and content, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame, with the city softly visible outside the window. Keep the visible environment and lighting consistent with the supplied scene facts.
```

### Sparse selfie request, outdoor city walk

```text
A first-person front-camera POV selfie of this person taken at arm's length, pausing along a riverside street in Hangzhou on 2026-03-28 at 16:20 local time, wearing a stylish casual jacket, relaxed and cheerful, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame. Keep the visible environment and lighting consistent with the supplied scene facts.
```
