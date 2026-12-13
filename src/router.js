const { COMMANDS, AUTOMATION_HINTS } = require('./commands');
const { getVersion } = require('./commands/version');
const { showHelp, renderCommandLines } = require('./commands/help');
const { runFeedback } = require('./commands/feedback');
const { runConfig } = require('./commands/config');
const { runUninstall } = require('./commands/uninstall');
const { runUpgrade } = require('./upgrade');
const { runDoctor } = require('./doctor');
const { runDotfilesSync } = require('./commands/dotfiles');
const { runToolsTui } = require('./tools/tools-tui');
const { runPlan } = require('./install/plan');
const { runInstall } = require('./install/run');
const { runWizard } = require('./setup/wizard');
const { legacyCleanup } = require('./legacy-cleanup');
const { closestMatches } = require('./utils/closest-match');

function knownTokens() {
  const tokens = [];
  for (const cmd of COMMANDS) {
    tokens.push(cmd.name);
    for (const alias of cmd.aliases || []) tokens.push(alias);
  }
  return tokens;
}

function usageError(message, err) {
  const lines = [
    message,
    '',
    'Valid commands:',
    ...renderCommandLines(),
  ];
  err(lines.join('\n'));
  return 1;
}

function route(argv, deps = {}) {
  const log = deps.log || (s => process.stdout.write(s + '\n'));
  const err = deps.err || (s => process.stderr.write(s + '\n'));
  const tty = deps.tty !== undefined ? deps.tty : Boolean(process.stdin.isTTY);

  // ── adm (no args) ────────────────────────────────────────────
  if (argv.length === 0) {
    // Non-interactive tool planning / real install: ADM_TOOLS=<id,id>
    if (process.env.ADM_TOOLS) {
      if (process.env.ADM_DRY_RUN === '1') {
        return runPlan(process.env.ADM_TOOLS, { log, err });
      }
      return runInstall(process.env.ADM_TOOLS, { log, err });
    }
    if (!tty) {
      // Never hang: stdin is not a terminal — the wizard needs a TTY (#26 guard).
      const lines = [
        'adm needs a terminal for interactive mode.',
        '',
        ...AUTOMATION_HINTS,
        '',
        'Valid commands:',
        ...renderCommandLines(),
      ];
      err(lines.join('\n'));
      return 1;
    }
    // Interactive setup wizard (#30): categories → tools → install → git step.
    return (deps.wizard || runWizard)({ log, err, tty });
  }

  const head = argv[0];
  const rest = argv.slice(1);

  // ── help ─────────────────────────────────────────────────────
  if (head === 'help' || head === '--help' || head === '-h') {
    log(showHelp());
    return 0;
  }

  // ── -v / --version ───────────────────────────────────────────
  if (head === '-v' || head === '--version') {
    log(getVersion());
    return 0;
  }

  // ── feedback ─────────────────────────────────────────────────
  if (head === 'feedback') {
    return runFeedback({ log });
  }

  // ── config [--json] ──────────────────────────────────────────
  if (head === 'config') {
    const json = rest.includes('--json');
    const badFlags = rest.filter(f => f !== '--json');
    if (badFlags.length > 0) return usageError(`Unknown flag for "config": ${badFlags.join(', ')}`, err);
    return runConfig({ json, log, err });
  }

  // ── uninstall ────────────────────────────────────────────────
  if (head === 'uninstall') {
    if (rest.length > 0) return usageError(`"uninstall" takes no arguments, got: ${rest.join(' ')}`, err);
    return runUninstall({ log, err });
  }

  // ── doctor (#49 faza 1, v0.5.0) ──────────────────────────────
  if (head === 'doctor') {
    return runDoctor(rest, { log, err });
  }

  // ── upgrade / update (#32) ───────────────────────────────────
  if (head === 'upgrade' || head === 'update') {
    return runUpgrade(rest, { log, err });
  }

  // ── tools (#36 TUI · direct install) ─────────────────────────
  if (head === 'tools') {
    // `adm tools install <id>` — one tool, no prompts: the same engine the
    // ADM_TOOLS automation path uses (C-proposal). The TUI stays arg-free.
    if (rest[0] === 'install') {
      const id = rest.slice(1);
      if (id.length !== 1) {
        return usageError('Usage: adm tools install <tool-id> — e.g. adm tools install git', err);
      }
      return runInstall(id[0], { log, err });
    }
    if (rest.length > 0) return usageError(`"tools" takes no arguments (for a direct install: adm tools install <tool-id>), got: ${rest.join(' ')}`, err);
    // TTY guard (#26 pattern): the TUI must never hang a non-interactive stdin.
    if (!tty) {
      err('adm tools needs a terminal for interactive mode.');
      return 1;
    }
    return (deps.tools || runToolsTui)({ log, err, tty });
  }

  // ── dotfiles sync ────────────────────────────────────────────
  if (head === 'dotfiles') {
    if (rest[0] !== 'sync') {
      return usageError(`Unknown subcommand for "dotfiles": ${rest[0] || '(none)'}\nValid: adm dotfiles sync`, err);
    }
    return runDotfilesSync(rest.slice(1), { log, err });
  }

  // ── unknown command ──────────────────────────────────────────
  const suggestions = closestMatches(head, knownTokens());
  const lines = [`Unknown command: ${head}`];
  if (suggestions.length > 0) lines.push(`Did you mean: ${suggestions.join(', ')}?`);
  lines.push('');
  lines.push('Valid commands:');
  lines.push(...renderCommandLines());
  err(lines.join('\n'));
  return 1;
}

// Run one ADM invocation end-to-end and return the process exit code.
// Legacy cleanup runs on first start of every command except "-v" (kept
// machine-parsable) and the no-args notices.
async function main(argv, deps = {}) {
  const log = deps.log || (s => process.stdout.write(s + '\n'));
  const err = deps.err || (s => process.stderr.write(s + '\n'));
  const tty = deps.tty !== undefined ? deps.tty : Boolean(process.stdin.isTTY);

  const first = argv[0];
  // Cleanup runs on every start except "-v" (machine-parsable output) and
  // "uninstall" (it removes the whole config dir anyway; writing the cleanedAt
  // marker would resurrect the dir before the removal).
  const skipCleanup = first === '-v' || first === '--version' || first === 'uninstall';

  if (!skipCleanup) {
    // Keep machine-parsable output clean: the cleanup notice goes to stderr
    // when the invoked command prints JSON.
    const machineOutput = (first === 'config' || first === 'doctor') && argv.includes('--json');
    try {
      await legacyCleanup({ log: machineOutput ? err : log });
    } catch {
      // Cleanup must never block a command from running.
    }
  }

  try {
    return (deps.route || route)(argv, { log, err, tty });
  } catch (e) {
    err(`ADM failed: ${e && e.message ? e.message : e}`);
    return 2;
  }
}

module.exports = { route, main };
