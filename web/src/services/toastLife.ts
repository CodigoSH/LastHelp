/** How long a toast stays: a failure has to be read and acted on, so it does not leave with the successes. */
const LIFE = { success: 3000, info: 3000, warning: 6000, error: 9000 } as const;
/** With something to press, long enough to reach it. */
const WITH_ACTION = 6000;

export function lifeOf(o: { kind?: keyof typeof LIFE; action?: unknown; duration?: number }): number {
  if (o.duration !== undefined) return o.duration;
  return Math.max(LIFE[o.kind ?? "success"], o.action ? WITH_ACTION : 0);
}
