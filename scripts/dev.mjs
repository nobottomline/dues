// Runs the API (tsx watch) and the Vite dev server side by side.
import { spawn } from "node:child_process"

const procs = [
  ["api", "npx", ["tsx", "watch", "server/index.ts"]],
  ["web", "npx", ["vite"]],
].map(([name, cmd, args]) => {
  const child = spawn(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  })
  const prefix =
    name === "api" ? "\x1b[34m[api]\x1b[0m " : "\x1b[35m[web]\x1b[0m "
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      for (const line of String(chunk).split("\n"))
        if (line) process.stdout.write(prefix + line + "\n")
    })
  }
  child.on("exit", (code) => {
    process.stdout.write(`${prefix}exited with ${code}\n`)
    for (const p of procs) p.kill()
    process.exit(code ?? 0)
  })
  return child
})

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => procs.forEach((p) => p.kill(signal)))
