import { execFileSync } from "node:child_process";

/** The specs run the built app that `shukatsu open` serves, so build it once first. */
export default function globalSetup() {
  execFileSync("pnpm", ["--filter", "@shukatsu/web", "build"], { stdio: "inherit" });
}
