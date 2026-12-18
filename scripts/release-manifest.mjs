// Runs scripts/release-cli.ts (build-info | sign | verify); see there for
// the commands. The publish workflow runs an esbuild bundle of it instead.
import { tsImport } from "tsx/esm/api"

await tsImport("./release-cli.ts", import.meta.url)
