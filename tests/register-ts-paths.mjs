import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export%20%7B%7D",
      };
    }
    if (specifier.startsWith("@/")) {
      const targetUrl = pathToFileURL(path.join(repoRoot, `${specifier.slice(2)}.ts`)).href;
      return nextResolve(targetUrl, context);
    }
    return nextResolve(specifier, context);
  },
});
