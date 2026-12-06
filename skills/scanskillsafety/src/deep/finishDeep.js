// ABOUTME: Finishes a deep run: for an agent, saves any findings it can send and prints the report with their send id; in a terminal,
// ABOUTME: prints the report and then offers to send. Either way the exit code is the scan's alone, whatever the offer does.
"use strict";

const { formatDeep } = require("./formatDeep");
const { offerToSend } = require("./send");
const { exitCodeFor } = require("../scanTarget");
const { printable, printableStrings } = require("../printable");

// The offer, with anything it throws made into the reason nothing was offered; the scan's result and exit code never depend on it.
async function offerSafely(result, options) {
  try {
    await offerToSend(result, options);
  } catch (err) {
    const reason = `could not offer to send them (${printable(err.message)})`;
    if (options.interactive) options.write(`Not sent: ${reason}`);
    else result.deep.send = { id: null, reason, payload: null };
  }
}

async function finishDeepRun(result, { json, interactive, ask, print, write, fetchImpl, saveOptions }) {
  const offered = Boolean(result.deep.send?.payload);
  if (offered && !interactive) await offerSafely(result, { interactive: false, saveOptions });
  print(json ? JSON.stringify(printableStrings(result), null, 2) : formatDeep(result));
  if (offered && interactive) await offerSafely(result, { interactive: true, ask, write, fetchImpl });
  return exitCodeFor(result);
}

module.exports = { finishDeepRun };
