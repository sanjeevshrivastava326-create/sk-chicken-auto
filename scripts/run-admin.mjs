import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { resolve } from "node:path";
const name = process.argv[2];
if (!["seed", "seed-trading", "create-user", "db-check"].includes(name))
  throw Error("Unknown administrative command");
registerHooks({
  resolve(specifier, context, nextResolve) {
    let url;
    if (specifier.startsWith("@/"))
      url = pathToFileURL(resolve("src", specifier.slice(2))).href;
    else if (specifier.startsWith(".") && context.parentURL)
      url = new URL(specifier, context.parentURL).href;
    if (
      url &&
      !/\.[a-z]+$/i.test(url) &&
      existsSync(fileURLToPath(url + ".ts"))
    )
      return nextResolve(url + ".ts", context);
    return nextResolve(specifier, context);
  },
});
await import(pathToFileURL(resolve(`scripts/${name}.ts`)).href);
