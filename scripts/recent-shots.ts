import { InputError } from "./errors";
import { describeObservation, type Locator } from "./scene-provider-protocol";

export type Phase = "submitted" | "unknown" | "unusable" | "generated_not_delivered" | "saved" |
  "handed_off" | "delivered" | "withdrawn";
export interface SavedPhoto {
  text?: string;
  mediaUrls: string[];
  attachments: { type: "image"; mediaUrl: string; mimeType: string; sizeBytes: number }[];
}

type RecordOfShot = {
  owner: string; phase: Phase; expires: number;
  locator?: Locator; clue?: string; saved?: SavedPhoto;
};
const retention = 30 * 60_000;
const maxEntries = 128;
const maxCandidates = 5;

function sameObservation(a: Locator, b: Locator) {
  return a.source === b.source && a.instance === b.instance && a.eventId === b.eventId &&
    a.observedAt === b.observedAt && a.digest === b.digest;
}

// Insertion order is shutter order. A slow save or a late channel result never
// changes that order. Never infer delivery from a text message in the same run.
export class RecentShots {
  private readonly entries = new Map<string, RecordOfShot>();

  clear() { this.entries.clear(); }

  private prune() {
    const now = Date.now();
    for (const [key, item] of this.entries) {
      if (item.phase !== "submitted" && item.expires <= now) this.entries.delete(key);
    }
  }

  get(key: string) {
    this.prune();
    return this.entries.get(key);
  }

  claim(key: string, owner: string, locator?: Locator, clue?: string) {
    if (this.get(key)) return;
    // Dropping an active or uncertain receipt could permit a second paid submission.
    if (this.entries.size >= maxEntries) throw new InputError("BUSY", "近期拍摄记录已满，尚未发出请求。");
    const item: RecordOfShot = { owner, locator, clue, phase: "submitted", expires: Date.now() + retention };
    this.entries.set(key, item);
    return item;
  }

  finish(item: RecordOfShot, phase: Exclude<Phase, "submitted">) {
    if (item.phase === "submitted") item.expires = Date.now() + retention;
    item.phase = phase;
    if (phase !== "saved") delete item.saved;
  }

  private recent(owner: string) {
    this.prune();
    const shots = [...this.entries.values()].filter(item => item.owner === owner).reverse();
    const candidates: RecordOfShot[] = [];
    for (const item of shots) {
      if (item.phase === "handed_off") candidates.push(item);
      if (item.phase === "delivered") {
        candidates.push(item);
        break;
      }
    }
    return { latest: shots[0]?.phase, candidates };
  }

  locate(owner: string) {
    const { latest, candidates } = this.recent(owner);
    return {
      ok: true, code: candidates.length ? "located" : "NO_PREVIOUS", latest,
      ...(candidates.length > maxCandidates && { more: true }),
      candidates: candidates.slice(0, maxCandidates).map(({ phase, clue, locator }) => ({
        type: locator ? "observed" : "creative", status: phase,
        ...(clue && { intended: clue }), ...(locator && { observation: describeObservation(locator) }),
      })),
    };
  }

  requirePrevious(owner: string, locator: Locator) {
    const { candidates } = this.recent(owner);
    if (!candidates.slice(0, maxCandidates).some(item => item.locator && sameObservation(item.locator, locator))) {
      throw new InputError("SCENE_CHANGED", "未找到匹配原来源、时刻和内容的取景，未改用其他场景。");
    }
  }
}
