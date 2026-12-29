<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { set_state } from "$lib/edits";
  import { count_changes } from "$lib/format";
  import { nav } from "$lib/nav.svelte";
  import { sync } from "$lib/sync.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaCard from "./IdeaCard.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import Toast from "./Toast.svelte";

  let token = $state("");
  let problem = $state("");
  let busy = $state(false);
  let confirming = $state(false);
  let everywhere = $state<HTMLElement>();
  let left = false;

  const waiting = $derived(
    sync.waiting ? `${count_changes(sync.waiting)} ${sync.waiting === 1 ? "waits" : "wait"} to be sent.` : "",
  );

  void sync.run();
  onDestroy(() => (left = true));

  async function log_in(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (!token.trim()) {
      problem = "Enter the token first.";
      return;
    }
    busy = true;
    problem = await sync.log_in(token);
    busy = false;
    if (problem) return;
    token = "";
    if (!left) nav.back();
    toasts.show("Logged in");
  }

  async function log_out() {
    if (busy) return;
    busy = true;
    const failed = await sync.log_out();
    busy = false;
    if (sync.login === "out") confirming = false;
    if (failed) toasts.error(failed);
    else toasts.show("Logged out. Ideas stay on this device.");
  }

  async function log_out_everywhere() {
    if (busy) return;
    busy = true;
    const failed = await sync.log_out_everywhere();
    busy = false;
    if (sync.login === "out") confirming = false;
    if (failed) toasts.error(failed);
    else toasts.show("All devices are logged out");
  }

  /** The button that was tapped goes away, so the focus moves to the last one of what replaces it. */
  async function confirm(open: boolean) {
    // The second half of a double tap would press what took the button's place.
    nav.mark_changed();
    confirming = open;
    await tick();
    everywhere?.querySelector<HTMLElement>("button:last-of-type")?.focus();
  }
</script>

<ScreenHeader title="Sync" />

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <div class="mx-auto grid max-w-2xl gap-6 px-4 pt-1 pb-6">
    {#if sync.login === "out"}
      <p class="px-1 text-pretty text-foreground/80">
        Log in to have the same ideas on all your devices. Until then they are saved on this device. {waiting}
      </p>
      <form class="grid gap-3" method="post" onsubmit={log_in}>
        <!-- Password managers save a password only together with a name. -->
        <input type="text" name="username" autocomplete="username" value="quno" hidden readonly />
        <label class="grid gap-2">
          <span class="px-1 font-medium">Token</span>
          <input
            bind:value={token}
            oninput={() => (problem = "")}
            class="h-12 w-full rounded-lg bg-background-darker px-3.5 caret-primary ring-1 ring-foreground/36 outline-none ring-inset focus:ring-2 focus:ring-cottontail"
            type="password"
            name="password"
            autocomplete="current-password"
            enterkeyhint="go"
            aria-invalid={problem !== ""}
            aria-describedby="login-hint"
          />
        </label>
        <p
          id="login-hint"
          role={problem ? "alert" : undefined}
          class={["px-1 text-ui", problem ? "text-error" : "text-foreground/80"]}
        >
          {problem || "The token you set for your server. quno does not store it."}
        </p>
        <Button type="submit" variant="primary" class="min-h-12" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </Button>
      </form>
    {:else}
      <p class="px-1 text-pretty text-foreground/80" aria-live="polite">
        {#if sync.problem}
          {sync.problem} {waiting} Your ideas are saved on this device, and quno tries again on its own.
        {:else if sync.login === "unknown"}
          Connecting…
        {:else if !sync.complete}
          Getting your ideas…
        {:else}
          {waiting || (sync.refused.length ? "Everything else is synced." : "Everything is synced.")}
        {/if}
      </p>
      {#if sync.refused.length}
        <section class="grid gap-3">
          <h2 class="px-1 font-semibold">{count_changes(sync.refused.length)} refused</h2>
          <p class="px-1 text-pretty text-foreground/80">
            The server did not accept this. It is still saved on this device. Open the idea to change it, or try again.
          </p>
          <ul class="grid gap-3">
            {#each sync.refused as { idea, reason }, index (index)}
              <IdeaCard
                {idea}
                onclick={() => nav.open({ name: "edit", id: idea.id })}
                onstate={(state) => set_state([idea.id], state)}
              />
              <li class="-mt-1 px-1 text-ui text-error wrap-anywhere">Reason: {reason}</li>
            {/each}
          </ul>
          <Button onclick={() => sync.retry().catch(() => toasts.error("Couldn't try again"))}>Try again</Button>
        </section>
      {/if}
      {#if sync.login === "in"}
        <Button onclick={() => nav.open({ name: "agents" })}>What agents can see</Button>
        <div class="grid gap-2">
          <Button disabled={busy} onclick={log_out}>Log out</Button>
          <p class="px-1 text-center text-ui text-foreground/80">Your ideas stay on this device.</p>
        </div>
        <div bind:this={everywhere} class="grid gap-2" role="group" aria-labelledby={confirming ? "everywhere-hint" : undefined}>
          {#if confirming}
            <p id="everywhere-hint" class="px-1 pb-1 text-pretty">
              Log out all devices? Every device has to log in again, this one too. Ideas already on a device stay there,
              and agents stay connected.
            </p>
            <Button class="text-error" disabled={busy} onclick={log_out_everywhere}>Yes, log out all devices</Button>
            <Button variant="quiet" disabled={busy} onclick={() => confirm(false)}>Cancel</Button>
          {:else}
            <Button variant="quiet" disabled={busy} onclick={() => confirm(true)}>Log out all devices</Button>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</div>

<Toast />
<div class="h-[env(safe-area-inset-bottom)] shrink-0"></div>
