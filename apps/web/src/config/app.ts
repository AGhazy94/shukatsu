export const appConfig = {
  name: "Shukatsu",
};

// The install commands and every repository link derive from this.
export const REPOSITORY = "AGhazy94/shukatsu";

export const repositoryUrl = `https://github.com/${REPOSITORY}`;

/** "Report a problem" opens the repository's bug issue form. */
export const reportProblemUrl = `${repositoryUrl}/issues/new?template=bug_report.md`;

/** Where the Claude desktop extension (`shukatsu-<version>.mcpb`) is downloaded. */
export const releasesUrl = `${repositoryUrl}/releases`;
