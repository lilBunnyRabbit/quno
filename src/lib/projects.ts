import type { Idea } from "./db";

export interface Project {
  name: string;
  count: number;
  updated: number;
}

export const clean_name = (name: string): string => name.normalize("NFC").trim().replace(/\s+/g, " ");

const name_key = (name: string): string => clean_name(name).toLowerCase();

/** Projects exist only through their ideas. Last updated first. */
export function list_projects(ideas: readonly Idea[]): Project[] {
  const projects = new Map<string, Project>();
  for (const { project: name, updated } of ideas) {
    if (!name) continue;
    const project = projects.get(name);
    if (project) {
      project.count++;
      project.updated = Math.max(project.updated, updated);
    } else {
      projects.set(name, { name, count: 1, updated });
    }
  }
  return [...projects.values()].sort((a, b) => b.updated - a.updated || a.name.localeCompare(b.name));
}

export function find_project(projects: readonly Project[], name: string): Project | undefined {
  const key = name_key(name);
  return projects.find((project) => name_key(project.name) === key);
}

export function search_projects(projects: readonly Project[], query: string): Project[] {
  const key = name_key(query);
  return projects.filter((project) => name_key(project.name).includes(key));
}
