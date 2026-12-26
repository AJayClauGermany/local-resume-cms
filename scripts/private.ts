/**
 * `npm run private`: check the private data without showing it. Safe to run by an AI agent
 * `npm run private -- init`: create a repository for the private folder
 */
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { migrate, PRIVATE_DIR } from "../lib/content.ts";
import { hasRepository, initPrivate, isPrivateIgnored } from "../lib/git.ts";
import { contentReferences, findLeaks, PRIVATE_FILE, readPrivate } from "../lib/private.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "src");
const dir = `src/${PRIVATE_DIR}`;

migrate(src);

if (process.argv[2] === "init") {
  try {
    console.log(
      initPrivate(root)
        ? `Created a repository in ${dir}/. The "commit" action of the CMS saves in both.

To have a backup, create an empty PRIVATE repository (in GitHub, for example), and:

  git -C ${dir} add --all
  git -C ${dir} commit -m "Start"
  git -C ${dir} remote add origin <url>
  git -C ${dir} push -u origin HEAD

In another computer, after cloning the project: git clone <url> ${dir}`
        : `${dir}/ already has a repository.`,
    );
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
  process.exit();
}

const names = Object.keys(readPrivate(src));
const missing = [...contentReferences(src)].filter((name) => !names.includes(name));

console.log(`Available: ${names.map((name) => `$private.${name}`).join(", ") || "none"}`);

if (missing.length) {
  console.log(`Used, but without a value in src/${PRIVATE_FILE}: ${missing.join(", ")}`);
}

console.log(
  hasRepository(join(root, dir))
    ? `${dir}/ has its own repository.`
    : `${dir}/ has no repository, so there's no backup of it. To create one: npm run private -- init`,
);

if (!isPrivateIgnored(root)) {
  console.error(`\nGit doesn't ignore ${dir}/, or some of its files were already committed. Add it to .gitignore, and run: git rm -r --cached ${dir}`);
  process.exitCode = 1;
}

const leaks = findLeaks(root);

if (leaks.length) {
  console.error("\nThese files contain private values, and Git doesn't ignore them:");
  leaks.forEach(({ file, name }) => console.error(`  ${file} → replace it with $private.${name}`));
  process.exitCode = 1;
} else {
  console.log("No private values found in the files stored in Git.");
}
