// ABOUTME: Sending a deep scan's findings back to findsafeskills: the payload (exactly what is shown and sent, every string printable and
// ABOUTME: cut first), its send id, the copy saved for --send-ok, the request, and the offer made in a terminal or to an agent.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { printable, cut } = require("../printable");
const { quoteLine } = require("./reading");
const { NO_FOLLOW, NO_BLOCK } = require("./openFlags");
const { siteUrl } = require("./siteCompare");
const { readTextWithin } = require("../fetchRemote");
const { isObject, parseJson } = require("./util");

// The kind a sent finding has, by the source the scan gives it.
const KIND_OF_SOURCE = { scanner: "scanner", osv: "malicious-package", deep: "package-source" };
// The categories each kind may have, as the site's validator has them.
const SCANNER_CATEGORIES = [
  "role-override", "exfiltration", "obfuscation", "secrets", "destructive-commands", "install-script", "persistence", "suspicious-download",
  "remote-access", "privilege-escalation", "crypto-mining", "known-campaign", "concealment",
];
const CATEGORIES_OF = {
  scanner: SCANNER_CATEGORIES,
  "malicious-package": ["malicious-package"],
  "package-source": ["package-source"],
  claude: [
    "role-override", "exfiltration", "secrets", "remote-access", "persistence", "suspicious-download", "obfuscation",
    "destructive-commands", "privilege-escalation", "crypto-mining", "concealment", "install-script",
  ],
};
const LINE_MAX = 10_000_000;
const SEVERITY_RANK = { critical: 0, warning: 1 };
// The site's limits (findsafeskills src/lib/deepResults/submission.ts and POST /api/deep-results), kept to so a send is never refused.
const MAX_FINDINGS = 200;
const MAX_PAYLOAD_BYTES = 256 * 1024;
const MAX_CLAUDE_FINDINGS = 10;
const EXCERPT_MAX = 200;
const DETAIL_MAX = 300;
const FILE_MAX = 1024;
const REPOSITORY_MAX = 300;

// The site also refuses a lone surrogate, which printable leaves alone.
const shown = (value, max) => cut(printable(value).replace(/\p{Cs}/gu, "?"), max);
// The subfolder's parts with the empty and "." ones dropped; null when one is "..", which names no folder the site would accept.
const subfolderParts = (subpath) => {
  const parts = subpath.split("/").filter((part) => part !== "" && part !== ".");
  return parts.includes("..") ? null : parts;
};
// A path inside the repository, as the site requires: no backslash, no empty, "." or ".." part, not absolute.
const isRepositoryPath = (file) => !file.includes("\\") && file.split("/").every((part) => part !== "" && part !== "." && part !== "..");
const isSent = (f) => f.severity === "critical" || f.severity === "warning";
const isLine = (line) => Number.isInteger(line) && line >= 1 && line <= LINE_MAX;
// The site refuses a scan finding with no detail, a Claude finding with no line or quote, a line outside 1..10,000,000 and a category
// the kind does not have; a missing field is never sent as text. A scan finding with no line (absent) is sent with a null one.
const isAccepted = (kind, f) =>
  CATEGORIES_OF[kind].includes(f.category) &&
  (kind === "claude"
    ? typeof f.path === "string" && isLine(f.line) && typeof f.quote === "string"
    : typeof f.file === "string" && typeof f.detail === "string" && f.detail !== "" && (!Number.isInteger(f.line) || isLine(f.line)));

// The finding as sent, or null when its file is not a path the site accepts (a path too long is dropped, never cut;
// an unprintable character is replaced, and the finding dropped when what is left is not a path the site accepts).
function sentFinding(parts, kind, file, line, category, severity, detail, excerpt) {
  const joined = [...parts, file].join("/");
  if (Array.from(joined).length > FILE_MAX) return null;
  const sentPath = shown(joined, FILE_MAX);
  if (!isRepositoryPath(sentPath)) return null;
  return {
    kind,
    file: sentPath,
    line,
    category,
    severity,
    detail: detail === null ? null : shown(detail, DETAIL_MAX),
    excerpt: excerpt === null ? null : shown(excerpt, EXCERPT_MAX),
  };
}

