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

// The table's TOP-LEVEL token for a row ('dotfiles sync' → 'dotfiles') —
// the same rule the completion sweep uses.
function topLevelToken(cmd) {
  return cmd.name.split(' ')[0];
}

function findCommand(head) {
  return COMMANDS.find(c => topLevelToken(c) === head || (c.aliases || []).includes(head));
}

function knownTokens() {
  const tokens = [];
  for (const cmd of COMMANDS) {
    tokens.push(cmd.name);
    for (const alias of cmd.aliases || []) tokens.push(alias);
  }
  return tokens;
}

// The "Valid commands:" footer — assembled once (untangle #54: three
// hand-built copies, the non-TTY one rebuilding what usageError already did).
function validCommandsBlock() {
  return ['', 'Valid commands:', ...renderCommandLines()];
}

function usageError(message, err) {
  err([message, ...validCommandsBlock()].join('\n'));
  return 1;
}

// Dispatch keyed by the table's action field. The COMMANDS table (names +
// aliases) is the ONLY place head tokens live; adding a row here is the
// whole change (help, completions sweep and knownTokens all derive).
const ACTIONS = {
  help: (rest, ctx) => {
    ctx.log(showHelp());
    return 0;
  },
  version: (rest, ctx) => {
    ctx.log(getVersion());
    return 0;
  },
  feedback: (rest, ctx) => runFeedback({ log: ctx.log }),
  config: (rest, ctx) => {
    const json = rest.includes('--json');
    const badFlags = rest.filter(f => f !== '--json');
    if (badFlags.length > 0) return ctx.usageError(`Unknown flag for "config": ${badFlags.join(', ')}`);
    return runConfig({ json, log: ctx.log, err: ctx.err });
  },
  uninstall: (rest, ctx) => {
    if (rest.length > 0) return ctx.usageError(`"uninstall" takes no arguments, got: ${rest.join(' ')}`);
    return runUninstall({ log: ctx.log, err: ctx.err });
  },
  doctor: (rest, ctx) => runDoctor(rest, { log: ctx.log, err: ctx.err }),
  upgrade: (rest, ctx) => runUpgrade(rest, { log: ctx.log, err: ctx.err }),
  tools: (rest, ctx) => {
    // `adm tools install <id>` — one tool, no prompts: the same engine the
    // ADM_TOOLS automation path uses (C-proposal). The TUI stays arg-free.
    if (rest[0] === 'install') {
      const id = rest.slice(1);
      if (id.length !== 1) {
        return ctx.usageError('Usage: adm tools install <tool-id> — e.g. adm tools install git');
      }
      return runInstall(id[0], { log: ctx.log, err: ctx.err });
    }
    if (rest.length > 0) return ctx.usageError(`"tools" takes no arguments (for a direct install: adm tools install <tool-id>), got: ${rest.join(' ')}`);
    // TTY guard (#26 pattern): the TUI must never hang a non-interactive stdin.
    if (!ctx.tty) {
      ctx.err('adm tools needs a terminal for interactive mode.');
      return 1;
    }
    return (ctx.deps.tools || runToolsTui)({ log: ctx.log, err: ctx.err, tty: ctx.tty });
  },
  dotfiles: (rest, ctx) => {
    if (rest[0] !== 'sync') {
      return ctx.usageError(`Unknown subcommand for "dotfiles": ${rest[0] || '(none)'}\nValid: adm dotfiles sync`);
    }
    return runDotfilesSync(rest.slice(1), { log: ctx.log, err: ctx.err });
  },
};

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
      err(['adm needs a terminal for interactive mode.', '', ...AUTOMATION_HINTS, ...validCommandsBlock()].join('\n'));
      return 1;
    }
    // Interactive setup wizard (#30): categories → tools → install → git step.
    return (deps.wizard || runWizard)({ log, err, tty });
  }

  const head = argv[0];
  const rest = argv.slice(1);
  const cmd = findCommand(head);
  if (!cmd || !ACTIONS[cmd.action]) {
    // ── unknown command ────────────────────────────────────────
    const suggestions = closestMatches(head, knownTokens());
    const lines = [`Unknown command: ${head}`];
    if (suggestions.length > 0) lines.push(`Did you mean: ${suggestions.join(', ')}?`);
    lines.push(...validCommandsBlock());
    err(lines.join('\n'));
    return 1;
  }
  return ACTIONS[cmd.action](rest, {
    log,
    err,
    tty,
    deps,
    usageError: message => usageError(message, err),
  });
}

// Run one ADM invocation end-to-end and return the process exit code.
// Legacy cleanup runs on first start of every command except the table's
// noCleanup rows (kept machine-parsable / removing the config dir anyway).
async function main(argv, deps = {}) {
  const log = deps.log || (s => process.stdout.write(s + '\n'));
  const err = deps.err || (s => process.stderr.write(s + '\n'));
  const tty = deps.tty !== undefined ? deps.tty : Boolean(process.stdin.isTTY);

  const first = argv[0];
  const cmdRow = findCommand(first);
  const skipCleanup = Boolean(cmdRow && cmdRow.noCleanup);

  if (!skipCleanup) {
    // Keep machine-parsable output clean: the cleanup notice goes to stderr
    // when the invoked command prints JSON (machineFlags in the table).
    const machineOutput = Boolean(cmdRow && (cmdRow.machineFlags || []).some(f => argv.includes(f)));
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
