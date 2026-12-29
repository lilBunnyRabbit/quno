import { read_unsaved, write_unsaved } from "./unsaved";

/** The new idea being written. Shared, so Undo can put text back whichever screen is open. */
class Draft {
  text = $state(read_unsaved("quno.draft"));

  set(text: string): void {
    this.text = text;
    write_unsaved("quno.draft", text);
  }

  /** False when the storage refused the text, or when another window has written its own there since. */
  is_kept(): boolean {
    return !this.text.trim() || read_unsaved("quno.draft") === this.text;
  }
}

export const draft = new Draft();
