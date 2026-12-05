// Gold a point of experience is worth to the computer (a leaf, read by the plan and by the battle setup's stake).
const env = (k: string) => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[k];
/** Gold a point of the main hero's experience is worth (its levels win the later fights); another hero's. */
export const XP_MAIN = Number(env("FR_XP") ?? 4);
export const XP_OTHER = Number(env("FR_XP2") ?? 0.3);
