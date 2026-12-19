import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { transform } from "esbuild";
import manifest from "../package.json" with { type: "json" };

const stage = mkdtempSync(join(tmpdir(), "channel-release-"));
const dest = resolve(process.argv[2] ?? ".");
try {
  mkdirSync(dest, { recursive: true });
  for (const file of [...manifest.files, "README.md", "LICENSE"]) {
    cpSync(file, join(stage, file), { recursive: true });
  }
  // Keep worker URLs, provider boundaries and the host's external imports intact.
  for (const name of readdirSync(join(stage, "lib"), { recursive: true })) {
    if (!name.endsWith(".js") || name === "client.js") continue;
    const path = join(stage, "lib", name);
    const { code } = await transform(readFileSync(path, "utf8"), {
      charset: "utf8",
      target: "es2022",
      minifyWhitespace: true,
      legalComments: "none",
    });
    writeFileSync(path, code);
  }
  const { scripts, devDependencies, ...runtime } = manifest;
  writeFileSync(join(stage, "package.json"), JSON.stringify(runtime, null, 2) + "\n");
  const [info] = JSON.parse(
    execFileSync(
      process.execPath,
      [process.env.npm_execpath, "pack", "--ignore-scripts", "--pack-destination", dest, "--json"],
      { cwd: stage, encoding: "utf8" },
    ),
  );
  const file = join(dest, info.filename);
  const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
  writeFileSync(file + ".sha256", sha + "  " + info.filename + "\n");
  console.log(info.filename, info.size, "bytes, unpacked", info.unpackedSize, "bytes", sha);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
