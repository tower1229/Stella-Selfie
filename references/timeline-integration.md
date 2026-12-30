# Timeline Integration for Stella

With the native `stella_selfie` plugin, the model supplies the camera mode and optional framing. When `stella-timeline-plugin` (Her) is installed for the same agent workspace, both plugins link automatically through the in-process `SceneProvider v1` protocol (load-order independent, zero cross-plugin flags).

- For a current scene, `stella_selfie` calls Her's `SceneProvider v1` with `mode: "read_only_fast"` and a single-use `before_tool_call` authorization ticket.
- For an earlier scene, `intent: "history"` with `historyQuery` calls `mode: "read_only"` and renders a new image of that past event (never claiming to retrieve a saved file).
- For an imagined scene, `intent: "creative"` with `setting` (and optional verified `city`) skips the timeline completely.
- After an actual state change, Her finishes `timeline_transition` first and binds the committed `event_id` (or failure) to the same turn's `stella_selfie` ticket. Failed transitions stop capture instead of falling back to the old scene.
- Closed interiors omit automatic city/place labels. Outdoor shots append only verified labels from the [offline catalog](../assets/cities.md).
- Captions, `USER.md`, raw transcripts, and internal IDs never enter the image prompt.
- `photoScene` preserves multi-level locations, honors `observed_timestamp` over `local_timestamp` for current-moment winter/night lighting, and strips legacy single-city prefixes only.

See [native plugin integration](plugin-integration.md) for configuration ownership and authorization rules.
