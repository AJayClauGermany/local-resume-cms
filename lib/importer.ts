/** Lume plugin with the server side of the import page (src/import.pug) */
import type { Middleware } from "@lumeland/core/server.ts";
import type Site from "@lumeland/core/site.ts";
import type { BlockRegistry } from "./blocks.ts";
import { findExamples } from "./examples.ts";
import { importResume, SUPPORTED } from "./import/mod.ts";

/** Use it before localOnly(), that rejects the requests of other websites */
export function importer(registry: BlockRegistry) {
  return (site: Site) => {
    const src = site.src();

    site.data("importFormats", SUPPORTED);

    const endpoint: Middleware = async (request, next) => {
      if (new URL(request.url).pathname !== "/_import") {
        return next(request);
      }
      if (request.method !== "POST") {
        return Response.json({ examples: findExamples(src).length });
      }

      try {
        const form = await request.formData();
        const file = form.get("file");

        if (!(file instanceof File) || !file.size) {
          throw new Error("Choose a file first.");
        }

        return Response.json(
          importResume(file.name, new Uint8Array(await file.arrayBuffer()), {
            src,
            registry,
            dryRun: form.get("action") !== "import",
            replaceExamples: form.has("replace_examples"),
          }),
        );
      } catch (error) {
        return Response.json({ error: (error as Error).message }, { status: 400 });
      }
    };

    const server = site.getServer();
    server.addEventListener("start", () => void server.useFirst(endpoint), { once: true });
  };
}
