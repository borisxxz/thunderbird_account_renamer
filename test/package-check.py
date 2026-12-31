"""Build both update flavors in an isolated directory, then verify their contents."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SLUG = "account_f2_renamer"
CNB_FEED = "https://cnb.cool/boris007/thunderbird_account_renamer/-/git/raw/main/updates-cnb.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verified_packages():
    """Each checked XPI is available until the caller advances the iterator."""
    source = json.loads((ROOT / "manifest.json").read_text(encoding="utf8"))
    gecko = source["browser_specific_settings"]["gecko"]
    github_feed = source["homepage_url"] + "/releases/latest/download/updates.json"
    require(gecko["update_url"] == github_feed, "GitHub update URL mismatch")
    runner = shutil.which("npx.cmd") or shutil.which("npx")
    require(runner, "Install Node.js with npx before running this optional packaging check")
    expected = {"manifest.json", "background.js", "rename.html", "rename.js"}
    expected.update(source["icons"].values())
    for api in source["experiment_apis"].values():
        expected.update([api["schema"], api["parent"]["script"]])
    for flavor, feed in (("github", github_feed), ("cnb", CNB_FEED)):
        with tempfile.TemporaryDirectory(prefix="addon-check-") as name:
            work = Path(name)
            for rel in expected:
                require(not Path(rel).is_absolute() and ".." not in Path(rel).parts, "Invalid member")
                if rel == "manifest.json":
                    continue
                dst = work / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / rel, dst)
            gecko["update_url"] = feed
            (work / "manifest.json").write_text(json.dumps(source, indent=2), encoding="utf8")
            subprocess.run([runner, "--yes", "web-ext@8", "build"], cwd=work, check=True)
            archives = list((work / "web-ext-artifacts").glob("*.zip"))
            base = SLUG + "-" + source["version"]
            require(len(archives) == 1 and archives[0].name == base + ".zip", "Unexpected ZIP name")
            asset = archives[0].with_name(base + "-" + flavor + ".xpi")
            shutil.copyfile(archives[0], asset)
            with zipfile.ZipFile(asset) as archive:
                require(archive.testzip() is None, "XPI member failed CRC check")
                files = [p.filename for p in archive.infolist() if not p.is_dir()]
                require(set(files) == expected and len(files) == len(expected), "Unexpected XPI members")
                require(json.loads(archive.read("manifest.json")) == source, "Manifest changed in package")
                for rel in expected - {"manifest.json"}:
                    require(archive.read(rel) == (ROOT / rel).read_bytes(), "Member differs: " + rel)
            yield asset, gecko["id"]


if __name__ == "__main__":
    for package, _ in verified_packages():
        print(package.name, "OK")
