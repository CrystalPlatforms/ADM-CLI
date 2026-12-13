# fish completion for adm (src/commands.js is the source of truth)

complete -c adm -f

# top-level commands and aliases
complete -c adm -n '__fish_is_nth_token 1' -a 'help --help -h -v --version feedback config uninstall doctor tools upgrade update dotfiles' \
  -k -d 'ADM commands'

# config --json
complete -c adm -n '__fish_seen_subcommand_from config' -l json -d 'Machine-readable output'

# doctor flags
complete -c adm -n '__fish_seen_subcommand_from doctor' -l install -d 'Run only the install-scope checks'
complete -c adm -n '__fish_seen_subcommand_from doctor' -l env -d 'Run only the env-scope checks'
complete -c adm -n '__fish_seen_subcommand_from doctor' -l json -d 'Print the report as a single JSON document'

# upgrade | update --check --dry-run
complete -c adm -n '__fish_seen_subcommand_from upgrade; or __fish_seen_subcommand_from update' \
  -l check -d 'Only check whether a newer version exists'
complete -c adm -n '__fish_seen_subcommand_from upgrade; or __fish_seen_subcommand_from update' \
  -l dry-run -d 'Print the upgrade plan without changing anything'

# dotfiles sync + flags
complete -c adm -n '__fish_seen_subcommand_from dotfiles; and not __fish_seen_subcommand_from sync' \
  -a 'sync' -d 'Sync dotfiles from a git repo into your home dir'
complete -c adm -n '__fish_seen_subcommand_from dotfiles' -l repo -r -d 'Dotfiles git repo URL'
complete -c adm -n '__fish_seen_subcommand_from dotfiles' -l copy -d 'Copy files instead of symlinking'
complete -c adm -n '__fish_seen_subcommand_from dotfiles' -l only -r -d 'Comma-separated file list'

# tools install <tool-id>
complete -c adm -n '__fish_seen_subcommand_from tools; and not __fish_seen_subcommand_from install' \
  -a 'install' -d 'Non-interactive install of a single tool'
