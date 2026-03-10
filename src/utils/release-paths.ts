import { join } from "path";

export interface ReleaseFilePaths {
  repoSlug: string;
  prefix: string;
  raw: string;
  preprocessed: string;
  summary: string;
  grouped: string;
  structure: string;
  script: string;
  audio: string;
}

export function getRepoSlug(repo: string): string {
  const parts = repo.split("/").filter(Boolean);
  return parts[parts.length - 1] || repo;
}

export function getReleaseFilePaths(
  repo: string,
  version: string,
  baseDir: string = process.cwd(),
): ReleaseFilePaths {
  const repoSlug = getRepoSlug(repo);
  const prefix = `${repoSlug}-${version}`;

  return {
    repoSlug,
    prefix,
    raw: join(baseDir, "data", "raw", `${prefix}.json`),
    preprocessed: join(baseDir, "data", "preprocessed", `${prefix}.json`),
    summary: join(baseDir, "data", "processed", `${prefix}-summary.json`),
    grouped: join(baseDir, "data", "processed", `${prefix}-grouped.json`),
    structure: join(baseDir, "data", "processed", `${prefix}-structure.json`),
    script: join(baseDir, "data", "scripts", `${prefix}-script.json`),
    audio: join(baseDir, "data", "audio", `${prefix}.mp3`),
  };
}