const worstFirst = (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];

// The findings a run can send, worst first and at most 200: the scan's warnings and criticals (its own excerpt, or the line read from
// the file), OSV's malicious-package records and package sources, and up to 10 of Claude's, with the line it quoted and never its reason.
// Never sent: notes, findings in test files nothing launches, known vulnerabilities, what runs at install, local paths, the machine.
function buildPayload({ repository, subpath, commit, findings, claudeFindings, textOf, toolVersion, scannerVersion }) {
  const parts = subfolderParts(subpath);
  const header = { repository: shown(repository, REPOSITORY_MAX), commit, toolVersion, scannerVersion };
  if (parts === null) return { ...header, findings: [] };
  const fromScan = findings
    .filter((f) => isSent(f) && Object.hasOwn(KIND_OF_SOURCE, f.source) && isAccepted(KIND_OF_SOURCE[f.source], f))
    .map((f) => {
      const line = Number.isInteger(f.line) ? f.line : null;
      const excerpt = line === null ? null : typeof f.excerpt === "string" ? f.excerpt : quoteLine(textOf.get(f.file) ?? "", line);
      return sentFinding(parts, KIND_OF_SOURCE[f.source], f.file, line, f.category, f.severity, f.detail, excerpt);
    })
    .filter(Boolean);
  const fromClaude = claudeFindings
    .filter((f) => isSent(f) && isAccepted("claude", f))
    .map((f) => sentFinding(parts, "claude", f.path, f.line, f.category, f.severity, null, f.quote))
    .filter(Boolean)
    .sort(worstFirst)
    .slice(0, MAX_CLAUDE_FINDINGS);
  // Array.prototype.sort is stable, so findings of one severity keep the scan's order.
  const sent = [...fromScan, ...fromClaude].sort(worstFirst).slice(0, MAX_FINDINGS);
  return { ...header, findings: sent };
}

// The exact text shown and sent.
const payloadBytes = (payload) => JSON.stringify(payload, null, 2);
const sendId = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

// The payload within the site's 256 KB: its findings (worst first) cut from the end until it fits; null when there is none or not even one fits.
function fitPayload(payload) {
  if (payload.findings.length === 0) return null;
  let kept = payload.findings.length;
  const bytesOf = (n) => Buffer.byteLength(payloadBytes({ ...payload, findings: payload.findings.slice(0, n) }));
  if (bytesOf(kept) <= MAX_PAYLOAD_BYTES) return payload;
  while (kept > 0 && bytesOf(kept) > MAX_PAYLOAD_BYTES) kept--;
  return kept === 0 ? null : { ...payload, findings: payload.findings.slice(0, kept) };
}

// A send id: the SHA-256 of the saved bytes, in hex.
const SEND_ID = /^[0-9a-f]{64}$/;
const SEND_FOLDER = "scanskillsafety-send";
const SAVED_FILE = /^[0-9a-f]{64}\.json$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const sendFolder = () => path.join(os.tmpdir(), SEND_FOLDER);
const currentUid = () => (typeof process.getuid === "function" ? process.getuid() : null);
const isOwnFile = (st, uid) => st.isFile() && (uid === null || st.uid === uid);

// Why the folder may not hold saved findings: not a folder (a link counts as none), another user's, or one others can open. POSIX
// only; where there are no user ids (Windows) the folder is the user's own temporary folder's.
function folderRefusal(dir, uid) {
  const st = fs.lstatSync(dir);
  if (!st.isDirectory()) return `${dir} is not a folder`;
  if (uid === null) return null;
  if (st.uid !== uid) return `${dir} belongs to another user`;
  if ((st.mode & 0o077) !== 0) return `${dir} can be opened by other users`;
  return null;
}

