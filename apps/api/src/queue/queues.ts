export const QUEUES = {
  tts: 'tts',
  render: 'render',
  evaluation: 'evaluation',
} as const;

/** BullMQ priority: lower number = processed first. Maps plan priority (1..100, higher = better). */
export function queuePriority(planPriority: number): number {
  return Math.max(1, 101 - Math.min(100, Math.max(1, planPriority)));
}

export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 5000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};
