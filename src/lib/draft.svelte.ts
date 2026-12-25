import { toasts } from "./toast.svelte";

export interface EditDraft {
  id: string;
  text: string;
}

const DRAFT = "quno.draft";
const EDIT = "quno.edit";

let warned = false;

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    if (warned) return;
    warned = true;
    toasts.error("This phone can't keep unsaved text. Save before you close the app.");
  }
}

/** The new idea being written. Shared, so Undo can put text back whichever screen is open. */
class Draft {
  text = $state(read(DRAFT));

  set(text: string): void {
    this.text = text;
    write(DRAFT, text);
  }
}

export const draft = new Draft();

export function read_edit(): EditDraft | undefined {
  try {
    return JSON.parse(read(EDIT)) as EditDraft;
  } catch {
    return undefined;
  }
}
export const write_edit = (draft: EditDraft): void => write(EDIT, JSON.stringify(draft));
export const clear_edit = (): void => write(EDIT, "");
