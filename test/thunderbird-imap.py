"""Exercise folder renames against an empty loopback IMAP server in two isolated Windows clients."""
import argparse
import base64
from contextlib import contextmanager
import json
from pathlib import Path
import runpy
import shlex
import socketserver
import threading

HERE = Path(__file__).resolve().parent
client = runpy.run_path(str(HERE / "thunderbird-check.py"))
require = client["require"]
NAME = "测试目录"
# With only IMAP4rev1 advertised, this all-Chinese mailbox uses modified UTF-7.
WIRE_NAME = "&" + base64.b64encode(NAME.encode("utf-16be")).decode().rstrip("=").replace("/", ",") + "-"


class Handler(socketserver.StreamRequestHandler):
    """Only the commands for these empty, flat mailboxes. No credentials or message store."""

    def line(self, text):
        self.wfile.write((text + "\r\n").encode("ascii"))

    def handle(self):
        self.connection.settimeout(30)
        try:
            self.line("* PREAUTH [CAPABILITY IMAP4rev1] Ready")
            while data := self.rfile.readline(4096):
                tag, verb, *args = shlex.split(data.decode("ascii"))
                verb = verb.upper()
                with self.server.lock:
                    status = self.reply(verb, args)
                self.line(tag + " " + (status or "OK Completed"))
                if verb == "LOGOUT":
                    return
        except (TimeoutError, ConnectionError):
            pass
        except (ValueError, IndexError):
            self.server.unexpected.append("malformed command")

    def reply(self, verb, args):
        state = self.server
        if verb == "CAPABILITY":
            self.line("* CAPABILITY IMAP4rev1")
        elif verb in ("LIST", "LSUB"):
            pattern = args[0] + args[1]
            if not pattern:
                self.line(r'* LIST (\Noselect) "/" ""')
            for name in ("INBOX", "Trash", state.folder):
                if pattern in ("*", "%", name):
                    self.line(f'* {verb} () "/" "{name}"')
                    if name == state.folder:
                        state.listed.set()
        elif verb in ("SELECT", "EXAMINE"):
            if args[0] not in ("INBOX", "Trash", state.folder):
                return "NO No such mailbox"
            self.line(r"* FLAGS (\Seen \Answered \Flagged \Deleted \Draft)")
            self.line("* 0 EXISTS")
            self.line("* 0 RECENT")
            self.line("* OK [UIDVALIDITY 1] Valid")
            self.line("* OK [UIDNEXT 1] Next")
            return "OK [READ-WRITE] Selected"
        elif verb == "STATUS":
            self.line(f'* STATUS "{args[0]}" (MESSAGES 0 RECENT 0 UNSEEN 0 UIDNEXT 1 UIDVALIDITY 1)')
        elif verb == "CREATE" and args == ["Trash"]:
            # 128 can try to provision Trash while its initial LISTs overlap.
            return "NO [ALREADYEXISTS] Trash already exists"
        elif verb == "RENAME":
            old, new = args
            state.renames.append((old, new))
            if old == state.folder == "Project" and new == "Denied":
                return "NO [NOPERM] Test rename denied"
            if old == state.folder == "Project" and new == WIRE_NAME:
                state.folder = new
                return "OK Renamed"
            state.unexpected.append("RENAME")
            return "NO Unexpected rename"
        elif verb == "LOGOUT":
            self.line("* BYE")
        elif verb not in ("NOOP", "CLOSE", "SUBSCRIBE", "UNSUBSCRIBE", "CHECK"):
            state.unexpected.append(verb if verb.isalpha() and len(verb) < 20 else "invalid verb")
            return "BAD Unsupported command"


@contextmanager
def imap_server():
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler) as server:
        server.lock = threading.Lock()
        server.folder = "Project"
        server.renames = []
        server.listed = threading.Event()
        server.unexpected = []
        thread = threading.Thread(target=server.serve_forever, args=(0.05,))
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def setup(profile, port):
    (profile / "Mail" / "Local Folders").mkdir(parents=True)
    (profile / "ImapMail" / "loopback").mkdir(parents=True)
    prefs = dict(client["PREFS"])
    prefs.update({
        "network.proxy.no_proxies_on": "localhost, 127.0.0.1",
        "mail.accountmanager.accounts": "account1,account2",
        "mail.accountmanager.defaultaccount": "account2",
        "mail.account.account2.server": "server2",
        "mail.account.account2.identities": "id1",
        "mail.server.server2.type": "imap",
        "mail.server.server2.hostname": "127.0.0.1",
        "mail.server.server2.port": port,
        "mail.server.server2.socketType": 0,
        "mail.server.server2.authMethod": 3,
        "mail.server.server2.name": "Synthetic IMAP",
        "mail.server.server2.userName": "qa",
        "mail.server.server2.directory-rel": "[ProfD]ImapMail/loopback",
        "mail.server.server2.login_at_startup": False,
        "mail.server.server2.check_new_mail": False,
        "mail.server.server2.download_on_biff": False,
        "mail.server.server2.use_idle": False,
        "mail.server.server2.using_subscription": False,
    })
    del prefs["mail.account.account1.identities"]
    (profile / "prefs.js").write_text("".join(
        f'user_pref("{key}", {json.dumps(value)});\n' for key, value in prefs.items()
    ), encoding="ascii")


def verify(writer, reader, asset, addon_id):
    version, feed = client["package_identity"](asset, addon_id)
    print(f"Thunderbird {writer[1]['Version']} -> {reader[1]['Version']} / {asset.name}", flush=True)
    with imap_server() as server, client["client_workspace"]() as work, client["test_desktop"](work.name) as desktop:
        port = server.server_address[1]
        first = work.resolve() / "writer" / "profile"
        second = work.resolve() / "reader" / "profile"
        for profile in (first, second):
            setup(profile, port)
        xpi = first / "extensions" / (addon_id + ".xpi")
        expected = []
        for step, profile, (exe, app) in (
            ("deny", first, writer), ("before", second, reader),
            ("rename", first, writer), ("after", second, reader),
        ):
            server.listed.clear()
            args = dict(profile=str(profile), build=app["BuildID"], port=port, name=NAME,
                        id=addon_id, version=version, feed=feed)
            with client["session"](exe, profile, desktop, private_gui=True) as command:
                def inspect(phase):
                    client["run_scenario"](command, "thunderbird-imap.js", dict(args, step=phase))

                inspect("guard")
                if step == "deny":
                    installed = command("Addon:Install", {"path": str(asset), "temporary": False})
                    require(installed == addon_id, "Wrong installed add-on ID")
                    expected.append(("Project", "Denied"))
                if step == "rename":
                    expected.append(("Project", WIRE_NAME))
                if profile == first:
                    require(xpi.read_bytes() == asset.read_bytes(), "Installed XPI differs from build")
                inspect(step)
            require(not server.unexpected, f"{step}: unexpected IMAP command {server.unexpected}")
            require(server.renames == expected, f"{step}: wrong or repeated RENAME")
            require(server.folder == ("Project" if len(expected) == 1 else WIRE_NAME), "Wrong server state")
            if profile == second:
                require(server.listed.is_set(), "Second client did not fetch the mailbox list")
            print(f"  {step} OK", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("client", type=Path, nargs="+", help="Path to an extracted thunderbird.exe")
    args = parser.parse_args()
    clients = list(client["read_clients"](args.client).items())
    packages = runpy.run_path(str(HERE / "package-check.py"))["verified_packages"]
    for asset, addon_id in packages():
        for writer, reader in zip(clients, clients[1:] + clients[:1]):
            verify(writer, reader, asset, addon_id)


if __name__ == "__main__":
    main()
