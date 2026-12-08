# Contributing

Use Node.js 22.18 or newer and npm. Install the root tooling and the web dependencies, then run the contract and workspace checks.

```powershell
npm ci
npm --prefix web ci
npm run compile
npm run check
npm --prefix web run check
npm test
```

Use `npm run test:workspace` and open the printed loopback URL to try the request, auction, and receipt screens with the bundled Anvil test workers. For live routing, see the chain and provider setup. [Local setup](README.md#run-the-web-app) · [X Layer testnet](docs/xlayer-testnet.md)

Keep changes focused. Put Solidity in `contracts/`, HTTP and UI code in `web/app/`, shared application logic in `web/lib/`, and provider tooling in `scripts/`. Include the commands and outcomes you verified when opening a pull request.

Keep credentials, allowlists, working notes and exported evidence outside the checkout. For an ordinary bug, describe the expected behavior, the actual behavior and the steps that reach it. Send security reports privately. [Security policy](SECURITY.md)
