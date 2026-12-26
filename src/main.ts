import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { save_left_edits } from "$lib/edits";
import { ideas } from "$lib/ideas.svelte";
import { nav } from "$lib/nav.svelte";
import { keep_updated } from "$lib/update";

const LOAD_LIMIT_MS = 400;

// The first paint includes the project buttons, but slow storage never holds up writing.
const loading = ideas.load();
await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, LOAD_LIMIT_MS))]);

nav.start((page) => page.name !== "edit" || ideas.find(page.id) !== undefined);

void loading.then(save_left_edits);

mount(App, { target: document.getElementById("app")! });
void keep_updated();
