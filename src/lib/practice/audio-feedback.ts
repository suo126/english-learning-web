/**
 * Pure user-facing feedback and retry URL helpers for ListeningPlayer.
 * Zero React/DOM dependencies so they can be unit-tested directly.
 */

export const AUDIO_STALL_TIMEOUT_MESSAGE =
  "音频加载超过 15 秒，可能是网络较慢。你的作答不会丢——点「重试加载」再试一次，或先看听力原文继续练习。";

/**
 * Maps HTMLMediaElement MediaError codes into actionable Simplified Chinese
 * guidance without exposing technical filenames or raw browser errors.
 */
export function describeAudioFailure(errorCode?: number | null): string {
  if (errorCode === 2) {
    return "网络连接中断或音频加载失败，请检查网络后重试。你的作答不会丢。";
  }
  if (errorCode === 3 || errorCode === 4) {
    return "音频暂时无法播放（文件不可用或格式不受支持），可先看听力原文。你的作答不会丢。";
  }
  return "音频加载失败，可能是网络不稳定。你的作答不会丢，可点「重试加载」或先看听力原文。";
}

/**
 * Builds a cache-busting audio URL for explicit retries while preserving
 * existing query parameters and any URL #hash fragment.
 */
export function buildRetryAudioSrc(src: string, nonce: number): string {
  if (!src || !Number.isFinite(nonce) || nonce <= 0) {
    return src;
  }
  const safeNonce = Math.floor(nonce);
  const hashIdx = src.indexOf("#");
  const base = hashIdx >= 0 ? src.slice(0, hashIdx) : src;
  const hash = hashIdx >= 0 ? src.slice(hashIdx) : "";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}_r=${safeNonce}${hash}`;
}
