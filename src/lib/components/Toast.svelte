<script lang="ts">
  import { nav } from "$lib/nav.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import StateBadge from "./StateBadge.svelte";
</script>

<!-- Sits on top of the screen's bottom bar without taking space, clear of the header and the buttons. -->
<div class="relative z-10 h-0 shrink-0">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center"
    role="status"
    onmousedown={(event) => event.preventDefault()}
  >
    {#if toasts.current}
      {@const { text, state, error, action } = toasts.current}
      {#key toasts.current}
        <div
          class={[
            "pointer-events-auto flex min-h-11 min-w-0 animate-pop-in items-center gap-1 rounded-xl bg-background-lighter pl-4 text-[0.9375rem] font-medium shadow-popover",
            action ? "pr-1" : "pr-4",
            error && "py-2 text-error",
          ]}
        >
          <span class={["min-w-0", !error && "truncate"]}>{text}</span>
          {#if state}<span class="ml-1 flex"><StateBadge {state} /></span>{/if}
          {#if action}
            <Button
              variant="quiet"
              class="text-primary"
              onclick={() => {
                const { run } = action;
                toasts.hide();
                // A second tap would press what the message covered.
                nav.mark_changed();
                void run();
              }}>{action.label}</Button
            >
          {/if}
        </div>
      {/key}
    {/if}
  </div>
</div>
