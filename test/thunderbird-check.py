"""Run the verified development XPIs in disposable offline Windows Thunderbird profiles."""
import argparse
from configparser import ConfigParser
from contextlib import contextmanager
import ctypes
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
import time
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
PREFS = {
    "browser.dom.window.dump.enabled": True,
    # 128 can open a donation URL in the system browser even in offline mode.
    # Newer builds can ship a preloaded donation tab.
    "app.donation.eoy.version": 0,
    "mail.inappnotifications.enabled": False,
    "network.protocol-handler.external-default": False,
    "network.protocol-handler.external.http": False,
    "network.protocol-handler.external.https": False,
    "mail.shell.checkDefaultClient": False,
    "mail.provider.suppress_dialog_on_startup": True,
    "mail.winsearch.firstRunDone": True,
    "mail.winsearch.enable": False,
    "mailnews.start_page.enabled": False,
    "alerts.useSystemBackend": False,
    "extensions.update.enabled": False,
    "datareporting.policy.dataSubmissionEnabled": False,
    "network.manage-offline-status": False,
    "offline.startup_state": 3,
    "network.dns.disabled": True,
    "network.proxy.type": 1,
    "network.proxy.http": "127.0.0.1",
    "network.proxy.http_port": 1,
    "network.proxy.ssl": "127.0.0.1",
    "network.proxy.ssl_port": 1,
    "mail.accountmanager.accounts": "account1",
    "mail.accountmanager.defaultaccount": "account1",
    "mail.accountmanager.localfoldersserver": "server1",
    "mail.account.account1.server": "server1",
    "mail.account.account1.identities": "id1",
    "mail.identity.id1.fullName": "QA Identity",
    "mail.identity.id1.useremail": "qa@example.invalid",
    "mail.server.server1.type": "none",
    "mail.server.server1.hostname": "Local Folders",
    "mail.server.server1.userName": "nobody",
    "mail.server.server1.name": "Synthetic Local",
    "mail.server.server1.directory-rel": "[ProfD]Mail/Local Folders",
}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def client_env(home):
    # TB 128 needs the Windows system paths to finish session restoration.
    keys = ("SYSTEMROOT", "WINDIR", "SystemDrive", "ProgramFiles", "ProgramFiles(x86)",
            "ProgramW6432", "CommonProgramFiles", "CommonProgramW6432", "ComSpec",
            "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS")
    env = {key: os.environ[key] for key in keys if key in os.environ}
    win = env["SYSTEMROOT"]
    env.update(PATH=win + r"\System32;" + win, HOME=str(home), USERPROFILE=str(home),
               MOZ_NO_REMOTE="1", MOZ_CRASHREPORTER_DISABLE="1")
    for key, folder in (("APPDATA", "roaming"), ("LOCALAPPDATA", "local"),
                        ("TEMP", "tmp"), ("TMP", "tmp"), ("ProgramData", "data"),
                        ("ALLUSERSPROFILE", "data"), ("PUBLIC", "public")):
        (home / folder).mkdir(exist_ok=True)
        env[key] = str(home / folder)
    return env


def receive(stream):
    digits = bytearray()
    while (char := stream.read(1)) != b":":
        require(char.isdigit() and len(digits) < 8, "Invalid Marionette frame")
        digits.extend(char)
    require(digits and 0 < int(digits) <= 1048576, "Invalid Marionette length")
    return json.loads(stream.read(int(digits)))


@contextmanager
def test_desktop(name):
    # Even headless Thunderbird can block on messages to other desktop apps.
    # Only the test client inherits this desktop. Never switch the visible one.
    class SecurityAttributes(ctypes.Structure):
        _fields_ = [("size", ctypes.c_ulong), ("descriptor", ctypes.c_void_p),
                    ("inherit", ctypes.c_int)]

    user = ctypes.WinDLL("user32", use_last_error=True)
    user.CreateDesktopW.restype = ctypes.c_void_p
    attributes = SecurityAttributes(ctypes.sizeof(SecurityAttributes), None, 1)
    # 162 also needs READ_CONTROL to query this object's security descriptor.
    read_control = 0x20000
    # Read/write objects, create windows and menus, enumerate. No desktop switch.
    access = read_control | 0x01 | 0x80 | 0x02 | 0x04 | 0x40
    handle = user.CreateDesktopW(name, None, None, 0, access, ctypes.byref(attributes))
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        yield subprocess.STARTUPINFO(lpAttributeList={"handle_list": [handle]})
    finally:
        if not user.CloseDesktop(ctypes.c_void_p(handle)):
            raise ctypes.WinError(ctypes.get_last_error())