// The folder ready to use, made if missing; or why it cannot be.
function ownFolder(dir, uid) {
  try {
    fs.mkdirSync(dir, { mode: 0o700 });
  } catch (err) {
    if (err.code !== "EEXIST") return `could not make ${dir} (${err.code})`;
  }
  return folderRefusal(dir, uid);
}

// An existing folder this user alone can open, or null.
function existingFolder(dir, uid) {
  try {
    return folderRefusal(dir, uid) === null ? dir : null;
  } catch {
    return null;
  }
}

// Writes the bytes to a file of this user's, made readable by this user alone; never through a link, and nothing is cut off before the
// file is known to be a plain file of this user's.
function writeOwnFile(file, bytes, uid) {
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | NO_FOLLOW, 0o600);
  try {
    if (!isOwnFile(fs.fstatSync(fd), uid)) throw new Error("not a file of this user's");
    fs.ftruncateSync(fd);
    fs.writeSync(fd, bytes);
    if (uid !== null) fs.fchmodSync(fd, 0o600);
  } finally {
    fs.closeSync(fd);
  }
}

function saveForSending(bytes, { dir = sendFolder(), uid = currentUid() } = {}) {
  const refused = ownFolder(dir, uid);
  if (refused) return { ok: false, reason: refused };
  const id = sendId(bytes);
  try {
    writeOwnFile(path.join(dir, `${id}.json`), bytes, uid);
  } catch {
    return { ok: false, reason: `could not save in ${dir}` };
  }
  return { ok: true, id };
}

// The saved bytes when the file is there, is a plain file of this user's, is less than a day old and still hashes to its id.
function readSaved(id, { dir = sendFolder(), uid = currentUid(), now = Date.now() } = {}) {
  if (!SEND_ID.test(id) || !existingFolder(dir, uid)) return { ok: false };
  let fd;
  try {
    fd = fs.openSync(path.join(dir, `${id}.json`), fs.constants.O_RDONLY | NO_FOLLOW | NO_BLOCK);
    const st = fs.fstatSync(fd);
    if (!isOwnFile(st, uid) || now - st.mtimeMs > DAY_MS) return { ok: false };
    const bytes = fs.readFileSync(fd, "utf-8");
    return sendId(bytes) === id ? { ok: true, bytes } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Deletes the saved file when it is a plain file in this user's folder; whether it did. Never throws, never follows a link.
function deleteSaved(id, { dir = sendFolder(), uid = currentUid() } = {}) {
  if (!SEND_ID.test(id) || !existingFolder(dir, uid)) return false;
  const file = path.join(dir, `${id}.json`);
  try {
    if (!fs.lstatSync(file).isFile()) return false;
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

// Every saved payload more than a day old is deleted, on every run; a folder that cannot be listed never stops a scan.
function pruneSaved({ dir = sendFolder(), uid = currentUid(), now = Date.now() } = {}) {
  if (!existingFolder(dir, uid)) return;
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names.filter((n) => SAVED_FILE.test(n))) {
    const file = path.join(dir, name);
    try {
      if (now - fs.lstatSync(file).mtimeMs > DAY_MS) fs.rmSync(file, { force: true });
    } catch {
      // Gone already.
    }
  }
}

const RECEIPT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ANSWER_MAX_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const REFUSAL_MAX_BYTES = 1024;
const REFUSAL_MAX = 200;

const endpoint = (base = siteUrl()) => `${base}/api/deep-results`;

// What the site said when it refused: its JSON {error}, printable and cut; "" when it said none or too much to be one.
async function refusalText(response, url) {
  const answer = await readTextWithin(response, url, REFUSAL_MAX_BYTES);
  await response.body?.cancel().catch(() => {});
  const body = answer.ok ? parseJson(answer.text) : null;
  return isObject(body) && typeof body.error === "string" ? shown(body.error, REFUSAL_MAX) : "";
}

// Posts the exact bytes to the site; the receipt it answers, or why there is none.
async function postPayload(bytes, fetchImpl, base = siteUrl()) {
  const url = endpoint(base);
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "User-Agent": "scanskillsafety", "Content-Type": "application/json" },
      body: bytes,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, reason: `network error (${printable(err.message)}): ${url}` };
  }
  if (!response.ok) {
    const said = await refusalText(response, url);
    return { ok: false, reason: `HTTP ${response.status}${said ? ` (${said})` : ""}: ${url}` };
  }
  const answer = await readTextWithin(response, url, ANSWER_MAX_BYTES);
  const body = answer.ok ? parseJson(answer.text) : null;
  if (!isObject(body) || typeof body.receipt !== "string" || !RECEIPT.test(body.receipt)) return { ok: false, reason: `did not answer a receipt: ${url}` };
  return { ok: true, receipt: body.receipt };
}

