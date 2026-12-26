import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findLeaks } from "./private.ts";

/** The folders with your content. The code is left out of these commits */
const CONTENT = ["src/_data", "src/resumes", "src/applications", "src/sent"];

/** Commit only the content, without touching other staged changes. Returns a message for the user */
export function commitContent(cwd: string): string {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  try {
    const paths = CONTENT.filter((path) => existsSync(join(cwd, path)));
    // With -z the paths aren't quoted. Without renames, there's only a path per entry
    const files = git("status", "--porcelain", "-z", "-uall", "--no-renames", "--", ...paths)
      .split("\0")
      .filter(Boolean)
      .map((line) => line.slice(3));

    if (!files.length) {
      return "Everything was already saved.";
    }

    const leaks = findLeaks(cwd, files);

    if (leaks.length) {
      return [
        "Nothing was saved, because these files contain private values:",
        ...leaks.map(({ file, name }) => `  ${file}: write $private.${name} instead`),
      ].join("\n");
    }

    // Pass the files and not the folders: Git fails if one of the folders is ignored
    git("add", "--all", "--", ...files);
    git("commit", "-m", commitMessage(files), "--", ...files);
    return git("log", "-1", "--stat", "--format=Saved as %h: %s");
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    return `Git couldn't save the changes:\n${stderr || message}`;
  }
}

/** "Update applications, resumes" */
export function commitMessage(files: string[]): string {
  const areas = files.map((file) => {
    const path = file.replace(/^src\/(_data\/)?/, "");
    return path.includes("/") ? path.split("/").slice(0, -1).pop()! : path.replace(/\.\w+$/, "");
  });
  return `Update ${[...new Set(areas)].sort().join(", ")}`;
}
