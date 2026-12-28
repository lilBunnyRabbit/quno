import { expect, test } from "vitest";
import type { Idea } from "./db";
import { to_markdown } from "./markdown";

const at = (day: number): number => new Date(2026, 11, day, 23, 30).getTime();
const idea = (text: string, project: string, day: number): Idea => ({
  id: text, text, project, created: at(day), updated: at(day), state: "new", note: "", state_by: null, state_at: null, revision: 1,
});

test("groups by project with local dates, ideas without a project last", () => {
  const ideas = [idea("Loose", "", 26), idea("Ghost lap", "harepin", 25), idea("Split view", "webos", 24), idea("Rain", "harepin", 5)];
  expect(to_markdown(ideas)).toBe(`# Ideas

## harepin

- 2026-12-25: Ghost lap
- 2026-12-05: Rain

## webos

- 2026-12-24: Split view

## No project

- 2026-12-26: Loose
`);
});

test("keeps every line of a longer idea inside its list item", () => {
  expect(to_markdown([idea("Title\nmore\n\n- a point", "webos", 24)])).toContain("- 2026-12-24: Title\n  more\n\n  - a point\n");
});
