/**
 * Example of a custom block in TypeScript: return a string with the HTML.
 * Edit it, copy it or remove it: the CMS is updated automatically.
 */
import type { BlockDefinition, BlockProps } from "../../../lib/blocks.ts";
import { escape } from "../../../lib/format.ts";

export const block: BlockDefinition = {
  label: "Key numbers",
  description: "A row of big numbers to catch the eye.",
  fields: [
    {
      name: "numbers",
      type: "object-list",
      fields: ["value: text!", "label: text!"],
    },
  ],
};

interface Options {
  numbers?: { value: string; label: string }[];
}

export default function ({ numbers = [] }: BlockProps<Options>): string {
  const items = numbers.map(
    ({ value, label }) => `<li><strong>${escape(value)}</strong><span>${escape(label)}</span></li>`,
  );

  return `<ul class="key-numbers">${items.join("")}</ul>`;
}

/** Optional. Plain CSS, in case you don't want to use UnoCSS */
export const css = `
.key-numbers {
  display: flex;
  gap: 2rem;
  margin: 1rem 0;

  strong {
    display: block;
    font-size: 1.5rem;
    line-height: 1.2;
    color: var(--accent);
  }
  span {
    font-size: 0.8125rem;
    color: #4b5563;
  }
}
`;
