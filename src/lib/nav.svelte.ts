/** `sent` picks the view: sent ideas, or the new ones without it, as in history entries written by 0.1.0. */
export type Page =
  | { name: "write" }
  | { name: "list"; sent?: boolean }
  | { name: "search" }
  | { name: "export"; sent?: boolean }
  | { name: "sync" }
  | { name: "agents" }
  | { name: "edit"; id: string };

const DOUBLE_TAP_MS = 400;

/** Pages stack as write, list, then search, export, sync, agents or edit, on real history entries so the phone's Back walks them. */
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

  /** Changes the open page in place, so Back does not walk through it. */
  replace(page: Page): void {
    history.replaceState(page, "");
    this.page = page;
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
