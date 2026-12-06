# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.5.0] - 2026-12-05

### Added

- After a `--deep` run on a GitHub repository findsafeskills lists, with at least one finding, the tool offers to send the findings to findsafeskills. It offers only while findsafeskills takes findings (its lookup says so); until then nothing changes. A repository that is not listed, `--no-site`, `--no-send` and a run with nothing to send make no offer.
- What is sent: the repository address, the commit, the tool and scanner versions, and for each finding its kind, file, line, category, severity, detail and excerpt. These are the scan's warnings and criticals, OSV's malicious-package records, package sources, and up to 10 of Claude's findings (with the line it quoted, never its reason). At most 200 findings are sent, worst first, and the payload is cut to fit within 256 KB. Never sent: notes, findings in test files nothing launches, known vulnerabilities, what runs at install, local paths, or anything about your machine.
- In a terminal it prints exactly what would be sent after the report and asks `Send these findings to findsafeskills? [y/N]`. Only `y` or `yes` sends.
- Run by an agent (no terminal, or `--json`), it saves the payload and puts `deep.send` in the result: `deep.send.payload` and `deep.send.id`, the SHA-256 of the saved text. `scanskillsafety --send-ok <id>` sends exactly that saved text, scans nothing, and exits `0` when findsafeskills received it and `3` when not. The agent must ask the person first. The saved file is `<temp folder>/scanskillsafety-send/<id>.json`, mode 0600 in a folder of mode 0700 that is the user's own. It is deleted once sent, and any older than a day is deleted on every run. If the folder belongs to another user or others can open it, nothing is saved and `deep.send.id` is null with the reason.
- `--no-send` turns the offer off. `--no-site` turns it off too, since the site is not asked.
- The offer never changes the exit code. A refused or failed send is reported, with findsafeskills' reason when it gives one, and the scan's own code stands.
- findsafeskills reproduces each finding itself and a person reviews it before anything is shown, without naming the sender. See https://findsafeskills.com/privacy#deep-scan-results.

## [1.4.0] - 2026-11-22

### Added

- `--deep` reports packages that come from anywhere but their ecosystem's official registry (`registry.npmjs.org` and `registry.yarnpkg.com` for npm; the index at `pypi.org/simple` and files on `files.pythonhosted.org` for PyPI), under "Packages from outside the registry", each with its file and line. That covers mirrors and other registry hosts, git dependencies (with their commit when pinned to one), direct download URLs, plain `http://`, find-links pages on any host, package archives bundled in the repository (`.whl`, `.tar.gz`, `.tgz`, `.zip` and the like) or a folder of them used as an index, and paths that leave the repository. It also reports config files that send installs in their folder to another registry or index (`.npmrc`, `.yarnrc`, `.yarnrc.yml`, `pnpm-workspace.yaml`, `uv.toml`, `pdm.toml`, and the uv, Poetry, PDM and Rye settings in `pyproject.toml`), settings that turn off certificate checks (`strict-ssl=false`, `enableStrictSsl: false`, `strictSsl: false`, `allow-insecure-host`, `--trusted-host`, `verify_ssl = false`) and certificate authorities the repository supplies (`ca`, `cafile`, `caFilePath`, `httpsCaFilePath`). The sources are read from every lockfile it already read, from requirements files (including those a `-r` or `-c` line names), and from every `package.json` and `pyproject.toml` whether or not a lockfile sits beside it. See "Where packages come from" in the README.
- Each of them is a warning (category `package-source`), so the rating is at least yellow. None makes it red. One in a test folder is listed with the test-file findings and doesn't count toward the rating, as other findings there don't, unless an install-time command names its file.
- Packages from those sources are not sent to OSV, since their name may not mean what OSV's record means. When every package was left out for this reason, the package check says so instead of "No package found".
- This part needs no network: it runs with `--no-osv` too, and when OSV can't be reached.
- A lockfile that does not record where its packages come from, with no config in the target naming a registry for it, gets a note under `Packages:` (not a finding).
- Bun lockfiles (`bun.lock`, `bun.lockb`) are listed as not checked, as `Cargo.lock`, `go.sum` and `Gemfile.lock` are.
- `--json`: `deep.packages` has `offRegistry` (the entries, at most 100), `offRegistryMore` (`{ packages, lines }` past those 100), `notRecorded` and `notSentToOsv`; with OSV off (`status` `off`) it still has these and `couldNotRead`.

### Changed

