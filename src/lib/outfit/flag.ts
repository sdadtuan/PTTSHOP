export function outfitComposerEnabled(env?: { OUTFIT_COMPOSER_ENABLED?: string }) {
  const source = env ?? (process.env as { OUTFIT_COMPOSER_ENABLED?: string });
  return source.OUTFIT_COMPOSER_ENABLED === "1";
}
