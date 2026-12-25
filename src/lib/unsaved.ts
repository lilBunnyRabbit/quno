import { toasts } from "./toast.svelte";

/** Every lilbunnyrabbit.github.io page shares this storage, so each key carries the app's name. */
type Key = "quno.draft" | "quno.edits";

let warned = false;

export function read_unsaved(key: Key): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function write_unsaved(key: Key, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    if (warned) return;
    warned = true;
    toasts.error("This phone can't keep unsaved text. Save before you close the app.");
  }
}
