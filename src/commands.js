// ── Single source of truth for the CLI surface (frozen contract) ──
// Exit codes: 0 = success (incl. "nothing to do")
//             1 = usage error (message enumerates the valid set)
//             2 = execution failure
//
// Each row carries the dispatch metadata the router derives everything from
// (untangle #54: the router's if-chain was a hand-transcribed second copy of
// this table — an alias added here was SUGGESTED by closest-match and then
// REJECTED as unknown):
//   action       — key into the router's ACTIONS map
//   noCleanup    — skip the first-start legacy cleanup (machine-parsable
//                  output / commands that remove the config dir anyway)
//   machineFlags — flags whose output is machine-parsable (the legacy
//                  cleanup notice goes to stderr when one is present)
//   usage        — full usage line (dotfiles --help and its error text
//                  render from it — one wording everywhere)
const COMMANDS = [
  { name: 'help', aliases: ['--help', '-h'], action: 'help', summary: 'Show available commands' },
  { name: '-v', aliases: ['--version'], action: 'version', summary: 'Print ADM version', noCleanup: true },
  { name: 'feedback', action: 'feedback', summary: 'Show how to report bugs and ideas' },
  { name: 'config', action: 'config', summary: 'Show ADM config and detected environment',
    flags: ['--json'], machineFlags: ['--json'] },
  { name: 'uninstall', action: 'uninstall', summary: 'Remove ADM data (~/.adm) and shell PATH entries',
    noCleanup: true },
  { name: 'doctor', action: 'doctor', summary: 'Health check: bundle, installed tools and shell environment',
    flags: ['--install', '--env', '--json'], machineFlags: ['--json'] },
  { name: 'tools', action: 'tools', summary: 'Browse installed tools in a full-screen list · "tools install <id>" = direct install' },
  { name: 'upgrade', aliases: ['update'], action: 'upgrade', summary: 'Self-update ADM (bundle: atomic swap · npm: prints the npm command)',
    flags: ['--check', '--dry-run'] },
  { name: 'dotfiles sync', action: 'dotfiles', summary: 'Sync dotfiles from a git repo into your home dir',
    usage: 'adm dotfiles sync [--repo <url>] [--copy] [--only <name,name>]' },
];

const AUTOMATION_HINTS = [
  'Automation:',
  '  ADM_TOOLS=<id,id> adm               install the given tools (no prompts)',
  '  ADM_DRY_RUN=1 ADM_TOOLS=<ids> adm   print the install plan only (no changes)',
  ...(process.platform === 'win32' ? [
    '  PowerShell:  $env:ADM_TOOLS="typescript,node"; adm   (then: $env:ADM_TOOLS=$null)',
  ] : []),
];

module.exports = { COMMANDS, AUTOMATION_HINTS };
