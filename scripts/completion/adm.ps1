# PowerShell completion for adm (src/commands.js is the source of truth).
# Wired by install.ps1: the profile sources this file with a
# "# adm-cli completion" marker line above it. Native (no PSReadLine
# prediction) - works on Windows PowerShell 5.1 and pwsh 7+.

Register-ArgumentCompleter -CommandName adm -Native -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)

  $commands = @('help', '--help', '-h', '-v', '--version', 'feedback', 'config',
    'uninstall', 'doctor', 'tools', 'upgrade', 'update', 'dotfiles')

  # Tokens already typed, without the command itself.
  $typed = @()
  if ($commandAst.CommandElements.Count -gt 1) {
    $typed = @($commandAst.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.ToString() })
  }
  $first = if ($typed.Count -gt 0) { $typed[0] } else { '' }

  $completions = @()
  if ($typed.Count -le 1 -and $first -notin @('config', 'upgrade', 'update', 'dotfiles', 'tools', 'install', 'doctor')) {
    $completions = $commands
  }
  elseif ($first -eq 'config') {
    $completions = @('--json')
  }
  elseif ($first -eq 'doctor') {
    $completions = @('--install', '--env', '--json')
  }
  elseif ($first -in @('upgrade', 'update')) {
    $completions = @('--check', '--dry-run')
  }
  elseif ($first -eq 'dotfiles') {
    if ($typed.Count -le 1) { $completions = @('sync') }
    else { $completions = @('--repo', '--copy', '--only') }
  }
  elseif ($first -eq 'tools') {
    if ($typed.Count -le 1) { $completions = @('install') }
    else { $completions = @() }  # tool ids come from the catalog - too heavy for a static list
  }

  $completions | Where-Object { $_ -like "$wordToComplete*" } |
    ForEach-Object { [System.Management.Automation.CompletionResult]::new($_) }
}
