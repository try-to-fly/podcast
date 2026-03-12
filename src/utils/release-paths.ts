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
  showNotes: string;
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
  const releaseDir = join(baseDir, "data", prefix);

  return {
    repoSlug,
    prefix,
    raw: join(releaseDir, "raw.json"),
    preprocessed: join(releaseDir, "preprocessed.json"),
    summary: join(releaseDir, "summary.json"),
    grouped: join(releaseDir, "grouped.json"),
    structure: join(releaseDir, "structure.json"),
    script: join(releaseDir, "script.json"),
    showNotes: join(releaseDir, "show-notes.txt"),
    audio: join(releaseDir, "audio.mp3"),
  };
}
