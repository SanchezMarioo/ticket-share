import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const targetUrl = pathToFileURL(path.join(repoRoot, `${specifier.slice(2)}.ts`)).href;
      return nextResolve(targetUrl, context);
    }
    return nextResolve(specifier, context);
  },
});
