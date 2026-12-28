import { expect, test } from "vitest";
import type { Idea } from "./db";
import { clean_name, find_project, list_projects, search_projects } from "./projects";

const idea = (project: string, updated: number): Idea => ({ id: `${project}${updated}`, text: "x", project, created: 0, updated, state: "new", note: "", state_by: null, state_at: null, revision: 1 });

const projects = list_projects([idea("webos", 1), idea("harepin", 5), idea("", 9), idea("Life", 3), idea("webos", 4)]);

test("sorts by the newest update of any idea in the project", () => {
  expect(projects).toEqual([
    { name: "harepin", count: 1, updated: 5 },
    { name: "webos", count: 2, updated: 4 },
    { name: "Life", count: 1, updated: 3 },
  ]);
});

test("matches names whatever the case or spacing", () => {
  expect(find_project(projects, " WebOS ")?.name).toBe("webos");
  expect(find_project(projects, "web")).toBeUndefined();
  expect(clean_name("  my   app ")).toBe("my app");
});

test("search matches any part of the name and keeps the order", () => {
  expect(search_projects(projects, "E").map(({ name }) => name)).toEqual(["harepin", "webos", "Life"]);
  expect(search_projects(projects, "os").map(({ name }) => name)).toEqual(["webos"]);
  expect(search_projects(projects, "")).toHaveLength(3);
});
