# Guide for AI agents

Local resume CMS built with [Lume](https://lume.land). All the content is YAML in `src/`, so you can help by editing files. The README explains the features; this is what you need to work safely.

## Private data

- **Don't read or print `src/private/data.yml`, `src/private/sent-values/` nor `_site/`** (the built pages include the private values), unless the user asks for it.
- The rest of `src/private/` has resumes and applications that the user doesn't want to publish. Read them only if the task needs it, and don't copy their content to other files, commits or pull requests.
- `src/private/` can be a Git repository inside the project. Never add it to the repository of the project, and don't push it.
- To use a private value, write its name: `$private.email`. Don't write emails, phones or addresses of the user in any other file.
- `npm run private` shows the available names without their values, and fails if a private value was pasted in a file that Git stores. Run it before committing.
- If a value is missing, ask the user to add it in <http://localhost:3000/admin/document/private/edit>. Don't ask for it in the chat.

## Content

| Path                                | Content                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| `src/_data/profile.yml`             | `name`, `headline`, `email`, `phone`, `location`, `links`      |
| `src/_data/library/<library>/*.yml` | Reusable entries, one per file                                 |
| `src/resumes/*.yml`                 | `title`, `focus`, `blocks`, `contact`, `theme`, `paper`…       |
| `src/applications/*.yml`            | One per application. `timeline` is a list of `event` and `date` |
| `src/private/{resumes,applications,sent}/*.yml` | The same content, ignored by Git. Create the new applications here |
| `src/sent/*.yml`                    | What was sent. **Never edit these files**                      |

- The fields of each library and block are in the front matter of `src/_components/blocks/` and `src/_components/custom/`. The events of the timeline are in `lib/applications.ts`.
- Dates are `YYYY-MM` or `YYYY`. Without `end`, an entry is ongoing.
- Omit empty fields instead of leaving them blank.
- `tags` in entries and highlights are matched with the `focus` of the resume. Without tags, they are always shown.

## Common tasks

**Tailor a resume for a job**: create a file in `src/resumes/` based on a similar one. Choose the `focus`, pick entries with `only` (file names without extension) and rewrite the `summary`. Use only facts that are in the library: never invent experience, dates or numbers. If something relevant is missing, ask.

**Import a PDF or Word resume**: convert its text to a [JSON Resume](https://jsonresume.org/schema) file outside this repository, show the user anything that you weren't sure about, and run `npm run import -- <file> --dry-run`, then without `--dry-run`. The email and phone go to the private data automatically. Delete the JSON file at the end.

**Create a block or a theme**: see "Custom blocks" and "Themes" in the README. Use `src/_components/custom/`, not `blocks/`.

## Checks

```bash
npm run check && npm test && npm run build && npm run private
```

`npm run build` prints `[blocks]` for broken blocks and `[private]` for missing private values. Some tests expect the example content; if the user already replaced it, `tests/build.test.ts` fails and that's fine.
