"""Publish a verified main-branch merge, or rehearse a release on manual dispatch."""

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


VERSION = r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
GIT_AUTH = ("git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential")


def command(*args):
    subprocess.run(args, check=True)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def version_tuple(value):
    match = re.fullmatch(VERSION, value)
    if not match:
        raise ValueError(f"Expected a stable semantic version, got {value!r}")
    return tuple(map(int, match.groups()))


def set_version(version):
    for name in ("plugin.json", "package.json"):
        path = Path(name)
        data = json.loads(path.read_bytes())
        data["version"] = version
        path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    readme = Path("README.md")
    updated = re.sub(r"t3-orchestrator-[\d.]+\.zip", f"t3-orchestrator-{version}.zip",
                     readme.read_text(encoding="utf-8"))
    readme.write_text(updated, encoding="utf-8")


def main(stock):
    source = os.environ["GITHUB_SHA"]
    repo = os.environ["GITHUB_REPOSITORY"]
    dry_run = os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    if not dry_run:
        pulls = json.loads(output("gh", "api", f"repos/{repo}/commits/{source}/pulls"))
        if not any(pr["merged_at"] and pr["base"]["ref"] == "main"
                   and pr["merge_commit_sha"] == source for pr in pulls):
            print("This push is not a pull request merge into main. Skipping publication.")
            return

    command(*GIT_AUTH, "fetch", "origin", "--tags", "main")
    tip = output("git", "rev-parse", "FETCH_HEAD")
    manifest = json.loads(Path("plugin.json").read_bytes())["version"]
    package = json.loads(Path("package.json").read_bytes())["version"]
    if manifest != package:
        raise ValueError("plugin.json and package.json must have the same version")

    versions = sorted(version_tuple(tag[1:]) for tag in output("git", "tag", "--list", "v*").splitlines()
                      if re.fullmatch("v" + VERSION, tag))
    previous = "v" + ".".join(map(str, versions[-1])) if versions else None
    resumed = not dry_run and tip != source
    if resumed:
        # An interrupted publication can already have pushed its release commit and tag.
        subject = output("git", "show", "-s", "--format=%s", tip)
        match = re.fullmatch("Release v(" + VERSION + ")", subject)
        if not match or output("git", "rev-parse", tip + "^") != source:
            print("A newer commit is on main. Skipping this superseded release.")
            return
        version = match.group(1)
        tag = "v" + version
        if output("git", "rev-parse", tag + "^{}") != tip:
            raise ValueError(f"{tag} does not point to the expected release commit")
        command("git", "checkout", "--detach", tip)
        earlier = [item for item in versions if item < version_tuple(version)]
        previous = "v" + ".".join(map(str, earlier[-1])) if earlier else None
    else:
        requested = version_tuple(manifest)
        latest = versions[-1] if versions else None
        if latest is not None and requested <= latest:
            requested = latest[0], latest[1], latest[2] + 1
        version = ".".join(map(str, requested))
        tag = "v" + version
        set_version(version)
    command("npm", "run", "prepare:github")
    command(sys.executable, "tools/release.py", stock)
    archive = Path("dist") / f"t3-orchestrator-{version}.zip"
    checksum = archive.with_suffix(".zip.sha256")
    checksum.write_text(f"{hashlib.sha256(archive.read_bytes()).hexdigest()}  {archive.name}\n", encoding="ascii")
    if dry_run:
        print(f"Verified {archive} for {tag}. Manual rehearsal leaves GitHub unchanged.")
        return

    if not resumed:
        command("git", "add", "--", "plugin.json", "package.json", "README.md", "server.mjs")
        command("git", "-c", "user.name=github-actions[bot]", "-c",
                "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                "commit", "--allow-empty", "-m", f"Release {tag}")  # empty when the merge set the version
        command("git", "-c", "user.name=github-actions[bot]", "-c",
                "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                "tag", "-a", tag, "-m", f"T3 Orchestrator {tag}")
        command(*GIT_AUTH, "push", "--atomic", "origin", "HEAD:refs/heads/main", f"refs/tags/{tag}")

    existing = subprocess.run(("gh", "release", "view", tag, "--repo", repo, "--json", "isDraft"),
                              capture_output=True, text=True)
    if existing.returncode:
        args = ["gh", "release", "create", tag, "--repo", repo, "--draft", "--verify-tag",
                "--title", f"T3 Orchestrator {tag}", "--generate-notes",
                "--notes", f"Install from T3EX Community or upload the attached ZIP.\n\nSHA-256 is attached."]
        if previous:
            args.extend(("--notes-start-tag", previous))
        command(*args)
    elif not json.loads(existing.stdout)["isDraft"]:
        print(f"{tag} is already published.")
        return
    command("gh", "release", "upload", tag, str(archive), str(checksum), "--repo", repo, "--clobber")
    command("gh", "release", "edit", tag, "--repo", repo, "--draft=false", "--latest")


if __name__ == "__main__":
    main(sys.argv[1])
