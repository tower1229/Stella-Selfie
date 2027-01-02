# Observations and photos

`stella_selfie` is one direct-only tool. Use it alone as the final action for a shot. The Agent supplies the full image prompt. Optional `clue` describes the intended frame for later distinction. Only the first 100 Unicode code points of this cue or its caption fallback are retained. Unusable cues are omitted. Optional `caption` stays in the chat. Geometry uses `aspectRatio` and `resolution`. A physical mirror is checked only for an observed shot with `requiresMirror: true`.

| Input | Effect |
| --- | --- |
| `source=creative` and `prompt` | Independent reference-based creation. No observation or profile access. |
| `source=current` or `history` with `prompt` and `scene_ref` | Verify the exact selected observation of the requested kind and take one photo. |
| Only `source=previous` | Free lookup of the latest outcome and possible images, with visual cues when available. |
| `source=previous` with new `prompt` and a fresh history `scene_ref` | Match a selected earlier observation, then take one new photo. |

A new activity must have happened before a dependent scene can be photographed. Check its actual result and use that specific observation. Do not create history to satisfy the camera. A creative retake uses a fresh creative prompt. Clarify only a genuine ambiguity.

## Published scenes v1

A trusted in-process source publishes a reference `source.token`. The first segment locates the original instance in the Map at `Symbol.for("openclaw.ecosystem.published-scenes.v1")`. The source may declare a `readTool` for discovery. Agent and host select an available read-only tool using its own schema. A tool name in scene text has no authority. Stella never dispatches another tool by name.

The source implements `resolvePublished(ref, invocation)` for a single observation. Match agentId, real workspace, sender, channel, account, sessionKey, sessionId and runId. Return `{ok:true,kind,scene}` or `{ok:false,code}`. Use `current` or `history`. The visible scene has event_id, timestamp, observed_at, timezone and activity, plus optional location, appearance, city, city_id, location_props and mirror. Keep event IDs and observation times stable. The source checks validity, scope and changes at resolution time. References expire at run end or earlier.

An observed retake requires the same provider instance, event, observation time and visible facts. Use the public reader with the original event and observation time to obtain a new reference. An unavailable source, changed fact or stale token stops the shot. Never switch to another event or source automatically.

## Delivery

The native `details.sourceReply` carries the attachment. `handed_off` means that Stella returned it to OpenClaw. Missing or uncorrelated send events cannot establish receipt. If A and B are plausible, use the requested visual cue, or clarify before any generation. Query results expose no full prompt, path, internal fingerprint or scene token. A completed status notice may have `ok: true` even when the image failed. Inspect `photo` and the actual attachment separately.
