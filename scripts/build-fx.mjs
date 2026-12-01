// app/fx: the output chain (fx-src.js bundled to fx.js) plus TONE3000's NAM engine assets
// (neural-amp-modeler-wasm, MIT), which the engine loads from next to fx.js.
import { build } from "esbuild";
import fs from "node:fs";
await build({ entryPoints: ["app/fx/fx-src.js"], bundle: true, format: "esm", outfile: "app/fx/fx.js", minify: true, logLevel: "warning" });
const eng = "node_modules/neural-amp-modeler-wasm/dist/engine/";
for (const f of ["nam-worklet.js", "nam-engine.wasm"]) fs.copyFileSync(eng + f, "app/fx/" + f);
fs.copyFileSync("node_modules/neural-amp-modeler-wasm/LICENSE", "app/fx/LICENSE-neural-amp-modeler-wasm.txt");
console.log("fx built");
