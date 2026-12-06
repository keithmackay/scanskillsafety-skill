"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SAFETY_CATEGORY_LABEL = void 0;
exports.SAFETY_CATEGORY_LABEL = {
    "role-override": "Instruction override / prompt injection",
    exfiltration: "Exfiltration-looking URL",
    obfuscation: "Obfuscation",
    secrets: "Hardcoded secret",
    "destructive-commands": "Destructive shell command",
    "install-script": "Runs an unscanned install script",
    persistence: "Persistence that fetches from the network",
    "suspicious-download": "Fake prerequisite / suspicious download",
    "remote-access": "Reverse shell",
    "privilege-escalation": "Gives a program root rights",
    "crypto-mining": "Cryptocurrency miner",
    "known-campaign": "Known malware campaign",
    concealment: "Instructions hidden from the user",
    "github-tos-block": "Blocked by GitHub",
    "malicious-package": "Published package reported as malicious",
    "known-vulnerability": "Known vulnerability in the published package",
    "package-source": "Package from outside the official registry",
};
