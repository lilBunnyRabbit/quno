import type { Idea } from "./db";
import { iso_day } from "./format";
import { list_projects } from "./projects";

const item = ({ created, text }: Idea): string => `- ${iso_day(created)}: ${text.replace(/\n(?=[^\n])/g, "\n  ")}`;

/** Grouped by project, last updated first, ideas without a project at the end. */
export function to_markdown(ideas: readonly Idea[]): string {
  const groups = [...list_projects(ideas).map(({ name }) => ({ name, title: name })), { name: "", title: "No project" }];
  const sections = groups
    .map(({ name, title }) => ({ title, items: ideas.filter((idea) => idea.project === name) }))
    .filter(({ items }) => items.length)
    .map(({ title, items }) => `## ${title}\n\n${items.map(item).join("\n")}`);
  return `${["# Ideas", ...sections].join("\n\n")}\n`;
}
