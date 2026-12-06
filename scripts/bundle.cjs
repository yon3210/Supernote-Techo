const path = require("node:path");
const { loadConfig, runBuild } = require("metro");
async function bundle() {
  const config = await loadConfig({ cwd: process.cwd(), maxWorkers: 2 });
  await runBuild(config, {
    entry: "index.js",
    platform: "android",
    dev: false,
    minify: true,
    bundleOut: path.join(process.argv[2], "SupernotePlanner.bundle"),
  });
}
bundle().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
