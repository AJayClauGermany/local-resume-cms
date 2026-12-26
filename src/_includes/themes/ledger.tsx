/**
 * Alternative theme: TSX + a hand-written stylesheet (styles/ledger.css).
 *
 * Instead of printing the HTML of each block, it does its own semantic markup
 * from the data of the blocks it knows. The rest use their own template, so
 * custom blocks work without changes.
 */
import type { ResolvedBlock } from "../../../lib/resolve.ts";
import type { RenderedBlock } from "../../../lib/resume.ts";

type Props = Lume.Data & { blocks: RenderedBlock[]; documentTitle: string };
type Renderer = (block: ResolvedBlock, props: Props, helpers: Lume.Helpers) => unknown;

function Section({ title, children }: { title?: string; children?: unknown }) {
  return (
    <section class="ledger-section">
      {title ? <h2>{title}</h2> : null}
      {children as Lume.Data}
    </section>
  );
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

/** An entry with something (usually dates) in the left column */
function row(aside: string, title: string, subtitle?: string, extra?: unknown, url?: string) {
  return (
    <article>
      <p class="ledger-aside">{aside}</p>
      <div>
        <h3>
          {url && !subtitle ? <a href={url}>{title}</a> : title}
          {subtitle ? <span>, {url ? <a href={url}>{subtitle}</a> : subtitle}</span> : null}
        </h3>
        {extra as Lume.Data}
      </div>
    </article>
  );
}

/** Experience and volunteering */
const positions: Renderer = ({ title, items = [] }, _props, { md, range }) => (
  <Section title={title}>
    {items.map((item) =>
      row(
        range(item),
        item.role ?? item.organization,
        item.role && item.organization,
        <>
          {item.summary ? <p>{item.summary}</p> : null}
          <Highlights items={item.highlights} md={md} />
        </>,
        item.url,
      ),
    )}
  </Section>
);

const renderers: Record<string, Renderer> = {
  headline: (block, { profile }, { shortUrl }) => (
    <header class="ledger-header">
      <h1>{profile.name}</h1>
      <p>{block.headline ?? profile.headline}</p>
      <address>
        {profile.location ? <span>{profile.location}</span> : null}
        {profile.email ? <a href={`mailto:${profile.email}`}>{profile.email}</a> : null}
        {profile.phone ? <span>{profile.phone}</span> : null}
        {profile.links?.map((link: { url: string; label?: string }) => (
          <a href={link.url}>{link.label ?? shortUrl(link.url)}</a>
        ))}
      </address>
    </header>
  ),

  summary: ({ title, text = "" }, _props, { md }) => (
    <Section title={title}>
      <div class="ledger-text" dangerouslySetInnerHTML={{ __html: md(text) }} />
    </Section>
  ),

  experience: positions,
  volunteering: positions,

  awards: ({ title, items = [] }, _props, { day }) => (
    <Section title={title}>
      {items.map((item) =>
        row(day(item.date), item.name, item.issuer, item.summary ? <p>{item.summary}</p> : null),
      )}
    </Section>
  ),

  publications: ({ title, items = [] }, _props, { day }) => (
    <Section title={title}>
      {items.map((item) =>
        row(
          day(item.date),
          item.name,
          item.publisher,
          <>
            {item.authors ? <p>{item.authors}</p> : null}
            {item.summary ? <p>{item.summary}</p> : null}
          </>,
          item.url,
        ),
      )}
    </Section>
  ),

  education: ({ title, items = [] }, _props, { range }) => (
    <Section title={title}>
      {items.map((item) =>
        row(
          range(item),
          item.degree,
          item.institution,
          item.details ? <p>{item.details}</p> : null,
        ),
      )}
    </Section>
  ),

  projects: ({ title, items = [] }, _props, { md, range, shortUrl }) => (
    <Section title={title}>
      {items.map((item) =>
        row(
          range(item),
          item.name,
          undefined,
          <>
            <p>
              {item.description} {item.url ? <a href={item.url}>{shortUrl(item.url)}</a> : null}
            </p>
            <Highlights items={item.highlights} md={md} />
          </>,
        ),
      )}
    </Section>
  ),

  skills: ({ title, items = [] }) => (
    <Section title={title}>
      {items.map((item) => (
        <article>
          <p class="ledger-aside">{item.name}</p>
          <p>{item.skills?.join(", ")}</p>
        </article>
      ))}
    </Section>
  ),
};

export default function (props: Props, helpers: Lume.Helpers) {
  return (
    <>
      {{ __html: "<!DOCTYPE html>" }}
      <html lang={props.lang}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{props.documentTitle}</title>
          {/* Only for the blocks without a renderer in this theme */}
          <link rel="stylesheet" href="/styles/base.css" />
          <link rel="stylesheet" href="/styles/uno.css" />
          <link rel="stylesheet" href="/styles/blocks.css" />
          <link rel="stylesheet" href="/styles/ledger.css" />
        </head>
        <body>
          <main class="sheet ledger">
            {props.blocks.map(({ type, html, data }) =>
              renderers[type] ? renderers[type](data, props, helpers) : { __html: html },
            )}
          </main>
        </body>
      </html>
    </>
  );
}
