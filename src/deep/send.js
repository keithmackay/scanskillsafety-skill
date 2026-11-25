// ABOUTME: Sending a deep scan's findings back to findsafeskills: the payload (exactly what is shown and sent, every string printable and
// ABOUTME: cut first), its send id, the copy saved for --send-ok, the request, and the offer made in a terminal or to an agent.
"use strict";

const crypto = require("crypto");
const { printable, cut } = require("../printable");
const { quoteLine } = require("./reading");

// The kind a sent finding has, by the source the scan gives it.
const KIND_OF_SOURCE = { scanner: "scanner", osv: "malicious-package", deep: "package-source" };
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
const isRepositoryPath = (path) => !path.includes("\\") && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
const isSent = (f) => f.severity === "critical" || f.severity === "warning";
// The site refuses a scan finding with no detail and a Claude finding with no line or quote; a missing field is never sent as text.
const isAccepted = (f) =>
  typeof (f.source === undefined ? f.path : f.file) === "string" &&
  (f.source === undefined ? Number.isInteger(f.line) && typeof f.quote === "string" : typeof f.detail === "string" && f.detail !== "");

// The finding as sent, or null when its file is not a path the site accepts (a path is never cut, so it cannot become a different one).
function sentFinding(parts, kind, file, line, category, severity, detail, excerpt) {
  const path = [...parts, file].join("/");
  if (Array.from(path).length > FILE_MAX) return null;
  const sentPath = shown(path, FILE_MAX);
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
    .filter((f) => isSent(f) && isAccepted(f) && Object.hasOwn(KIND_OF_SOURCE, f.source) && (f.source !== "osv" || f.category === "malicious-package"))
    .map((f) => {
      const line = Number.isInteger(f.line) ? f.line : null;
      const excerpt = line === null ? null : typeof f.excerpt === "string" ? f.excerpt : quoteLine(textOf.get(f.file) ?? "", line);
      return sentFinding(parts, KIND_OF_SOURCE[f.source], f.file, line, f.category, f.severity, f.detail, excerpt);
    })
    .filter(Boolean);
  const fromClaude = claudeFindings
    .filter((f) => isSent(f) && isAccepted(f))
    .sort(worstFirst)
    .slice(0, MAX_CLAUDE_FINDINGS)
    .map((f) => sentFinding(parts, "claude", f.path, f.line, f.category, f.severity, null, f.quote))
    .filter(Boolean);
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

module.exports = { buildPayload, fitPayload, payloadBytes, sendId };
