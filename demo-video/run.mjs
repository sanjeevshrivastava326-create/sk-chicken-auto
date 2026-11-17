// Runs a TypeScript file from demo-video/ with the project's "@/" alias
// (same approach as scripts/run-admin.mjs). Usage: node demo-video/run.mjs demo-video/seed.ts
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { resolve } from "node:path";
registerHooks({
  resolve(specifier, context, nextResolve) {
    let url;
    if (specifier.startsWith("@/"))
      url = pathToFileURL(resolve("src", specifier.slice(2))).href;
    else if (specifier.startsWith(".") && context.parentURL)
      url = new URL(specifier, context.parentURL).href;
    for (const ext of [".ts", ".tsx"])
      if (url && !/\.[a-z]+$/i.test(url) && existsSync(fileURLToPath(url + ext)))
        return nextResolve(url + ext, context);
    return nextResolve(specifier, context);
  },
});
await import(pathToFileURL(resolve(process.argv[2])).href);
