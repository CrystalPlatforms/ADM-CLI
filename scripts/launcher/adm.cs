// ADM launcher shim for Windows (winget portable + double-click friendliness).
//
// Sits at the bundle ROOT (adm/adm.exe, next to app/ and runtime/) and runs
// the private Node against the app entry, resolving paths relative to itself
// — the same contract as adm.cmd and launcher.sh.
//
// Compiled once with the .NET Framework 4 compiler (present on every
// Windows 10/11):
//   csc /nologo /target:exe /out:adm.exe adm.cs
// No dependencies beyond mscorlib — runs on any stock Windows.
//
// Rebuild after any change here: csc -out must be re-run and adm.exe
// re-committed (CI does not compile it — the committed binary IS the source
// of truth for releases).
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;

static class Adm
{
    static int Main(string[] args)
    {
        string home = FindHome();
        string node = Path.Combine(home, "runtime", "node.exe");
        string entry = Path.Combine(home, "app", "bin", "adm");
        if (!File.Exists(node) || !File.Exists(entry))
        {
            Console.Error.WriteLine("ADM launcher: broken install (runtime/app missing in " + home + ")");
            return 2;
        }
        var psi = new ProcessStartInfo
        {
            FileName = node,
            Arguments = Quote(entry) + (args.Length > 0 ? " " + JoinArgs(args) : ""),
            UseShellExecute = false,
        };
        var p = Process.Start(psi);
        p.WaitForExit();
        return p.ExitCode;
    }

    // Where the adm/ bundle (app + runtime) lives:
    //   1. next to this exe        — winget/zip portable layout, the bundle dir
    //   2. adm.home sidecar        — the installer copies adm.exe to PATH and
    //                                writes the install dir into this file
    //   3. %LOCALAPPDATA%\adm      — the standard install location
    static string FindHome()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        if (File.Exists(Path.Combine(baseDir, "runtime", "node.exe"))) return baseDir;
        string sidecar = Path.Combine(baseDir, "adm.home");
        if (File.Exists(sidecar))
        {
            var line = File.ReadAllLines(sidecar)
                .Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0);
            if (line != null && File.Exists(Path.Combine(line, "runtime", "node.exe"))) return line;
        }
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "adm");
    }

    static string JoinArgs(string[] args)
    {
        var parts = new string[args.Length];
        for (int i = 0; i < args.Length; i++) parts[i] = Quote(args[i]);
        return string.Join(" ", parts);
    }

    // Windows arg quoting: wrap when needed, escape inner quotes.
    static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
        return "\"" + arg.Replace("\"", "\\\"") + "\"";
    }
}
