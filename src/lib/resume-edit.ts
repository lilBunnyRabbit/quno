import { write_edit, type EditDraft } from "./draft.svelte";
import { nav } from "./nav.svelte";

/** Opens an idea with text that was typed but never saved. */
export function resume_edit(edit: EditDraft): void {
  write_edit(edit);
  if (nav.page.name === "write") nav.open({ name: "list" });
  nav.open({ name: "edit", id: edit.id });
}
