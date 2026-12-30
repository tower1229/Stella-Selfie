# Timeline Integration for Stella

The native `stella_selfie` tool takes the lens, framing and intent. With Her installed for the same agent workspace, Stella discovers the in-process `SceneProvider v2` first. A host with only `SceneProvider v1` supports read-only current and historical lookups.

| User intent | Camera request | What Her does |
| --- | --- | --- |
| “Send me a selfie.” | `{"mode":"direct"}` | After local checks, `observeCurrent` reuses an active event or, when authorized, advances an existing journey or establishes an ordinary scene. No separate query is needed. |
| “Try this on and take a mirror shot.” | A successful `timeline_transition` followed by `{"mode":"mirror"}` | Check the committed event ID. Stop on a failed transition or missing mirror. |
| “A closer view of that last one.” | `{"intent":"previous","mode":"mirror","composition":"closer"}` for a mirror shot | `revisitScene` checks the previous event and observation time. Ask for clarification if the session reference is gone. |
| “The coat you tried on before.” | `{"intent":"history","historyQuery":"试穿橘色风衣","mode":"mirror"}` | `readScene` searches earlier records in `read_only` mode. Neither historical path changes the present. |
| “Imagine you're in a park.” | `{"intent":"creative","setting":"公园"}` | No timeline call. An explicit city is checked against the [offline catalog](../assets/cities.md). |

Stella retains only an in-memory session reference to the most recent successfully prepared shot. A failed shot leaves it intact. A creative shot has no event and clears it. A retake renders a new image. Reusing the scene does not retrieve the old file or guarantee identical pixels.

`photoScene` preserves the immediate location, time, actual outfit and observed lighting. Indoor shots omit automatic city labels. The prompt excludes captions, raw transcripts, `USER.md`, paths and internal IDs. See [native integration](plugin-integration.md) for the single-use ticket and configuration.
