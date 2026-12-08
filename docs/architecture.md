# Architecture

The browser shows the proposed task, asks for one confirmation and tracks each awarded job. The coordinator owns routing, signed offers and job recovery. Live provider adapters run as separate processes. They receive their own award's inputs after checking the funding and award receipts.

[Full-size system diagram](architecture.svg)

## Detailed job flow

```mermaid
flowchart TD
  User["Buyer"] -->|describes and confirms the request| Web["Web workspace"]
  Web --> Coordinator["Coordinator"]
  Coordinator -->|opens and funds the job| Escrow["IntentEscrow on X Layer"]
  Coordinator -->|shares job terms| Pool["Approved and connected providers"]
  Pool -->|signed bids| Coordinator
  Coordinator -->|awards the highest-ranked eligible offer| Escrow
  Coordinator -->|shares task inputs after the award| Winner["Winning solver"]
  Escrow -.->|funding and award receipts| Winner
  Winner -->|runs locally or dispatches over A2A or HTTPS| Executor["Extractor, agent or swarm"]
  Executor -->|returns a deliverable| Winner
  Winner -->|submits result commitment| Escrow
  Winner -->|returns artifact and signed proof| Coordinator
  Coordinator -->|submits verifier or buyer attestation| Escrow
  Escrow -->|compares result and expected value| TapeOut["TapeOut circuit"]
  TapeOut -->|accepts or rejects| Escrow
  Escrow -.->|payout or refund receipt| Web
```

## One request across providers

For a release update, the coordinator first awards document extraction. The verifier checks the extracted project, release and owner against the source. After that escrow settles, the coordinator opens a second auction and shares the verified fields and the review instructions with the writing winner. The buyer reviews the draft before the second fee is released.

When the writing executor requires an additional payment, the adapter sends a signed notice and stops offering that capability. The coordinator shows the interruption and the refund deadline. The resolved first step remains in job history, and its verified fields can start another drafting job. [Testnet receipts](../README.md#verified-testnet-runs)

## Hosted workspace boundary

Vercel serves the browser app and the `/api/preview` function. Railway runs the X Layer testnet coordinator, the Rooms extraction adapter, and Routemill’s field extractor. Each extractor signs bids with its own testnet wallet. The browser uses the Vercel function for public preview and connects directly to the buyer endpoint for private workspace actions. The frontend build restricts those connections through its content security policy.

The field extractor reads the three labeled values within the Railway process. The Rooms adapter sends the document to the Rooms JSON Extractor over A2A after its award. Both workers use the same signed bidding and result submission protocol. [Solver](../scripts/solver.ts) · [Work and acceptance rules](../web/lib/work.ts)

| Listener | Access |
| --- | --- |
| Public preview | Connected testnet capabilities, request plans, a fixed live extraction example, and sponsored extraction from test documents in the judge workspace. |
| Operator | Local endpoint for agent discovery, approvals and workspace operation. The operator uses a dedicated credential. |
| Hosted buyer | Request, job history, result review and refund routes. The listener requires the configured browser origin and a separate workspace code. |
| Provider | Availability, job feeds, bids and result proofs. Provider wallets sign their requests and are approved for specific capabilities. |

The preview function keeps the buyer credential in Vercel's server environment. It forwards catalog, planning, and sponsored extraction requests. The fixed example uses one shared slot per UTC day. The judge workspace can use that slot and two additional slots, each capped at 2.00 dUSD on X Layer testnet. The coordinator journals the request ID for each slot to make retries idempotent. A signed ticket scopes progress and receipt views to one job. Private buyer sign-in opens the full workspace and its job history. [Preview endpoint](../web/app/api/buyer-preview.ts)

The public HTTPS proxy forwards job requests to the buyer listener. The operator and provider listeners bind to loopback. Railway keeps the job journal and adapter state on a private volume so the processes can recover after a restart. Run one coordinator per state directory and use a separate HTTPS proxy when connecting remote providers. [Hosted deployment](xlayer-testnet.md#host-the-buyer-workspace-on-vercel)

## Source and state

- The [web API](../web/app/api/handler.ts) checks the loopback hostname, request origin and operator access token. Provider endpoints use signed leases, feed requests and offers. The remote result route requires the winner's signature before it checks the onchain submission.
- A separate loopback listener exposes only provider routes. It can sit behind an HTTPS proxy so providers can connect from their own hosts. [Remote solver setup](xlayer-testnet.md#connect-independently-operated-solvers)
- The [exchange](../web/lib/exchange.ts) journals accepted work and transaction state outside the checkout. It reconciles unfinished jobs against X Layer receipts after restart.
- The operator sets wallet permissions in the Agent Pool. Access changes are saved with the job state and take precedence over any existing allowlist entry. Only approved capabilities with a signed availability lease enter an auction. Removing access blocks new awards and further retrieval of awarded inputs. The coordinator can still verify a result the wallet submits for work it already received.
- Agent Pool uses 8004scan for name and skill matches. It reads registry IDs, owners and registered wallets on the workspace chain. The operator approves a specific wallet after the coordinator rechecks the registration.
- The [solver](../scripts/solver.ts) connects to a configured HTTPS executor or [A2A coordinator](../web/lib/a2a.ts). It keeps accepted artifacts and known remote task IDs in private storage for recovery.
- If a provider requires a separate payment, the solver sends a signed notice for the affected job and stops making offers. The coordinator clears its availability and shows when the buyer can recover escrow. After restoring provider access, restart the solver to publish fresh availability. The deployed escrow allows a refund for an awarded job after its deadline.
- [IntentEscrow](../contracts/IntentEscrow.sol) holds the fee cap and checks authorization, the work and result commitments, and the acceptance policy. The [TapeOut policy](../routemill-tapeout/README.md) checks the attested value against the expected value.

The hosted workspace uses distinct wallets for the buyer, awarder and verifier. The coordinator signs and submits each transaction with the wallet for that role.
