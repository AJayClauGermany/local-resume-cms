/**
 * Semantic markup shared by the themes in TSX.
 *
 * Instead of printing the HTML of each block, it does its own markup from the
 * data of the blocks it knows, with the same few elements and classes for all.
 * So a theme is basically a stylesheet: src/styles/themes/<name>.css
 *
 * The blocks without a renderer here (yours, for example) use their own template.
 */
import type { ResolvedBlock } from "../../lib/resolve.ts";
import type { RenderedBlock } from "../../lib/resume.ts";

export type Props = Lume.Data & { blocks: RenderedBlock[]; documentTitle: string };
type Renderer = (block: ResolvedBlock, props: Props, helpers: Lume.Helpers) => unknown;

interface DocumentProps {
  theme: string;
  props: Props;
  /** Extra classes for the sheet */
  class?: string;
  children?: unknown;
}

/** The whole page. The class "sheet" is required in all themes */
export function Document({ theme, props, class: className = "", children }: DocumentProps) {
  return (
    <>
      {{ __html: "<!DOCTYPE html>" }}
      <html lang={props.lang}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{props.documentTitle}</title>
          <link rel="stylesheet" href="/styles/base.css" />
          {/* For the blocks that use their own template */}
          <link rel="stylesheet" href="/styles/uno.css" />
          <link rel="stylesheet" href="/styles/blocks.css" />
          <link rel="stylesheet" href="/styles/semantic.css" />
          <link rel="stylesheet" href={`/styles/themes/${theme}.css`} />
        </head>
        <body>
          <main class={`sheet ${theme} ${className}`.trim()}>{children as Lume.Data}</main>
        </body>
      </html>
    </>
  );
}

export function renderBlocks(blocks: RenderedBlock[], props: Props, helpers: Lume.Helpers) {
  return blocks.map(({ type, html, data }) =>
    renderers[type] ? (
      (renderers[type](data, props, helpers) as Lume.Data)
    ) : (
      <div class="own-template" dangerouslySetInnerHTML={{ __html: html }} />
    ),
  );
}

/**
 * A theme that only needs a stylesheet. The class "is-two-rows" prints the
 * organization and the place of the entries below the title and the dates.
 */
export function createTheme(theme: string, className?: string) {
  return (props: Props, helpers: Lume.Helpers) => (
    <Document theme={theme} props={props} class={className}>
      {renderBlocks(props.blocks, props, helpers)}
    </Document>
  );
}

function Section({ title, children }: { title?: string; children?: unknown }) {
  return (
    <section>
      {title ? <h2>{title}</h2> : null}
      {children as Lume.Data}
    </section>
  );
}

interface EntryProps {
  title?: string;
  /** Company, school, publisher… */
  org?: string;
  date?: string;
  place?: string;
  /** Links the organization, or the title if there isn't any */
  url?: string;
  children?: unknown;
}

function Entry({ title, org, date, place, url, children }: EntryProps) {
  const link = (text?: string) => (url ? <a href={url}>{text}</a> : text);
  const isTitled = title && org;

  return (
    <article class="entry">
      <h3>
        {isTitled ? title : link(title || org)}
        {isTitled ? (
          <span class="entry-org">
            <span class="entry-separator">, </span>
            {link(org)}
          </span>
        ) : null}
      </h3>
      {date || place ? (
        <p class="entry-meta">
          {date ? <span class="entry-date">{date}</span> : null} {place ? <span class="entry-place">{place}</span> : null}
        </p>
      ) : null}
      <div class="entry-body">{children as Lume.Data}</div>
    </article>
  );
}

function Text({ children }: { children?: unknown }) {
  return children ? <p>{children as Lume.Data}</p> : null;
}

function Highlights({ items, md }: { items?: { text?: string }[]; md: Lume.Helpers["md"] }) {
  return items?.length ? (
    <ul>
      {items.map(({ text = "" }) => (
        <li dangerouslySetInnerHTML={{ __html: md(text, true) }} />
      ))}
    </ul>
  ) : null;
}

