export const appConfig = {
  name: "Shukatsu",
};

// The owner sets this once the public repository is decided; the install commands and every repository link derive from it.
export const REPOSITORY = "OWNER-SETS-THIS/shukatsu";

export const repositoryUrl = `https://github.com/${REPOSITORY}`;

/** "Report a problem" opens the repository's bug issue form. */
export const reportProblemUrl = `${repositoryUrl}/issues/new?template=bug_report.md`;

/** Where the Claude desktop extension (`shukatsu-<version>.mcpb`) is downloaded. */
export const releasesUrl = `${repositoryUrl}/releases`;
