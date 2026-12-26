# Local Resume CMS

Write your experience once, build a tailored resume for each job in your browser, and track where you sent it and what they answered. Everything is a YAML file in this folder: no accounts, no database, no external requests, and readable Git diffs.

Built with [Lume](https://lume.land) 4 and [LumeCMS](https://lume.land/cms/). Blocks and themes use [Pug](https://pugjs.org) and [UnoCSS](https://unocss.dev) (Attributify) by default, but any Lume template engine works.

## Start

You need [Node](https://nodejs.org) 24 or newer.

```bash
npm install
```

```bash
npm start
```

Open <http://localhost:3000>. It comes with example data; to start from scratch, delete it and restart:

```bash
rm -r src/applications src/sent src/resumes src/_data/library src/_data/profile.yml
```

> [!IMPORTANT]
> Your resume and applications are personal data. If you push them, use a **private** repository.

## How it works

1. **Library**: add your jobs, projects, skills… once. Optionally tag entries, or single highlights, with things like `frontend`.
2. **Resumes**: pick blocks and set a *focus*. Tagged content is shown only in resumes focused on one of its tags; untagged content is always shown. You can also choose entries by hand, hide blocks, and change theme, paper, color and text size (*Design* view).
3. **Save as PDF** from the resume page. The toolbar tells you how full the page is.
4. **Applications**: add an event to the timeline every time something happens (*I applied*, *They replied*, *Interview*…). The status, the follow-up reminders and the response rate of each resume are calculated from it.

When you add *I applied*, a copy of the resume with all its data is stored in `src/sent/`. Later changes to your library don't affect it, so before an interview you can see exactly what they received. (The text is frozen, not the template: keep the PDF if you plan to change the design.)

| Your content             |                                          |
| ------------------------ | ---------------------------------------- |
| `src/_data/profile.yml`  | Name and contact details                 |
| `src/_data/library/*/`   | Reusable entries, one file each          |
| `src/resumes/`           | One file per version of your resume      |
| `src/applications/`      | One file per application                 |
| `src/sent/`              | Copies of what you sent                  |

To save it in Git, use the *commit* action in the user menu of the CMS (only commits these folders, never pushes) or Git as usual.

## Custom blocks

Create a file in `src/_components/custom/` and it appears in the CMS, no restart needed. A file with the name of a [predefined block](src/_components/blocks) replaces it.

In Pug (or any other template engine), describe the form in the front matter:

```pug
---
block:
  label: Hobbies
  fields:
    - "title: text"
    - "hobbies: list"
---
include /mixins.pug
+section(title)
  p(text="sm gray-700")= (hobbies || []).join(", ")
```

In JavaScript or TypeScript, export it:

```ts
import { escape } from "../../../lib/format.ts";

export const block = {
  label: "Quote",
  fields: ["text: textarea", "author: text"],
};

export default ({ text = "", author = "" }) =>
  `<blockquote class="quote">${escape(text)} <cite>${escape(author)}</cite></blockquote>`;

// Optional
export const css = `.quote { font-style: italic; }`;
```

- `fields` accepts all [LumeCMS fields](https://lume.land/cms/fields/).
- `library` gives the block its own collection of reusable entries. They arrive as `items`, already filtered and sorted. See [talks.pug](src/_components/custom/talks.pug).
- Every block also receives `profile`, and the filters `md`, `day`, `range` and `shortUrl` (`filters.md(text)` in Pug, second argument in JS).
- `type`, `hidden`, `only`, `limit`, `items` and `profile` are reserved names.

## Themes

A theme is a Lume layout in `src/_includes/themes/`. It receives `blocks`, a list of `{ type, html, data }`: print the `html`, or ignore it and do your own markup from `data`. The only requirement is an element with the class `sheet`; the toolbar and the paper size are added automatically.

There are two, to compare both approaches (*compare* in the toolbar of any resume):

|                | [classic](src/_includes/themes/classic.pug) (default) | [ledger](src/_includes/themes/ledger.tsx)      |
| -------------- | ----------------------------------------------------- | ---------------------------------------------- |
| Stack          | Pug + UnoCSS Attributify                              | TSX + one plain CSS file                       |
| Markup         | Each block has its own template                       | The theme renders the data of the blocks       |
| Custom blocks  | Work, with the same utilities                         | Work, but keep the look of their own template  |
| Best for       | Adding and changing blocks quickly                    | Full control of the page, with type checking   |

To use another engine or CSS processor, add its [plugin](https://lume.land/plugins/) to `_config.ts` and use its extension in your blocks or themes.

## Privacy

- The server only listens on `127.0.0.1` and rejects requests made by other websites. LumeCMS has no login here: if you change the host with `--hostname`, anyone in your network can edit your data.
- LumeCMS loads its icons and some scripts from a CDN. Here they are downloaded by `npm install` and served from disk, so it works offline.

## Development

```bash
npm test
```

```bash
npm run check
```

The code is in `lib/`; `lib/resolve.ts` (what goes in each resume) and `lib/applications.ts` (tracking) are the places to start. The build test expects the example content.