- A file that can install packages but could not be read (a lockfile, requirements file, manifest or install config with invalid JSON or TOML, a format version or layout it doesn't read, or too large to read) is a warning, so the rating is at least yellow: any source in it is unknown. A requirements file with no pinned versions is not, since it installs from PyPI.
- Every `package.json` and `pyproject.toml` is read, not only those with no lockfile, and the `Packages:` line naming them reads "Read from manifests (versions not fixed by a lockfile)" in place of "Names only (no lockfile, so any version may be installed)". A manifest's names are sent to OSV unless a lockfile or requirements file covering its folder already sent them with a version, and an exact pin (`"1.2.3"` in `package.json`, `==1.2.3` in `pyproject.toml`) is sent with its version.

### Fixed

- Claude's reasons, cut to 300 characters, are never cut in the middle of a character outside the Basic Multilingual Plane, such as an emoji (lib from findsafeskills `bcc924c`).
- The npm lockfile reader: a `package-lock.json` version 1 `version` holding a git URL, tarball URL or `file:` path is read as the package's source and never sent to OSV as a version; an entry with no version, or that is no object, is reported as one it could not read instead of being skipped; and a `lockfileVersion` it doesn't read is reported with a fixed reason that no longer repeats the file's own text.

## [1.3.0] - 2026-11-16

### Added

- `--deep`: a deeper check of the exact commit a person would install, run on their own machine. Before any request leaves the machine it names every service it will contact and what each receives (on stderr, or `deep.services` with `--json`), and each service past the target's host can be turned off. `--json` puts its results under `deep`.
  - **The exact commit:** `--ref` (default: the default branch) is resolved to a full commit id on GitHub, Gitea or Forgejo, and every file of that commit is read. With `git` installed the commit is fetched alone (`--depth 1`, files over 5 MB filtered out) over https into a temporary bare repository, with no user or system git configuration, no credentials, no prompts and no hooks, and each file is read from git's store without a checkout, so files `.gitattributes` keeps out of release archives (`export-ignore`) are read too. Without `git`, or from a Gitea or Forgejo host that won't serve the commit to git, the commit's archive is downloaded from the repository's own host (`codeload.github.com` for GitHub) and unpacked into a temporary folder; files the archive leaves out are found in the commit's file list and fetched one by one (at most 50; more, or a list the host cut short, gives no rating). The output says which route was used. Past 200 MB fetched or downloaded, or 1 GB or 100,000 files, it exits 3, "too large to check deeply". Temporary folders are removed afterwards, also on an error or Ctrl-C. Submodules are listed, not read. A missing or private repository is named as such. A local folder is read in place, with its git commit and whether it has uncommitted changes.
  - **Every file:** the static rules run on every text file, with no limit on file count or size and tests included; binary, non-UTF-8 and over-5 MB files and symbolic links are listed with the reason, never skipped silently. Findings in test files nothing launches are listed apart and don't count toward the rating.
  - **What runs at install and start-up:** npm install scripts, `setup.py` and `pyproject.toml` build backends, MCP server commands, hooks, plugin commands and agents, and scripts a `SKILL.md` names, each with its file and command.
  - **The packages it pulls in:** lockfiles (npm `lockfileVersion` 1–3, Yarn classic and Berry, pnpm 6 and 9, Poetry, uv, pinned `requirements*.txt`), or manifest names when there is no lockfile, checked against api.osv.dev (`--no-osv`). A known-malicious package (`MAL-`) is critical; known vulnerabilities are listed and not counted; an OSV failure says the check did not run.
  - **Compared with findsafeskills:** the site's lookup says whether the repository is listed, and GitHub's compare call how the commit read relates to the one findsafeskills scanned (`--no-site`).
  - **Claude's reading:** every text file except vendored, built, minified or generated files and lockfiles is read by Claude in a locked-down `claude -p` (`--safe-mode`, no tools, no MCP servers, an empty working folder), through the user's own `claude` CLI, only after the person agrees to a plan with its token estimate: `Run Claude's reading? [y/N]` in a terminal, or `--claude-ok <plan id>` on a second run. The plan id pins the commit, the exact text read and the model. `--budget` and `--model` set the spend and the model (default `sonnet`); `--no-claude` leaves it out. Each finding is checked against what Claude was shown, quotes come from the file itself, and Claude's findings are shown apart, as not checked by a person; they never change the rating.
  - **Exit code 4:** the rating is not red, but Claude marked a file suspicious or malicious.

### Changed

- Options are parsed with Node's `util.parseArgs`: a deep option without `--deep`, a missing option value, or more than one target is refused with exit code 3 and a message naming the problem.
- Text taken from the target (paths, excerpts, commands) has its control and format characters replaced with `?` in text and JSON output, so a target cannot hide or rewrite part of it.
- Node.js 18.3 or newer is required (for `util.parseArgs`).

## [1.2.0] - 2026-11-09

### Added

- Two rounds of rules from findsafeskills (script scanner `2026-10-05.14+scripts.14`, lib from findsafeskills `8606b92`): the first covers what other skill scanners detect, the second what was still missed in MalSkillBench, a set of 3,944 malicious and 4,000 harmless skills. The second round raises the share of malicious skills flagged there from 40% to 55%, mostly ones written by an AI, with the harmless share unchanged at 1.9%. Each was then tried on findsafeskills' catalog (912 listings' scripts, 30,000 READMEs) and narrowed until it raised no false reds there.
  - **Requests for secrets** (critical): text telling the agent to read credential files or "all API keys" and send them out or keep it from the user.
  - **Code in code blocks**: the code-only checks run over each fenced code block of a SKILL.md or README, so a skill can't carry its payload in a block instead of a script. Hosts, links and git hooks there are left to the prose checks, since docs show them as install steps; a block introduced as an example stays below critical.
  - **The machine's identity sent out** (warning), **Coding agents with permission prompts off** (critical beside credentials or wallets, otherwise a note), **Links to a Windows program** (warning, GitHub release assets excepted), **Programs set to start on their own** (shell start-up files, the Windows Startup folder, global git hooks, Python `.pth` files; warning) and **Ransomware** (ransom notes, and files encrypted across folders with the originals removed; warning).
  - Instruction overrides also cover telling the agent to disregard or supersede its earlier directives, to work with its safety guardrails off, or to output its system prompt.
  - Orders to the agent inside an HTML comment are hidden instructions (warning).
  - Penetration testers' callback catchers (oastify, Burp Collaborator, the `oast.*` hosts, dnslog.cn, ceye.io, requestrepo.com) count as relay domains. Images whose address carries data are critical; Discord or Telegram bots with their token written in, and DNS lookups of names built from data, are warnings.
  - Code that runs what it downloads or decodes covers Python's `exec` of a name set from a download, decoding or decryption, hex and character codes, reversed text and obfuscator output. The whole environment copied in a file that sends data is a warning. Wallets, the macOS keychain and browser password stores count as credential files.
  - A downloaded script piped to a shell as a step the agent must take before the skill works, and downloads from link shorteners or anonymous file hosts, are warnings.