const PRIVACY_PATH = "/privacy#deep-scan-results";
const privacyLink = (base = siteUrl()) => `${base}${PRIVACY_PATH}`;
const siteHost = () => new URL(siteUrl()).host;
const sentMessage = (receipt) => `Sent: findsafeskills received them (receipt ${receipt}); nothing is shown until it is reproduced and reviewed.`;
const agreed = (answer) => /^\s*(y|yes)\s*$/i.test(answer ?? "");

// After a run that can send findings: in a terminal the exact payload and [y/N], sending only on yes; for an agent the payload saved
// under its id, which deep.send then carries, for --send-ok. The scan's result and exit code are the same whatever happens here.
async function offerToSend(result, { interactive, ask, write, fetchImpl, saveOptions = {} }) {
  const { payload } = result.deep.send;
  const bytes = payloadBytes(payload);
  if (!interactive) {
    const saved = saveForSending(bytes, saveOptions);
    result.deep.send = saved.ok ? { id: saved.id, payload } : { id: null, reason: `could not save them for --send-ok (${saved.reason})`, payload };
    return;
  }
  write(`findsafeskills would receive exactly this (what it keeps: ${privacyLink()}):\n${bytes}`);
  if (!agreed(await ask("Send these findings to findsafeskills? [y/N] "))) {
    write("Not sent.");
    return;
  }
  write(`Will contact: ${siteHost()} (receives the findings listed above).`);
  const sent = await postPayload(bytes, fetchImpl);
  write(sent.ok ? sentMessage(sent.receipt) : `Not sent: ${sent.reason}`);
}

const SAVED_SERVICE = "receives the findings saved under this id";
const NO_SAVED = "no saved findings with that id; run the scan again";

// --send-ok: the saved bytes, checked against their id, sent as they are; nothing is scanned. 0 when the site received them, 3 otherwise.
async function sendSaved(id, { fetchImpl, write, saveOptions = {} }) {
  const saved = readSaved(id, saveOptions);
  if (!saved.ok) return { code: 3, sent: false, reason: NO_SAVED };
  let host;
  try {
    host = siteHost();
  } catch {
    return { code: 3, sent: false, reason: "FINDSAFESKILLS_URL is not a web address; nothing was sent and the saved findings are kept" };
  }
  const service = `${host} (${SAVED_SERVICE})`;
  write(`Will contact: ${service}.`);
  const sent = await postPayload(saved.bytes, fetchImpl);
  if (!sent.ok) return { code: 3, sent: false, reason: sent.reason, service };
  deleteSaved(id, saveOptions);
  return { code: 0, sent: true, receipt: sent.receipt, service };
}

module.exports = { postPayload, buildPayload, fitPayload, payloadBytes, sendId, saveForSending, readSaved, deleteSaved, pruneSaved, offerToSend, sendSaved, privacyLink, sentMessage, SEND_ID };
