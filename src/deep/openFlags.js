// ABOUTME: The flags the deep scan opens files with: a link is never followed, and a named pipe or device opens without waiting.
// ABOUTME: Where the system has no such flag it is 0, and the opened file's type is checked instead.
"use strict";

const fs = require("fs");

const NO_FOLLOW = fs.constants.O_NOFOLLOW ?? 0;
const NO_BLOCK = fs.constants.O_NONBLOCK ?? 0;

module.exports = { NO_FOLLOW, NO_BLOCK };
