# Security policy

The coordinator listens on loopback. Store wallet keys, provider tokens, the solver allowlist and job state outside the checkout. Keep the operator credential separate from the hosted buyer code. Share the buyer code only with people authorized to fund jobs and view workspace history. Public reviewer access runs a fixed example on X Layer testnet. [Hosted workspace boundary](docs/architecture.md#hosted-workspace-boundary)

Report suspected vulnerabilities privately to the repository maintainer. Include the affected version, impact and enough detail to reproduce the issue in a test environment. Remove secrets and personal data from the report. [Repository owner](https://github.com/captainbishop)

The repository includes local and fork-based verification. An independent audit and an end-to-end run with two live swarms have yet to be verified.
