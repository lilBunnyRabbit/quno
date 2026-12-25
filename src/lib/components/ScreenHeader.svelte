<script lang="ts">
  import type { Snippet } from "svelte";
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import { nav } from "$lib/nav.svelte";
  import Button from "./Button.svelte";

  interface Props {
    title: string;
    children?: Snippet;
  }

  const { title, children }: Props = $props();
</script>

<header class="mx-auto flex min-h-15 w-full max-w-2xl shrink-0 items-center gap-1 px-1 pt-[env(safe-area-inset-top)]">
  <Button variant="quiet" aria-label="Back" onclick={() => nav.back()}>
    <CaretLeftIcon class="size-5" weight="bold" />
  </Button>
  <h1 class="flex-1 text-lg font-semibold">{title}</h1>
  {@render children?.()}
</header>
