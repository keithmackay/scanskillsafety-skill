"use strict";
// ABOUTME: Tests finishing a deep run: a send to a site that cannot be reached, or one refused, leaves the exit code the scan's own; an
// ABOUTME: agent's run saves the payload and prints its id; a run with nothing offered prints the report alone.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { finishDeepRun } = require("../../src/deep/finishDeep");
const { exitCodeFor } = require("../../src/scanTarget");
const { makeTree, fakeFetch } = require("../helpers");

const SHA = "c".repeat(40);
const payload = { repository: "https://github.com/o/r", commit: SHA, toolVersion: "1.5.0", scannerVersion: "v", findings: [{ kind: "scanner", file: "hooks/run.sh", line: 1, category: "remote-access", severity: "critical", detail: "Opens a reverse shell", excerpt: "bash -i" }] };
const redRun = () => ({
  target: makeTree({ "SKILL.md": "hi" }), rating: "red", scannedFiles: ["hooks/run.sh"], notices: [], errors: [], nonGoals: [],
  findings: [{ severity: "critical", category: "remote-access", source: "scanner", file: "hooks/run.sh", line: 1, detail: "Opens a reverse shell", excerpt: "bash -i" }],
  deep: { read: true, commit: SHA, changed: false, changesChecked: true, note: null, leftOut: [], fetchedSeparately: [], route: null, installTime: [], testFindings: [], launchedTests: [], site: { status: "listed", listings: [], more: 0, deepResultsAccepted: true }, packages: { status: "off" }, claude: { status: "off" }, send: { payload } },
});
const quiet = { print: () => {}, write: () => {} };

test("a send to a site that cannot be reached, or that refuses it, leaves the exit code the scan's", async () => {
  const saved = process.env.FINDSAFESKILLS_URL;
  delete process.env.FINDSAFESKILLS_URL;
  try {
    const expected = exitCodeFor(redRun());
    for (const answer of [new Error("connect ECONNREFUSED 127.0.0.1:9"), { status: 429, body: { error: "Too many requests" } }]) {
      const fetchImpl = fakeFetch({ "https://findsafeskills.com/api/deep-results": answer });
      const code = await finishDeepRun(redRun(), { json: false, interactive: true, ask: async () => "y", fetchImpl, ...quiet });
      assert.equal(code, expected);
      assert.deepEqual(fetchImpl.calls, ["https://findsafeskills.com/api/deep-results"]);
    }
    assert.equal(expected, 2);
  } finally {
    if (saved === undefined) delete process.env.FINDSAFESKILLS_URL;
    else process.env.FINDSAFESKILLS_URL = saved;
  }
});

test("an agent's run saves the payload, prints its send id with the report, sends nothing, and exits with the scan's code", { skip: process.platform === "win32" && "POSIX modes" }, async () => {
  const printed = [];
  const fetchImpl = fakeFetch({});
  const code = await finishDeepRun(redRun(), {
    json: true, interactive: false, fetchImpl, print: (t) => printed.push(t), write: () => assert.fail("wrote"), saveOptions: { dir: path.join(makeTree({}), "scanskillsafety-send") },
  });
  assert.equal(code, 2);
  assert.match(JSON.parse(printed[0]).deep.send.id, /^[0-9a-f]{64}$/);
  assert.deepEqual(fetchImpl.calls, []);
});

test("a run with nothing offered, or one where nothing fits, prints the report and offers nothing", async () => {
  for (const send of [undefined, { id: null, reason: "not even one finding fits within the 256 KB findsafeskills takes", payload: null }]) {
    const run = redRun();
    if (send) run.deep.send = send;
    else delete run.deep.send;
    const code = await finishDeepRun(run, { json: false, interactive: true, ask: async () => assert.fail("asked"), fetchImpl: fakeFetch({}), ...quiet });
    assert.equal(code, 2);
  }
});

test("an offer that throws never changes the exit code or loses the report: an agent's deep.send says why, a terminal prints it", async () => {
  const throwing = { get dir() { throw new Error("no folder\u001b[2J"); } };
  const printed = [];
  const agentCode = await finishDeepRun(redRun(), { json: true, interactive: false, print: (t) => printed.push(t), write: () => {}, saveOptions: throwing });
  assert.equal(agentCode, 2);
  assert.deepEqual(JSON.parse(printed[0]).deep.send, { id: null, reason: "could not offer to send them (no folder?[2J)", payload: null });
  const written = [];
  const terminalCode = await finishDeepRun(redRun(), { json: false, interactive: true, ask: async () => { throw new Error("input closed"); }, fetchImpl: fakeFetch({}), print: (t) => printed.push(t), write: (t) => written.push(t) });
  assert.equal(terminalCode, 2);
  assert.equal(printed.length, 2);
  assert.ok(written.includes("Not sent: could not offer to send them (input closed)"));
});
