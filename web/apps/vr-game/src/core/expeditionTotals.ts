const KEY = "visionSpaces.expeditions.v1";
type Counter = "dungeons" | "gold" | "gems";

/** Lifetime counters for this browser. Storage can be unavailable in private XR sessions. */
export class ExpeditionTotals {
  dungeons = 0;
  gold = 0;
  gems = 0;

  constructor() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) ?? "{}");
      for (const key of ["dungeons","gold","gems"] as const) {
        if (Number.isSafeInteger(data[key]) && data[key] >= 0) this[key] = data[key];
      }
    } catch { /* Start with an empty ledger. */ }
  }

  add(key: Counter) {
    this[key]++;
    try {
      localStorage.setItem(KEY, JSON.stringify(this));
    } catch { /* Preserve the in-memory counters for the rest of the session. */ }
  }
}
