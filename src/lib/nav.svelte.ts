export type Page = { name: "write" } | { name: "list" } | { name: "export" } | { name: "edit"; id: string };

const DOUBLE_TAP_MS = 400;

/** Pages stack as write, list, then export or edit, on real history entries so the phone's Back walks them. */
class Nav {
  page = $state.raw<Page>({ name: "write" });
  private changed_at = -Infinity;

  /** `exists` is false for a page whose idea is gone; Back and Forward skip those. */
  start(exists: (page: Page) => boolean): void {
    history.replaceState({ name: "write" } satisfies Page, "");
    addEventListener("popstate", ({ state }) => {
      const page = (state as Page | null) ?? { name: "write" };
      if (exists(page)) this.show(page);
      else this.back();
    });
  }

  open(page: Page): void {
    history.pushState(page, "");
    this.show(page);
  }

  /** The page changed under the finger: a second tap now would press whatever took the button's place. */
  just_changed(): boolean {
    return performance.now() - this.changed_at < DOUBLE_TAP_MS;
  }

  back(): void {
    history.back();
  }

  private show(page: Page): void {
    this.page = page;
    this.changed_at = performance.now();
  }
}

export const nav = new Nav();
