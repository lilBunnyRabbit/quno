<script lang="ts">
  import AgentsScreen from "$lib/components/AgentsScreen.svelte";
  import EditScreen from "$lib/components/EditScreen.svelte";
  import ExportScreen from "$lib/components/ExportScreen.svelte";
  import ListScreen from "$lib/components/ListScreen.svelte";
  import SearchScreen from "$lib/components/SearchScreen.svelte";
  import SyncScreen from "$lib/components/SyncScreen.svelte";
  import WriteScreen from "$lib/components/WriteScreen.svelte";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";

  /** `null` shows every idea, an empty string the ones without a project. */
  let chosen = $state<string | null>(null);
  const filter = $derived(chosen === null || ideas.list.some((idea) => idea.project === chosen) ? chosen : null);
</script>

<svelte:document
  onclickcapture={(event) => {
    if (!nav.just_changed()) return;
    event.preventDefault();
    event.stopPropagation();
  }}
  onvisibilitychange={() => {
    if (!document.hidden) void ideas.load();
  }}
/>

<main class="flex h-full flex-col">
  {#if nav.page.name === "write"}
    <WriteScreen />
  {:else if nav.page.name === "list"}
    <ListScreen sent={nav.page.sent ?? false} {filter} onfilter={(project) => (chosen = project)} />
  {:else if nav.page.name === "search"}
    <SearchScreen {filter} onfilter={(project) => (chosen = project)} />
  {:else if nav.page.name === "export"}
    <ExportScreen sent={nav.page.sent ?? false} {filter} onfilter={(project) => (chosen = project)} />
  {:else if nav.page.name === "sync"}
    <SyncScreen />
  {:else if nav.page.name === "agents"}
    <AgentsScreen />
  {:else}
    {#key nav.page}
      <EditScreen id={nav.page.id} />
    {/key}
  {/if}
</main>
