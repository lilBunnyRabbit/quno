<script lang="ts">
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
</script>

<div
  class="pointer-events-none absolute inset-x-4 top-[calc(0.5rem+env(safe-area-inset-top))] z-10 flex justify-center"
  role="status"
>
  {#if toasts.current}
    {@const { text, error, action } = toasts.current}
    {#key toasts.current}
      <div
        class={[
          "pointer-events-auto flex min-h-11 min-w-0 animate-pop-in items-center gap-1 rounded-xl bg-background-lighter pl-4 text-[0.9375rem] font-medium shadow-popover",
          action ? "pr-1" : "pr-4",
          error && "py-2 text-error",
        ]}
      >
        <span class={["min-w-0", !error && "truncate"]}>{text}</span>
        {#if action}
          <Button
            variant="quiet"
            class="text-primary"
            onclick={() => {
              const { run } = action;
              toasts.hide();
              void run();
            }}>{action.label}</Button
          >
        {/if}
      </div>
    {/key}
  {/if}
</div>
