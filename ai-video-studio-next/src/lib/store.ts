import type { Project } from "./types";
import { createStarterProject } from "./types";

const STORAGE_KEY = "aivstudio.projects.v1";
export function readProjects(): Project[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [createStarterProject()];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item) => item && typeof item.id === "string" && Array.isArray(item.scenes))) return parsed as Project[];
  } catch { /* corrupted local draft: recover with the starter project */ }
  return [createStarterProject()];
}
export function writeProjects(projects: Project[]): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects)); }
  catch { window.dispatchEvent(new CustomEvent("studio-storage-error")); }
}
export function newProject(title = "Film Baru"): Project {
  const project = createStarterProject();
  return { ...project, id: crypto.randomUUID(), title, synopsis: "", script: "", scenes: [], characters: [], environments: [], assets: [], updatedAt: new Date().toISOString() };
}
