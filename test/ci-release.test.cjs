const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = path.join(__dirname, '..', 'tools', 'ci-release.py');
const python = process.platform === 'win32' ? 'python' : 'python3';

// Runs the publisher for real, with git local and everything that leaves the machine stubbed.
const driver = `
import importlib.util, json, os, pathlib, subprocess, sys, types

spec = importlib.util.spec_from_file_location("ci_release", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
source = os.environ["GITHUB_SHA"]
command, output = module.command, module.output

def fake_command(*args):
    if args[0] == "git" and "fetch" not in args and "push" not in args:
        command(*args)
    elif args[0] == sys.executable:
        version = json.loads(pathlib.Path("plugin.json").read_bytes())["version"]
        pathlib.Path("dist").mkdir(exist_ok=True)
        pathlib.Path("dist/t3-orchestrator-" + version + ".zip").write_bytes(b"zip")

def fake_output(*args):
    if args[0] == "gh":
        return json.dumps([{"merged_at": "now", "base": {"ref": "main"}, "merge_commit_sha": source}])
    if args[-1] == "FETCH_HEAD":
        return source
    return output(*args)

module.command, module.output = fake_command, fake_output

def fake_run(args, **kwargs):
    if args[0] == "gh":
        return types.SimpleNamespace(returncode=1, stdout="")
    return subprocess.run(args, **kwargs)

module.subprocess = types.SimpleNamespace(check_output=subprocess.check_output, run=fake_run)
module.main("stock.asar")
`;

function publish(t, manifest) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3o-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = path.join(dir, 'gitconfig');
  const repo = path.join(dir, 'repo');
  fs.writeFileSync(config, '[core]\n\tautocrlf = false\n[user]\n\tname = t\n\temail = t@example.invalid\n');
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
  // The publisher writes platform newlines, so the fixtures must match them byte for byte.
  const write = (name, text) => fs.writeFileSync(path.join(repo, name), text.replace(/\n/g, os.EOL));
  for (const name of ['plugin.json', 'package.json']) {
    write(name, JSON.stringify({ name: 't3-orchestrator', version: manifest }, null, 2) + '\n');
  }
  write('README.md', `Upload t3-orchestrator-${manifest}.zip\n`);
  write('server.mjs', '// generated\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Merge');
  git('tag', 'v0.17.9');
  const source = git('rev-parse', 'HEAD');
  execFileSync(python, ['-B', '-c', driver, script], {
    cwd: repo, encoding: 'utf8', stdio: 'pipe',
    env: { ...env, GITHUB_SHA: source, GITHUB_REPOSITORY: 'o/r', GITHUB_EVENT_NAME: 'push' }
  });
  return { git, source };
}

for (const [name, manifest, expected] of [
  ['a merge that already carries the next version is released as is', '0.18.0', 'v0.18.0'],
  ['a merge without a new version gets the next patch', '0.17.9', 'v0.17.10']
]) {
  test(name, t => {
    const { git, source } = publish(t, manifest);
    assert.equal(git('show', '-s', '--format=%s', 'HEAD'), `Release ${expected}`);
    assert.equal(git('rev-parse', 'HEAD^'), source);
    assert.equal(git('rev-parse', `${expected}^{}`), git('rev-parse', 'HEAD'));
  });
}
