// v1.1.0: compiles native/NoteRootMove.java with tests/java/NoteRootMoveTest.java and
// runs the folder-move cases on real temporary folders. Skipped without a JDK.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function jdk() {
  const homes = [
    process.env.JAVA_HOME,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "jdk-21"),
  ].filter(Boolean);
  const exe = process.platform === "win32" ? ".exe" : "";
  for (const home of homes) {
    const javac = path.join(home, "bin", "javac" + exe);
    if (fs.existsSync(javac)) return { javac, java: path.join(home, "bin", "java" + exe) };
  }
  try {
    execFileSync("javac", ["-version"], { stdio: "ignore" });
    return { javac: "javac", java: "java" };
  } catch {
    return null;
  }
}

const tools = jdk();
test("v1.1.0: Note/Planner moves to Note/Techo safely", { skip: !tools && "no JDK" }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "techo-move-classes-"));
  execFileSync(tools.javac, ["--release", "8", "-Xlint:-options", "-d", out,
    "native/NoteRootMove.java", "tests/java/NoteRootMoveTest.java"]);
  const report = execFileSync(tools.java, ["-cp", out, "jp.planner.nomad.NoteRootMoveTest"], { encoding: "utf8" });
  const cases = report.split(/\r?\n/).filter((line) => line.startsWith("ok "));
  assert.equal(cases.length, 10, report);
});
