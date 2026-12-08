# Security policy

The coordinator listens on loopback. Store wallet keys, provider tokens, the solver allowlist and job state outside the checkout. Keep the operator credential separate from the hosted buyer code. Share the buyer code only with people authorized to fund jobs and view workspace history. The judge workspace sponsors extraction on X Layer testnet and issues a ticket for each result. Use public test documents because an awarded external provider receives the source text. [Hosted workspace boundary](docs/architecture.md#hosted-workspace-boundary)

Report suspected vulnerabilities privately to the repository maintainer. Include the affected version, impact and enough detail to reproduce the issue in a test environment. Remove secrets and personal data from the report. [Repository owner](https://github.com/captainbishop)

Verification includes local tests, TapeOut integration checks on an X Layer fork, and a settled testnet job with two extractor bids. An independent audit is pending. [Testnet evidence](README.md#verified-testnet-runs)
