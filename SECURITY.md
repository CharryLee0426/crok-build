# Security Policy

Crok is a personal fork of [xai-org/grok-build](https://github.com/xai-org/grok-build).

- **Vulnerabilities in upstream Grok Build code** (anything that also exists in
  the official `grok`): report them to the upstream project through its
  HackerOne program, https://hackerone.com/x.
- **Vulnerabilities in this fork's own changes**: report them privately to the
  fork's maintainer through
  [GitHub private vulnerability reporting](https://github.com/CharryLee0426/crok-build/security).

What is this fork's own:

- the crok rebrand and the OpenRouter, OpenAI Codex, Anthropic, DeepSeek, Meta
  Model API and GLM Coding Plan providers;
- Crok Desktop, and the iOS and Android apps;
- remote control: the relay (`relay/`, its Convex functions and web app), the
  link a `crok` keeps to it, and device sign-in;
- updates and releases: `crok upgrade`, **Check for Updates…**, the signed
  release manifest and its keys, and the release workflow (`release/`,
  `.github/`);
- the `browser`, `computer` and `phone` tools;
- the trace viewers, the Agent Observability reporting (`observability/`) and
  the evals (`evals/`).

Do not open public GitHub issues for security reports.
