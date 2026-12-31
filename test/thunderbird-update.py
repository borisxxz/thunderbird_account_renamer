"""Verify the published Renamer upgrade in new Windows profiles, or overlay a local build."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

HERE = Path(__file__).resolve().parent
client = runpy.run_path(str(HERE / "thunderbird-check.py"))
require = client["require"]
ADDON = "account-f2-renamer@borisxxz.github.io"
PREVIOUS, CURRENT = "0.0.5", "0.0.6"
# Independent release snapshots. Do not derive the expected hashes from the live feed.
HASHES = {
    "github": {
        PREVIOUS: "d8556be32febc7c5d53d8f666c97f7d4903396f171e3f63b8f6030fed9e1a7c9",
        CURRENT: "2fd0fea1c41c6b8789c194f5ae1df774744a8ee33a6691dcf9db1d131a97f3e4",
    },
    "cnb": {
        PREVIOUS: "121af508cdf965556cd06604ecd773aa55155edecd546382205f284c7d57f0cf",
        CURRENT: "0290811769ba1d61ad5492c2e01a2a2a5590e42a0f335c5a89edd669572970bc",
    },
}
GITHUB = "https://github.com/borisxxz/thunderbird_account_renamer/releases"
CNB = "https://cnb.cool/boris007/thunderbird_account_renamer/-"
FEEDS = {"github": GITHUB + "/latest/download/updates.json",
         "cnb": CNB + "/git/raw/main/updates-cnb.json"}
HOSTS = {"github": ["github.com", "release-assets.githubusercontent.com"],
         "cnb": ["cnb.cool", "asset.cnb.cool"]}


def link(channel, version):
    root = GITHUB if channel == "github" else CNB + "/releases"
    return f"{root}/download/v{version}/account_f2_renamer-{version}-{channel}.xpi"


def download(directory, channel, version):
    class ReleaseRedirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            dest = urlsplit(newurl)
            require(dest.scheme == "https" and dest.netloc in HOSTS[channel], "Unexpected XPI redirect")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    url = link(channel, version)
    with build_opener(ReleaseRedirect).open(url, timeout=40) as response:
        data = response.read(1024 * 1024)
    require(hashlib.sha256(data).hexdigest() == HASHES[channel][version],
            f"Wrong release digest for {channel} {version}")
    path = directory / url.rsplit("/", 1)[1]
    path.write_bytes(data)
    return path


def scheduled(exe, app, channel, previous):
    print(f"Thunderbird {app['Version']} ({app['BuildID']}) / {FEEDS[channel]}", flush=True)
    script = (HERE / "thunderbird-update.js").read_text(encoding="utf8")
    # No mail servers, identities or saved credentials. The client starts offline.
    prefs = {k: v for k, v in client["PREFS"].items()
             if not k.startswith(("mail.account", "mail.server.", "mail.identity.", "network.dns."))}
    prefs.update({"app.use_without_mail_account": True, "extensions.update.enabled": True,
                  "extensions.systemAddon.update.enabled": False, "extensions.getAddons.cache.enabled": False})
    with TemporaryDirectory(prefix="renamer-poll-") as directory, client["test_desktop"](Path(directory).name) as desktop:
        profile = Path(directory).resolve() / "profile"
        profile.mkdir()
        (profile / "prefs.js").write_text("".join(
            f'user_pref("{k}", {json.dumps(v)});\n' for k, v in prefs.items()
        ), encoding="ascii")
        options = dict(profile=str(profile), build=app["BuildID"], id=ADDON, hosts=HOSTS[channel],
                       feed=FEEDS[channel], link=link(channel, CURRENT), old=PREVIOUS, new=CURRENT)
        xpi = profile / "extensions" / (ADDON + ".xpi")
        for phase in ("scheduled", "restart"):
            with client["session"](exe, profile, desktop, scheduled=True) as command:
                def observe(step):
                    result = command("WebDriver:ExecuteAsyncScript", {
                        "script": script, "args": [dict(options, step=step)], "newSandbox": True,
                        "sandbox": "default", "filename": "thunderbird-update.js", "line": 1,
                    })
                    for event in result["events"]:
                        print(" ", event, flush=True)
                    if not result["ok"]:
                        raise RuntimeError(f"{step} failed at {result['stage']}")
                    return result["tick"]

                if phase == "scheduled":
                    observe("guard")
                    addon = command("Addon:Install", {"path": str(previous), "temporary": False})
                    require(addon == ADDON and xpi.read_bytes() == previous.read_bytes(), "Wrong starting XPI")
                    command("WebDriver:SetTimeouts", {"script": 80000})
                options["tick"] = observe(phase)
                digest = hashlib.sha256(xpi.read_bytes()).hexdigest()
                require(digest == HASHES[channel][CURRENT], f"{phase} XPI differs from the public release")
            print(f"  {phase} OK, SHA-256 {digest}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("client", type=Path, nargs="+", help="Extracted thunderbird.exe")
    parser.add_argument("--channel", choices=HASHES, help="Default: both channels")
    parser.add_argument("--overlay", action="store_true", help="Test local file installs instead of polling")
    args = parser.parse_args()
    clients = client["read_clients"](args.client)
    channels = [args.channel] if args.channel else list(HASHES)
    with TemporaryDirectory(prefix="renamer-xpi-") as directory:
        if not args.overlay:
            for channel in channels:
                previous = download(Path(directory), channel, PREVIOUS)
                for exe, app in clients.items():
                    scheduled(exe, app, channel, previous)
            return

        packages = runpy.run_path(str(HERE / "package-check.py"))["verified_packages"]
        for asset, addon_id in packages():
            channel = asset.stem.rsplit("-", 1)[1]
            require(channel in HASHES and addon_id == ADDON, "Unexpected development package")
            if channel not in channels:
                continue
            for version in (PREVIOUS, CURRENT):
                baseline = download(Path(directory), channel, version)
                print("Overlay from", baseline.name, flush=True)
                for exe, app in clients.items():
                    client["verify"](exe, app, asset, addon_id, baseline=baseline)


if __name__ == "__main__":
    main()
