import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { draft } from "$lib/draft.svelte";
import { save_left_edits } from "$lib/edits";
import { ideas } from "$lib/ideas.svelte";
import { nav } from "$lib/nav.svelte";
import { saving } from "$lib/saving.svelte";
import { add_shared, take_shared } from "$lib/shared";
import { sync } from "$lib/sync.svelte";
import { update } from "$lib/update.svelte";

const LOAD_LIMIT_MS = 400;

const shared = take_shared();
if (shared) draft.set(add_shared(draft.text, shared));

// A share can open quno on top of a frozen older copy of itself. Back to that copy must not bring its old draft with it.
addEventListener("pageshow", ({ persisted }) => {
  if (persisted) location.reload();
});

// The first paint includes the project buttons, but slow storage never holds up writing.
const loading = ideas.load();
await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, LOAD_LIMIT_MS))]);

nav.start((page) => page.name !== "edit" || ideas.find(page.id) !== undefined);

// Counts as saving until its message is up, or a restart into a new version could come first and lose it.
void loading.then(() => saving.during(save_left_edits())).finally(() => sync.start());

mount(App, { target: document.getElementById("app")! });
void update.start();