@contextmanager
def session(exe, profile, desktop, *, scheduled=False, private_gui=False):
    # Thunderbird saves its chosen port in prefs.js. Request a fresh port on restart.
    startup = 'user_pref("marionette.port", 0);\n'
    if scheduled:
        # Marionette can disable updates on launch. Leave the timer and its history alone.
        startup += 'user_pref("extensions.update.enabled", true);\n'
        startup += 'user_pref("extensions.update.autoUpdateDefault", true);\n'
    (profile / "user.js").write_text(startup, encoding="ascii")
    port = profile / "MarionetteActivePort"
    port.unlink(missing_ok=True)
    args = [exe, "-no-remote", "-offline", "-profile", profile, "-marionette"]
    env = client_env(profile.parent)
    env["MOZ_REMOTE_ALLOW_SYSTEM_ACCESS"] = "1"
    if private_gui:
        require(desktop and desktop.lpAttributeList.get("handle_list"),
                "Windowed automation requires an isolated desktop")
    else:
        args.insert(2, "-headless")
        env["MOZ_HEADLESS"] = "1"
    # A GUI helper can outlive Thunderbird and inherit both stdout and the
    # working directory. Neither should keep the disposable profile in use.
    cwd = Path(exe).parent if private_gui else profile.parent
    with TemporaryFile() as output:
        proc = subprocess.Popen(args, cwd=cwd, env=env,
                                creationflags=subprocess.CREATE_NO_WINDOW, startupinfo=desktop,
                                stdin=subprocess.DEVNULL,
                                stdout=output, stderr=subprocess.DEVNULL)
        with marionette_session(proc, port, output) as command:
            yield command


@contextmanager
def marionette_session(proc, port, output):
    try:
        deadline = time.monotonic() + 60
        while proc.poll() is None and time.monotonic() < deadline:
            if port.is_file() and port.read_text().strip().isdigit():
                break
            time.sleep(0.2)
        else:
            raise RuntimeError("The isolated Thunderbird process did not start Marionette")
        with socket.create_connection(("127.0.0.1", int(port.read_text())), timeout=90) as sock, \
                sock.makefile("rb") as stream:
            require(receive(stream)["marionetteProtocol"] == 3, "Unknown Marionette protocol")
            serial = 0

            def command(name, params=None):
                nonlocal serial
                serial += 1
                data = json.dumps([0, serial, name, params or {}]).encode()
                try:
                    sock.sendall(str(len(data)).encode() + b":" + data)
                    kind, seq, error, result = receive(stream)
                    require(kind == 1 and seq == serial, "Unexpected Marionette reply")
                    if error:
                        raise RuntimeError(error["error"])
                except (OSError, RuntimeError) as exc:
                    # Report only our last stage, never the client's raw output.
                    last = "startup"
                    prefix = b"RENAMER-STAGE "
                    output.seek(0)
                    for line in output:
                        if line.startswith(prefix):
                            last = line[len(prefix):].decode("utf8", errors="replace").strip()
                    raise RuntimeError(f"{name} failed at {last}: {exc}") from exc
                return result.get("value", result) if isinstance(result, dict) else result

            command("WebDriver:NewSession", {"capabilities": {"alwaysMatch": {}}})
            command("Marionette:SetContext", {"value": "chrome"})
            command("WebDriver:SetTimeouts", {"script": 60000})
            yield command
            command("Marionette:Quit", {"flags": ["eAttemptQuit"]})
        require(proc.wait(timeout=30) == 0, "Thunderbird did not exit normally")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait(timeout=20)


@contextmanager
def client_workspace():
    work = TemporaryDirectory(prefix="renamer-test-")
    try:
        yield Path(work.name)
    finally:
        # A Windows helper may hold the working directory briefly after GUI exit.
        deadline = time.monotonic() + 10
        while True:
            try:
                work.cleanup()
                break
            except PermissionError as exc:
                if getattr(exc, "winerror", None) != 32 or time.monotonic() >= deadline:
                    raise
                time.sleep(0.25)


