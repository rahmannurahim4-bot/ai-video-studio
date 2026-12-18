export const POLLINATIONS_TEXT_BASE_URL = "https://text.pollinations.ai";
export const POLLINATIONS_IMAGE_BASE_URL = "https://image.pollinations.ai";
export const POLLINATIONS_TEXT_MODEL = "openai-fast";

export function pollinationsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.POLLINATIONS_ENABLED !== "false";
}

export function pollinationsTextModel(env: NodeJS.ProcessEnv = process.env): string {
  return (env.POLLINATIONS_TEXT_MODEL || POLLINATIONS_TEXT_MODEL).trim() || POLLINATIONS_TEXT_MODEL;
}

/** Classic image area is capped at 768x768 while preserving aspect ratio. */
export function pollinationsImageSize(ratio: string): { width: number; height: number } {
  if (ratio === "9:16") return { width: 432, height: 768 };
  if (ratio === "1:1") return { width: 768, height: 768 };
  return { width: 768, height: 432 };
}
