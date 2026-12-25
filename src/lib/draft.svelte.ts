export interface EditDraft {
  id: string;
  text: string;
}

const DRAFT = "quno.draft";
const EDIT = "quno.edit";

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string): boolean {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** The new idea being written. Shared, so Undo can put text back whichever screen is open. */
class Draft {
  text = $state(read(DRAFT));

  /** False when the browser refused to store it, so closing the app would lose the text. */
  set(text: string): boolean {
    this.text = text;
    return write(DRAFT, text);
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
export const write_edit = (draft: EditDraft): boolean => write(EDIT, JSON.stringify(draft));
export const clear_edit = (): boolean => write(EDIT, "");
