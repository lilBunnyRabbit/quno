import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { read_edit } from "$lib/draft.svelte";
import { ideas } from "$lib/ideas.svelte";
import { nav } from "$lib/nav.svelte";
import { keep_updated } from "$lib/update";

const LOAD_LIMIT_MS = 400;

// The first paint includes the project buttons, but slow storage never holds up writing.
await Promise.race([ideas.load(), new Promise((resolve) => setTimeout(resolve, LOAD_LIMIT_MS))]);

const edit = read_edit();
nav.start(edit && ideas.find(edit.id) ? [{ name: "list" }, { name: "edit", id: edit.id }] : []);

mount(App, { target: document.getElementById("app")! });
void keep_updated();