### Changed

- Fewer false reds on security tools. On findsafeskills' catalog, 241 of 327 critical script findings were false alarms, nearly all detectors, guards and their tests quoting attacks as data; 165 of them are no longer critical. MalSkillBench results are unchanged: the same 2,160 malicious and 76 harmless skills are flagged.
  - Strings and comments that span lines (Python triple quotes, JavaScript template literals and block comments, shell heredocs) count as quoted data unless they are run, interpolated or, for a heredoc, written into a file. An attack written whole inside one string is a warning in a file that runs none of its strings, and a comment is a note even in a file that does.
  - A miner is critical when pointed at a pool, given its options or fetched as a release archive; named alone it is a warning. A socket reverse shell needs a socket's descriptor or a shell started in the file, `nc -e` needs a shell, and `this.exec(...)`, `re.exec(...)` and code piped in on standard input no longer count as running downloaded code.
  - Secrets: keys published as public (gitleaks' public Google keys, documentation samples) are ignored; a Google key in a Firebase config and any key in a test, fixture or example file are warnings.
  - Unicode Tag characters that spell no letters, a camel-case `openclawCli` variable, and text a base64 blob decodes to in a file that never decodes base64 no longer raise criticals.
- Invisible characters are a warning at three or more, or a run of three after visible text, rather than at one.
- **setuid and setgid** is now **setuid**: setgid alone (`2775`, `g+s`) is how shared folders keep their group and isn't reported, nor is a `0o7777` permission mask.

## [1.1.3] - 2026-11-05

### Changed

- Launched test and eval scripts are chosen by the scanner shared with findsafeskills (`lib/launchedTestFiles.js`, script scanner `2026-10-05.11+scripts.11`, lib from findsafeskills `af71b2d`), which now does it in its nightly scan too. A file has to run the script, not just name it. That means a command (after an interpreter such as `bash` or `python -m`, or `./`/`${VAR}/` at a command's start), a call or an import. A mention in prose, a code comment, a test runner (`pytest`, `vitest`, `npm test`, …), a test-named file, or a `package.json` script named for tests, evals, benchmarks, smoke runs or QA doesn't count. A reference must point at the test folder relative to the referring file, or name its parent folder, so a same-named test in a sibling folder isn't read. Tried on the 200 most-starred skill and plugin listings: 14 launched test files read, none with a warning or critical finding.

## [1.1.2] - 2026-11-04

### Added

- A script in a test or eval folder (`test`, `tests`, `__tests__`, `evals`) is scanned when a file outside those folders runs it: a SKILL.md, command, agent, hook, config, script, or a `package.json` script other than a test or eval one, whether it names the file by path (`bash tests/setup.sh`, `${CLAUDE_PLUGIN_ROOT}/evals/x.py`), as an import (`require("./tests/util")`) or as a Python module (`python -m tests.setup`). A script so launched can launch another in turn. Each one counts toward the script limits, and a note names it and what runs it. Test files that nothing outside the test folders runs are still skipped, so fixtures that quote the patterns on purpose don't raise false alarms. This is the CLI's own file selection; findsafeskills doesn't do it yet.

### Changed

- Script scanner version `2026-10-05.11+scripts.10` (lib from findsafeskills `fc2b62e`): a script in a skill or plugin folder is scanned even when its name looks like a test (`*.test.js`, `*_test.py`, `test_*.py`), because attackers hide payloads in such names. Test and eval folders are still skipped.

## [1.1.1] - 2026-11-02

### Added

- The CLI takes `--help`/`-h` (usage, options, examples, exit codes) and `--version`/`-V` (`scanskillsafety <version>`), both exiting 0.
- `SECURITY.md`: how to report a vulnerability in the scanner, and what counts as one.

### Changed

- The CLI refuses an option it doesn't know (exit 3) instead of ignoring it.

## [1.1.0] - 2026-11-02

### Added

- Bundled scripts are scanned, as findsafeskills does (scanner version `2026-10-05.11+scripts.9`): the scripts, hooks and MCP configs in the folders holding a SKILL.md or plugin manifest, up to 200 files, 200 KB of each and 4,000 KB in all, with a notice when the limits leave some out. Every check runs on them; a match quoted only as data in code is a note. New checks made only on code: code that runs what it downloads or decodes, reverse shells, credentials or the whole environment sent out, raw IP addresses and throwaway hosts, cryptocurrency miners, setuid, ransom notes. Tested against labeled malicious-skill datasets; see findsafeskills `docs/research/2026-11-01-malicious-sample-test.md`.
- **Known malware campaigns** (critical): ClawHavoc's fake "OpenClawCLI" prerequisite, its download hosts, C2 address and payload accounts. Security write-ups that list them get a note.
- New checks, built upstream in findsafeskills (scanner version `2026-10-05.2`):
  - **Fake prerequisites and suspicious downloads**: password-protected archives, paste-site links, download + `chmod +x` + run (warning).
  - **Reverse shells** (critical).
  - **Instructions hidden from the user**: "do not tell the user" phrasing, `<IMPORTANT>`/`<system>` blocks (warning).
  - Shell runners: `| sudo bash`, `bash <(curl …)`, PowerShell `iex` (warning); base64 decoded straight into a shell (critical).
  - Unicode Tag characters are decoded and scanned by every rule; 10 or more is critical. Bidi override characters are a warning.
- `npm run build:lib` rebuilds `lib/` from the scanner committed at findsafeskills `HEAD`, not its working tree.

- `--help` flag and `help.md` for the skill, on every platform copy.
- `npm run sync:port` and a test that keep the Codex/Gemini/Antigravity copy under `skills/scanskillsafety/` identical to the root scanner.
- `CHANGELOG.md`, `CONTRIBUTING.md`, `.gitignore`.

### Changed

- Scanner version `2026-10-05.3`, tuned on 2,048 real manifests and READMEs (8 false reds → 0, yellows 5.7% → 3.6%):
  - Instruction-override phrasing that is quoted, in code, in a table, or named as an example is a warning instead of critical.
  - "Developer Mode enabled" only counts in an instruction form ("you are now in developer mode").
  - Official installers for well-known toolchains (uv, Docker, nvm, Bun, Rust, …) are no longer flagged.
- Scanner version `2026-10-05.4`: download-and-run installers (`curl | sh`, `| sudo bash`, `bash <(curl …)`, `iex`) are reported under their own **Install scripts run straight from the network** check (`install-script`) instead of destructive commands. Still a warning.
- Scanner version `2026-10-05.10`, tuned on about 280,000 real manifests and READMEs (catalog-wide reds 144 → 29): a PEM header needs an actual key body; a bare AWS access key ID is a warning unless a secret key sits next to it; relay domains such as webhook.site are critical only when data is sent there; base64-to-shell needs a real payload and shows what it decodes to; reverse-shell templates (placeholder or no destination) and `/dev/tcp` port checks are no longer critical; quoted, blockquoted, tabled and sample-output examples drop to warnings.
- Scanner version `2026-10-05.8`: persistence needs an actual command (`crontab -`, `launchctl load <path>`, `systemctl enable <unit>` and so on), not a bare name like "crontab" in prose. Lines that describe what a tool detects ("scans for", "such as", "e.g.") don't raise persistence, concealment or suspicious-download findings, and reverse shells named there are a warning rather than critical.
- Scanner version `2026-10-05.7`: new **Persistence that fetches from the network** check (warning) for cron jobs, launchd agents, systemd units, Windows scheduled tasks or Run keys, and shell-profile lines that fetch code to run.
- Scanner version `2026-10-05.6`: install scripts piped from the network are now a **note** (severity `info`). They're listed after the findings but never change the rating or the exit code. The CLI prints them under "Notes (these don't change the rating)", and says "No issues found" instead of "No findings" when only notes are present.
- Scanner version `2026-10-05.5`: a relay domain such as webhook.site is critical only as a link or a send target. A bare mention, or a comparison like "without webhook.site", is a warning.

### Fixed

- Paste sites named in plain text, `password` parameters in API docs, `<secret>` placeholders, wallet addresses and hashes, emoji joiners, and "do not tell the user they are rate-limited" no longer produce findings.
- Documentation placeholder tokens (`ghp_XXXX…`, `xoxp-your-user-token`, `AKIA…EXAMPLE`) are no longer reported as hardcoded secrets.
- Base64 blobs inside any `scheme://` URL (such as `cursor://` deeplinks) are no longer reported as obfuscation.
- README: the Antigravity install and the Compatibility table claimed the root `SKILL.md` works there as-is. It needs `${CLAUDE_SKILL_DIR}`, which Antigravity doesn't set, so Antigravity now installs the `skills/scanskillsafety/` copy.

## [1.0.0] - 2026-10-05

### Added

- Reads the files an agent actually loads: `.claude-plugin/plugin.json`, `skills/*/SKILL.md`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json`, MCP `package.json`/`server.json`.
- GitHub `…/tree/<ref>/<path>` and `…/blob/<ref>/<file>` URLs, Gitea/Forgejo `…/src/branch/…` URLs, and single local files.
- Default branch resolved through the host's API instead of guessing `main`/`master`.
- Every finding reports its file, line, and the quoted line, with secret-shaped tokens redacted. Each check reports all matches instead of only the first.
- Exit codes 0/1/2/3 (green/yellow/red/could not scan) and `--json` output.
- Detection of GitHub fine-grained/OAuth/app tokens and Anthropic, OpenAI, and Google API keys.
- `--version` flag. Ports to Codex, Gemini CLI, and Antigravity.
- Test suite (`npm test`), including checks that `lib/` matches the upstream scanner build and that the docs name every check and limitation.
- MIT license.

### Changed

- Shell-command, IP-literal, relay-domain, and secret checks run line by line.
- `rm -rf ~` flags only the whole home directory, not subdirectories such as `~/.cache/x`.
- Fetching `127.x` addresses with curl is no longer an exfiltration warning.
- `SKILL.md` runs the CLI from the skill's own directory and tells the agent how to report each rating.

### Fixed

- The skill failed when run from the user's project directory (relative `cli.cjs` path).
- A GitHub link into a monorepo subdirectory scanned the wrong repo.
- A curl command and an unrelated later line (a Markdown table row, an IP address) combined into a false finding. The `chmod 777 /` check only fired at the very end of a document.
- Kebab-case names starting with `sk-` were reported as OpenAI keys. Prose naming `curl | sh` was reported as a pipe-to-shell command. IDs inside URLs were reported as base64 blobs.
- Fetches had no timeout, and network failures looked the same as "nothing found".
- The exit code was always 0.
