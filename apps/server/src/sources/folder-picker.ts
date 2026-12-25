import { win32 } from "node:path";
import { execa } from "execa";

export type PickedFolder =
  | { readonly status: "picked"; readonly path: string }
  | { readonly status: "cancelled" }
  /** This computer can't show a window, such as a server without a desktop. */
  | { readonly status: "unavailable" };

/** Opens the system's own folder window and waits for the learner. Aborting closes it. */
export type FolderPicker = (signal: AbortSignal) => Promise<PickedFolder>;

export interface PickerProcess {
  /** Undefined when the program didn't start. */
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
}
type Run = (file: string, args: readonly string[], signal: AbortSignal) => Promise<PickerProcess>;

const TITLE = "Choose a folder";

/**
 * The folder window of Windows Explorer. Windows PowerShell offers only an old tree of folders, so
 * this asks for the current one. The owner stays on top: the window of a background program would
 * otherwise open behind the browser. Prints the path, or nothing after a cancel.
 */
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
class FileOpenDialog { }

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem {
  void BindToHandler();
  void GetParent();
  void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
}

[ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileDialog {
  [PreserveSig] int Show(IntPtr owner);
  void SetFileTypes();
  void SetFileTypeIndex();
  void GetFileTypeIndex();
  void Advise();
  void Unadvise();
  void SetOptions(uint options);
  void GetOptions(out uint options);
  void SetDefaultFolder();
  void SetFolder();
  void GetFolder();
  void GetCurrentSelection();
  void SetFileName();
  void GetFileName();
  void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
  void SetOkButtonLabel();
  void SetFileNameLabel();
  void GetResult(out IShellItem item);
}

public static class FolderWindow {
  const uint PickFolders = 0x20, FileSystemOnly = 0x40, MustExist = 0x800;
  const uint FileSystemPath = 0x80058000;
  const int Cancelled = unchecked((int)0x800704C7);

  public static string Choose(string title) {
    using (var owner = new Form()) {
      owner.Text = title;
      owner.FormBorderStyle = FormBorderStyle.None;
      owner.StartPosition = FormStartPosition.CenterScreen;
      owner.Size = new Size(1, 1);
      owner.Opacity = 0;
      owner.TopMost = true;
      owner.Show();
      owner.Activate();
      var dialog = (IFileDialog)new FileOpenDialog();
      uint options;
      dialog.GetOptions(out options);
      dialog.SetOptions(options | PickFolders | FileSystemOnly | MustExist);
      dialog.SetTitle(title);
      int result = dialog.Show(owner.Handle);
      if (result == Cancelled) return null;
      Marshal.ThrowExceptionForHR(result);
      IShellItem item;
      dialog.GetResult(out item);
      string path;
      item.GetDisplayName(FileSystemPath, out path);
      return path;
    }
  }
}
'@
$path = [FolderWindow]::Choose('${TITLE}')
if ($path) { [Console]::Out.Write($path) }
`;

const runProgram: Run = async (file, args, signal) => {
  const { exitCode, stdout, stderr } = await execa(file, args, {
    cancelSignal: signal,
    reject: false,
    stdin: "ignore",
    // A folder's name can end with a line break on Linux and macOS.
    stripFinalNewline: false,
    windowsHide: true,
  });
  return { exitCode, stdout, stderr };
};

const picked = (path: string): PickedFolder =>
  path === "" ? { status: "cancelled" } : { status: "picked", path };
const line = (text: string) => text.replace(/\n$/, "");

export function createFolderPicker({
  platform = process.platform,
  env = process.env,
  run = runProgram,
}: {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly run?: Run;
} = {}): FolderPicker {
  return async (signal) => {
    // The window would open on a screen the learner isn't at.
    if (env.SSH_CONNECTION) return { status: "unavailable" };

    if (platform === "win32") {
      const powershell = win32.join(
        env.SystemRoot ?? "C:\\Windows",
        "System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      );
      const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-Command", WINDOWS_SCRIPT];
      const { exitCode, stdout } = await run(powershell, args, signal);
      return exitCode === 0 ? picked(stdout) : { status: "unavailable" };
    }

    if (platform === "darwin") {
      const script = `POSIX path of (choose folder with prompt "${TITLE}")`;
      const args = ["-e", "tell me to activate", "-e", script];
      const { exitCode, stdout, stderr } = await run("/usr/bin/osascript", args, signal);
      if (exitCode === 0) return picked(line(stdout));
      // AppleScript's number for "User canceled".
      return { status: stderr.includes("-128") ? "cancelled" : "unavailable" };
    }

    if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return { status: "unavailable" };
    for (const [file, args] of [
      ["zenity", ["--file-selection", "--directory", `--title=${TITLE}`]],
      ["kdialog", ["--title", TITLE, "--getexistingdirectory", env.HOME ?? "/"]],
    ] as const) {
      const { exitCode, stdout } = await run(file, args, signal);
      if (exitCode === 0) return picked(line(stdout));
      if (exitCode === 1) return { status: "cancelled" };
    }
    return { status: "unavailable" };
  };
}
