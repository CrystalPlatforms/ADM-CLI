// Repo identity — the one place that knows where ADM lives (untangle #54;
// the literals were hardcoded in six modules). engines.js requires this
// before anything else runs, so keep it parseable by OLD Node: no optional
// chaining, no ??, plain concatenation.
const REPO = 'CrystalPlatforms/ADM-CLI';
const REPO_URL = 'https://github.com/' + REPO;
const ISSUES_URL = REPO_URL + '/issues';
const RELEASES_URL = REPO_URL + '/releases';
const README_URL = REPO_URL + '#readme';
const MANUAL_TOOLS_URL = REPO_URL + '#manual-tools';
const RAW_BASE = 'https://raw.githubusercontent.com/' + REPO + '/main';
const API_BASE = 'https://api.github.com/repos/' + REPO;
const DOWNLOAD_BASE = 'https://github.com/' + REPO + '/releases/download';
const CURL_INSTALL = 'curl -fsSL ' + RAW_BASE + '/scripts/installer.sh | sh';
const IRM_INSTALL = 'irm ' + RAW_BASE + '/scripts/install.ps1 | iex';
const USER_AGENT = 'adm-cli';

module.exports = {
  REPO,
  REPO_URL,
  ISSUES_URL,
  RELEASES_URL,
  README_URL,
  MANUAL_TOOLS_URL,
  RAW_BASE,
  API_BASE,
  DOWNLOAD_BASE,
  CURL_INSTALL,
  IRM_INSTALL,
  USER_AGENT,
};
