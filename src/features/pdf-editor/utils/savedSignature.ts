/** Opt-in storage of one signature (the free plan limit) in this browser only. */
const KEY = "diariotools:signature";

export function loadSavedSignature(): string | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value?.startsWith("data:image/png;base64,") ? value : null;
  } catch {
    return null;
  }
}

export function saveSignature(dataUrl: string): boolean {
  try {
    window.localStorage.setItem(KEY, dataUrl);
    return true;
  } catch {
    return false;
  }
}

export function deleteSavedSignature() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: nothing was saved */
  }
}
