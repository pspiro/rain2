const KEY_STORAGE = 'rain.freelancerKey';

/** The freelancer API key is the only credential (no login) — stored locally. */
export function getKey(): string | null {
  return localStorage.getItem(KEY_STORAGE);
}
export function setKey(key: string): void {
  localStorage.setItem(KEY_STORAGE, key);
}
export function clearKey(): void {
  localStorage.removeItem(KEY_STORAGE);
}
