<script lang="ts">
  import { onDestroy } from "svelte";
  import { HiddenProjects } from "$lib/hidden.svelte";
  import { ideas } from "$lib/ideas.svelte";
  import { sync } from "$lib/sync.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import Toast from "./Toast.svelte";

  const agents = new HiddenProjects(sync, () => ideas.projects.map(({ name }) => name));
  const ask = () => void agents.ask();

  let left = false;

  ask();
  onDestroy(() => {
    left = true;
    agents.close();
  });

  async function toggle(project: string) {
    if (agents.saving) return;
    const hide = !agents.is_hidden(project);
    const done = await agents.set(project, hide);
    if (done === false) toasts.error(`Couldn't ${hide ? "hide" : "show"} it. Try again.`);
    // The screen itself would have said so.
    else if (done === null && left) {
      const reason = sync.login === "out" ? "You are logged out." : "No answer from the server.";
      toasts.error(`${reason} Check what agents can see.`);
    }
  }
</script>

<svelte:window ononline={ask} onoffline={ask} />
<svelte:document
  onvisibilitychange={() => {
    if (!document.hidden) ask();
  }}
/>

{#snippet row(label: string, project: string)}
  {@const visible = !agents.is_hidden(project)}
  <li class="border-t border-foreground/8 first:border-t-0">
    <button
      type="button"
      role="switch"
      aria-checked={visible}
      aria-disabled={agents.saving}
      class="flex min-h-13 w-full items-center gap-4 px-4 py-2.5 text-left -outline-offset-2 active:bg-foreground/8"
      onclick={() => toggle(project)}
    >
      <span class="min-w-0 flex-1 wrap-anywhere">{label}</span>
      <span
        class={[
          "flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors",
          visible ? "bg-primary" : "bg-background-darker ring-2 ring-foreground/36 ring-inset",
        ]}
      >
        <span
          class={["size-5 rounded-full transition-transform", visible ? "translate-x-5 bg-background" : "bg-foreground/80"]}
        ></span>
      </span>
    </button>
  </li>
{/snippet}

<ScreenHeader title="What agents can see" />

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <div class="mx-auto grid max-w-2xl gap-6 px-4 pt-1 pb-6">
    <p class="px-1 text-pretty text-foreground/80">
      Agents can read every idea that is not hidden. Switch a project off to hide its ideas. This stops new reads, not
      what an agent has already read.
    </p>
    {#if agents.known}
      <ul
        class={["overflow-hidden rounded-xl bg-background-light transition-opacity", agents.saving && "opacity-60 delay-200"]}
        aria-label="Agents can see"
      >
        {@render row("No project", "")}
        {#each agents.projects as project (project)}
          {@render row(project, project)}
        {/each}
      </ul>
    {:else if sync.login === "out" || agents.problem}
      <div class="grid gap-3">
        <p class="px-1 text-pretty" role="alert">
          {#if sync.login === "out"}
            You are logged out. This screen needs a connection to your server. Go back to log in, then open it again.
          {:else}
            {agents.problem} This screen needs a connection to your server.
          {/if}
        </p>
        <Button disabled={agents.asking} onclick={ask}>{agents.asking ? "Trying…" : "Try again"}</Button>
      </div>
    {:else}
      <p class="px-1 text-foreground/80" role="status">Asking the server…</p>
    {/if}
  </div>
</div>

<Toast />
<div class="h-[env(safe-area-inset-bottom)] shrink-0"></div>
