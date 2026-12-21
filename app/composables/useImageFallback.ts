import type { ComponentPublicInstance } from 'vue'

/**
 * Detects images that failed to load, including failures that happened
 * during server-rendered page load *before* hydration attached the
 * `@error` listener (Vue never sees those events). Bind `onError` to the
 * image's `@error` and `check` to its template ref: on mount, `check`
 * also treats an already-complete image with no pixels as failed.
 */
export function useImageFallback() {
  const failed = ref(new Set<string>())

  function markFailed(key: string) {
    if (failed.value.has(key)) return
    failed.value = new Set(failed.value).add(key)
  }

  function check(key: string) {
    return (el: Element | ComponentPublicInstance | null) => {
      if (!(el instanceof HTMLImageElement)) return
      if (el.complete && el.naturalWidth === 0) markFailed(key)
    }
  }

  return {
    isFailed: (key: string) => failed.value.has(key),
    onError: markFailed,
    check,
  }
}
