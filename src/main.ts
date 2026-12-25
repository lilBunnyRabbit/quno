import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { clear_edit, read_edit, type EditDraft } from "$lib/draft.svelte";
import { ideas } from "$lib/ideas.svelte";
import { nav } from "$lib/nav.svelte";
import { resume_edit } from "$lib/resume-edit";
import { toasts } from "$lib/toast.svelte";
import { keep_updated } from "$lib/update";

const LOAD_LIMIT_MS = 400;

// The first paint includes the project buttons, but slow storage never holds up writing.
const loading = ideas.load();
await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, LOAD_LIMIT_MS))]);

const edit = read_edit();
nav.start();
if (edit && ideas.find(edit.id)) resume_edit(edit);
else if (edit) void loading.then(() => offer_edit(edit));

function offer_edit(edit: EditDraft): void {
  if (ideas.find(edit.id)) {
    toasts.show("You have an unsaved edit", { label: "Keep editing", run: () => resume_edit(edit) });
  } else if (ideas.readable) {
    clear_edit();
  }
}

mount(App, { target: document.getElementById("app")! });
void keep_updated();