/** Summary and free text */
const prose: Renderer = ({ title, text = "" }, _props, { md }) => (
  <Section title={title}>
    <div class="prose" dangerouslySetInnerHTML={{ __html: md(text) }} />
  </Section>
);

/** Experience and volunteering */
const positions: Renderer = ({ title, items = [] }, _props, { md, range }) => (
  <Section title={title}>
    {items.map((item) => (
      <Entry title={item.role} org={item.organization} date={range(item)} place={item.location} url={item.url}>
        <Text>{item.summary}</Text>
        <Highlights items={item.highlights} md={md} />
      </Entry>
    ))}
  </Section>
);

const renderers: Record<string, Renderer> = {
  headline: ({ headline }, { profile }, { shortUrl }) => (
    <header class="headline">
      <h1>{profile.name}</h1>
      <Text>{headline || profile.headline}</Text>
      <address>
        {profile.location ? <span>{profile.location}</span> : null}
        {profile.email ? <a href={`mailto:${profile.email}`}>{profile.email}</a> : null}
        {profile.phone ? <a href={`tel:${profile.phone.replace(/[^+\d]/g, "")}`}>{profile.phone}</a> : null}
        {profile.links?.map((link: { url: string; label?: string }) => (
          <a href={link.url}>{link.label || shortUrl(link.url)}</a>
        ))}
      </address>
    </header>
  ),

  summary: prose,
  text: prose,
  experience: positions,
  volunteering: positions,

  education: ({ title, items = [] }, _props, { range }) => (
    <Section title={title}>
      {items.map((item) => (
        <Entry title={item.degree} org={item.institution} date={range(item)} place={item.location}>
          <Text>{item.details}</Text>
        </Entry>
      ))}
    </Section>
  ),

  projects: ({ title, items = [] }, _props, { md, range, shortUrl }) => (
    <Section title={title}>
      {items.map((item) => (
        <Entry title={item.name} date={range(item)}>
          {item.description || item.url ? (
            <p>
              {item.description} {item.url ? <a class="entry-url" href={item.url}>{shortUrl(item.url)}</a> : null}
            </p>
          ) : null}
          {item.stack?.length ? <p class="entry-stack">{item.stack.join(", ")}</p> : null}
          <Highlights items={item.highlights} md={md} />
        </Entry>
      ))}
    </Section>
  ),

  skills: ({ title, items = [] }) => (
    <Section title={title}>
      <dl>
        {items.map((item) => (
          <div>
            <dt>{item.name}</dt> <dd>{(item.skills ?? []).join(", ")}</dd>
          </div>
        ))}
      </dl>
    </Section>
  ),

  certifications: ({ title, items = [] }, _props, { day }) => (
    <Section title={title}>
      {items.map((item) => (
        <Entry title={item.name} org={item.issuer} date={day(item.date)} url={item.url} />
      ))}
    </Section>
  ),

  awards: ({ title, items = [] }, _props, { day }) => (
    <Section title={title}>
      {items.map((item) => (
        <Entry title={item.name} org={item.issuer} date={day(item.date)}>
          <Text>{item.summary}</Text>
        </Entry>
      ))}
    </Section>
  ),

  publications: ({ title, items = [] }, _props, { day }) => (
    <Section title={title}>
      {items.map((item) => (
        <Entry title={item.name} org={item.publisher} date={day(item.date)} url={item.url}>
          <Text>{item.authors}</Text>
          <Text>{item.summary}</Text>
        </Entry>
      ))}
    </Section>
  ),

  languages: ({ title, languages = [] }) => (
    <Section title={title}>
      <ul class="languages">
        {languages.map((language: { name: string; level?: string }) => (
          <li>
            <strong>{language.name}</strong>
            {language.level ? ` (${language.level})` : ""}
          </li>
        ))}
      </ul>
    </Section>
  ),
};
