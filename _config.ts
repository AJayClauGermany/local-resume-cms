import lume from "@lumeland/lume";
import cmsPlugin from "@lumeland/plugin-cms";
import jsx from "@lumeland/plugin-jsx";
import pug from "@lumeland/plugin-pug";
import unocss from "@lumeland/plugin-unocss";

import { loadBlocks } from "./lib/blocks.ts";
import { createResumeCms } from "./lib/cms.ts";
import { content } from "./lib/content.ts";
import { formatters } from "./lib/format.ts";
import { importer } from "./lib/importer.ts";
import { localOnly } from "./lib/local_only.ts";
import { resumes } from "./lib/resume.ts";
import { tracker } from "./lib/tracker.ts";
import unoConfig from "./uno.config.ts";

const site = lume({
  src: "./src",
  server: {
    // Only reachable from this computer
    hostname: "127.0.0.1",
    // Its overlay would be printed in the PDFs
    debugBar: false,
  },
  components: {
    // CSS exported by the blocks (`css` variable)
    cssFile: "/styles/blocks.css",
  },
});

// Template engines and styles. Any Lume plugin works here: add the one you want
// (plugin-nunjucks, plugin-mdx, plugin-sass…) and use it in your blocks and themes.
site.use(pug({ options: { doctype: "html" } }));
site.use(jsx());
site.use(unocss({ options: unoConfig, cssFile: "/styles/uno.css" }));
site.add("styles");
site.add("scripts");

// The resume system
const registry = await loadBlocks(site.src("_components"));

site.use(formatters());
site.use(content());
site.use(resumes(registry));
site.use(tracker({ followUpDays: 10 }));
site.use(cmsPlugin({ cms: createResumeCms(site, registry) }));
site.use(importer(registry));
site.use(localOnly());

export default site;
