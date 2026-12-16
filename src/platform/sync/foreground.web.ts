// The tab is visible (r13-s3a A10: the change query runs only then; a hidden tab asks nothing).

export function isForeground(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}
