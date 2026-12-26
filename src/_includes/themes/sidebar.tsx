/** Two columns, with the short sections at the side */
import { Document, renderBlocks, type Props } from "../semantic.tsx";

/** The blocks of the side column. The others go to the main one, in the order of the resume */
const SIDE = new Set(["skills", "languages", "certifications", "education", "awards"]);

export default function (props: Props, helpers: Lume.Helpers) {
  const render = (filter: (type: string) => boolean) =>
    renderBlocks(props.blocks.filter(({ type }) => filter(type)), props, helpers);
  const isHeader = (type: string) => type === "headline";

  return (
    <Document theme="sidebar" props={props}>
      {render(isHeader)}
      <div class="columns">
        <div>{render((type) => !isHeader(type) && !SIDE.has(type))}</div>
        <aside>{render((type) => SIDE.has(type))}</aside>
      </div>
    </Document>
  );
}
