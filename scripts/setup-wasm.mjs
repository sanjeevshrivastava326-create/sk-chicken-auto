import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
let env = await readFile(".env", "utf8");
for (const key of ["NEXT_TEST_WASM", "NEXT_TEST_WASM_DIR"])
  env = env.replace(new RegExp("^" + key + "=.*(?:\\r?\\n|$)", "gm"), "");
env +=
  "\nNEXT_TEST_WASM=1\nNEXT_TEST_WASM_DIR=" +
  resolve("node_modules/@next/swc-wasm-nodejs").replaceAll("\\", "/") +
  "\n";
await writeFile(".env", env);
console.log(
  "Enabled local Next.js WASM compiler fallback in ignored .env. This uses unstable Next.js test switches; use normal native bindings in deployment.",
);
