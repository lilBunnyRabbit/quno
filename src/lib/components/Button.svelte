<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  interface Props extends HTMLButtonAttributes {
    variant?: "primary" | "secondary" | "quiet" | "danger";
    children: Snippet;
  }

  const { variant = "secondary", class: extra, children, ...rest }: Props = $props();

  const look = {
    primary: "bg-primary px-4 font-semibold text-background",
    secondary: "bg-background-lightest px-4 font-medium",
    quiet: "px-3 font-medium",
    danger: "px-3 font-medium text-error",
  };
</script>

<button
  type="button"
  class={[
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-[0.9375rem] whitespace-nowrap transition-opacity active:opacity-70 disabled:cursor-default disabled:opacity-38",
    look[variant],
    extra,
  ]}
  {...rest}
>
  {@render children()}
</button>