def manual_window(exe, profile):
    # The setup process has exited. Run the visible client without automation access.
    (profile / "user.js").write_text(
        'user_pref("marionette.enabled", false);\n'
        'user_pref("devtools.debugger.remote-enabled", false);\n'
        'user_pref("extensions.update.enabled", false);\n', encoding="ascii")
    print("  Select Alpha and press F2 to test the account name. Right-click Beta for the folder menu.\n"
          "  Use the test profile only. Close its window when done. The profile will be deleted.", flush=True)
    subprocess.run([exe, "-no-remote", "-offline", "-profile", profile],
                   cwd=profile.parent, env=client_env(profile.parent), check=True,
                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("  Window closed. Record keyboard and IME results manually.", flush=True)


def package_identity(asset, addon_id):
    with ZipFile(asset) as archive:
        manifest = json.loads(archive.read("manifest.json"))
    gecko = manifest["browser_specific_settings"]["gecko"]
    require(gecko["id"] == addon_id, "Unexpected package ID")
    return manifest["version"], gecko["update_url"]


def run_scenario(command, filename, options):
    script = "\n".join((HERE / name).read_text(encoding="utf8") for name in ("thunderbird-ui.js", filename))
    result = command("WebDriver:ExecuteAsyncScript", {
        "script": script, "args": [options], "newSandbox": True,
        "sandbox": "default", "filename": filename, "line": 1,
    })
    require(result["ok"], f"{options['step']} failed at {result['stage']}")


def verify(exe, app, asset, addon_id, *, baseline=None, manual=False, private_gui=False):
    require(not (manual and baseline), "Manual checks require a fresh profile")
    require(not (manual and private_gui), "Manual and automated window checks are separate modes")
    version, feed = package_identity(asset, addon_id)
    previous = None
    if baseline:
        previous, old_feed = package_identity(baseline, addon_id)
        require(old_feed == feed, "Overlay would change the update channel")
    print(f"Thunderbird {app['Version']} ({app['BuildID']}) / {asset.name}", flush=True)
    with client_workspace() as directory, test_desktop(directory.name) as desktop:
        profile = directory.resolve() / "profile"
        (profile / "Mail" / "Local Folders").mkdir(parents=True)
        # Seed the account only on first launch so restart tests the persisted name.
        (profile / "prefs.js").write_text("".join(
            f'user_pref("{key}", {json.dumps(value)});\n' for key, value in PREFS.items()
        ), encoding="ascii")
        args = dict(profile=str(profile), build=app["BuildID"], id=addon_id, feed=feed, upgrade=bool(baseline))
        phases = ("baseline", "install", "restart") if baseline else ("install", "restart")
        if manual:
            phases = ("setup",)
        xpi = profile / "extensions" / (addon_id + ".xpi")
        for phase in phases:
            with session(exe, profile, desktop, private_gui=private_gui) as command:
                def inspect(step):
                    active = previous if step in ("baseline", "baseline-loaded") else version
                    run_scenario(command, "thunderbird-scenario.js", dict(args, step=step, version=active))

                inspect("guard")
                if baseline and phase == "install":
                    require(xpi.read_bytes() == baseline.read_bytes(), "Baseline missing after restart")
                    inspect("baseline-loaded")
                expected = baseline if phase == "baseline" else asset
                if phase != "restart":
                    installed = command("Addon:Install", {"path": str(expected), "temporary": False})
                    require(installed == addon_id, "Wrong installed add-on ID")
                require(xpi.read_bytes() == expected.read_bytes(), "Installed XPI differs from build")
                inspect(phase)
            print(f"  {phase} OK", flush=True)
        if manual:
            manual_window(exe, profile)


def read_clients(paths):
    require(sys.platform == "win32", "This client test targets Windows")
    clients = {}
    for path in paths:
        exe = path.resolve(strict=True)
        ini = ConfigParser(interpolation=None)
        ini.read(exe.with_name("application.ini"), encoding="utf8")
        require(exe.name.lower() == "thunderbird.exe" and ini.get("App", "Name") == "Thunderbird",
                "Expected an extracted Thunderbird client")
        clients[exe] = ini["App"]
    return clients


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("client", type=Path, nargs="+", help="Path to an extracted thunderbird.exe")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--private-gui", action="store_true",
                      help="Run the automated checks with native windows on an isolated Windows desktop")
    mode.add_argument("--manual", action="store_true",
                      help="Open one disposable offline window per client for physical keyboard and IME checks")
    args = parser.parse_args()
    clients = read_clients(args.client)
    packages = runpy.run_path(str(HERE / "package-check.py"))["verified_packages"]
    for asset, addon_id in packages():
        for exe, app in clients.items():
            verify(exe, app, asset, addon_id, manual=args.manual, private_gui=args.private_gui)
        # Both packages have identical UI code. Do not ask for duplicate manual runs.
        if args.manual:
            break


if __name__ == "__main__":
    main()
