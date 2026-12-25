export type Page = { name: "write" } | { name: "list" } | { name: "export" } | { name: "edit"; id: string };

/** Pages stack as write, list, then export or edit, on real history entries so the phone's Back walks them. */
class Nav {
  page = $state.raw<Page>({ name: "write" });

  start(): void {
    history.replaceState({ name: "write" } satisfies Page, "");
    addEventListener("popstate", ({ state }) => (this.page = (state as Page | null) ?? { name: "write" }));
  }

  open(page: Page): void {
    history.pushState(page, "");
    this.page = page;
  }

  back(): void {
    history.back();
  }
}

export const nav = new Nav();
