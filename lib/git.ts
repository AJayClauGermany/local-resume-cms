import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PRIVATE_DIR } from "./content.ts";
import { findLeaks } from "./private.ts";

/** The folders with your content. The code is left out of these commits */
const CONTENT = ["src/_data", "src/resumes", "src/applications", "src/sent"];

function run(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** Commit all the content, each part in its own repository. Returns a message for the user */
export function commitContent(cwd: string): string {
  const result = commitPublic(cwd);
  const dir = join(cwd, "src", PRIVATE_DIR);

  if (!existsSync(dir) || !readdirSync(dir).length) {
    return result;
  }

  return [
    result.trim(),
    "",
    `Private folder: ${hasRepository(dir) ? commitPrivate(dir) : `it has no repository, so there's no history or backup of it. To create one: npm run private -- init`}`,
  ].join("\n");
}

/** Only the content, without touching other staged changes */
function commitPublic(cwd: string): string {
  const git = (...args: string[]) => run(cwd, ...args);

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
    return failure(error);
  }
}

function commitPrivate(dir: string): string {
  try {
    run(dir, "add", "--all");
    const files = run(dir, "diff", "--cached", "--name-only", "-z").split("\0").filter(Boolean);

    if (!files.length) {
      return "Everything was already saved.";
    }

    run(dir, "commit", "-m", commitMessage(files));
    return run(dir, "log", "-1", "--stat", "--format=Saved as %h: %s").trim();
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown): string {
  const { stderr, message } = error as Error & { stderr?: string };
  return `Git couldn't save the changes:\n${stderr || message}`;
}

/** Without its own repository, Git would use the one of the project */
export function hasRepository(dir: string): boolean {
  return existsSync(join(dir, ".git"));
}

/** False if Git could store the private folder in the repository of the project */
export function isPrivateIgnored(cwd: string): boolean {
  try {
    run(cwd, "check-ignore", "--quiet", `src/${PRIVATE_DIR}/data.yml`);
    return !run(cwd, "ls-files", "--", `src/${PRIVATE_DIR}`);
  } catch (error) {
    // 1 = not ignored. Any other code: there's no Git, or it isn't a repository
    return (error as { status?: number }).status !== 1;
  }
}

/** Create a repository only for the private folder. Returns false if it already has one */
export function initPrivate(cwd: string): boolean {
  if (!isPrivateIgnored(cwd)) {
    throw new Error(`Git doesn't ignore src/${PRIVATE_DIR}/. Add it to .gitignore first`);
  }

  const dir = join(cwd, "src", PRIVATE_DIR);
  mkdirSync(dir, { recursive: true });

  if (hasRepository(dir)) {
    return false;
  }
  run(dir, "init", "--quiet");
  return true;
}

/** "Update applications, resumes" */
export function commitMessage(files: string[]): string {
  const areas = files.map((file) => {
    const path = file.replace(/^src\/(_data\/)?/, "");
    return path.includes("/") ? path.split("/").slice(0, -1).pop()! : path.replace(/\.\w+$/, "");
  });
  return `Update ${[...new Set(areas)].sort().join(", ")}`;
}
