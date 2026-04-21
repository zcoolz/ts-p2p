# @bsv/teranode-listener

Subscribe to Teranode's P2P gossip network from JavaScript/TypeScript. Receive block announcements, transaction batches, rejected transactions, and miner status updates directly from the miner mesh — the same network miners use to coordinate.

Think of Teranode's gossip network as mycelium — underground threads connecting every miner in the forest. This package is the tap root that lets any JavaScript app drink from it.

## Install

```bash
npm install @bsv/teranode-listener
```

**Requires Node.js v22+.** Older versions have a race condition in libp2p gossipsub that causes silent connection failures.

## Quick Start

```typescript
import { TeranodeListener, topicName } from '@bsv/teranode-listener'

const listener = new TeranodeListener({
  [topicName('main', 'block')]: (data, topic, from) => {
    console.log(`Block: ${data.length} bytes from ${from}`)
  },
  [topicName('main', 'node_status')]: (data, topic, from) => {
    console.log(`Status update from ${from}`)
  }
})

// Connects automatically. Peers appear within ~10 seconds.
```

No bootstrap peers to find. No pre-shared keys. No topic strings to guess. It just works.

## Decoded Messages

Raw bytes are fine for transport — but applications want typed objects. Enable `decodeMessages` to get them:

```typescript
import { TeranodeListener, topicName, type DecodedMessage } from '@bsv/teranode-listener'

const listener = new TeranodeListener({
  [topicName('main', 'node_status')]: (msg: DecodedMessage, topic, from) => {
    console.log(`${msg.sender}: height ${msg.payload.best_height}, miner: ${msg.payload.miner_name}`)
  },
  [topicName('main', 'subtree')]: (msg: DecodedMessage, topic, from) => {
    console.log(`Tx batch from ${msg.sender}: ${msg.payload.Hash}`)
  }
}, {
  decodeMessages: true
})
```

With `decodeMessages: true`:
- Messages are automatically unwrapped from the two-layer JSON wire format
- Callbacks receive `DecodedMessage` objects with `sender` (node name) and typed `payload`
- Non-application messages (libp2p discovery probes) are silently filtered
- TypeScript gives you autocomplete on every field

With `decodeMessages: false` (default):
- Callbacks receive raw `Uint8Array` — backward compatible with existing code

## Topics

Four topics, matching the [Go reference client](https://github.com/bsv-blockchain/go-teranode-p2p-client):

| Topic | What it carries |
|-------|----------------|
| `block` | Block announcements from miners |
| `subtree` | Transaction batch hashes (mempool flow) |
| `rejected-tx` | Why a transaction was rejected |
| `node_status` | Miner status: height, version, uptime, state |

Use `topicName(network, topic)` to build canonical topic strings:

```typescript
import { topicName } from '@bsv/teranode-listener'

topicName('main', 'block')       // 'teranode/bitcoin/1.0.0/mainnet-block'
topicName('main', 'node_status') // 'teranode/bitcoin/1.0.0/mainnet-node_status'
topicName('test', 'block')       // 'teranode/bitcoin/1.0.0/testnet-block'
topicName('stn', 'subtree')      // 'teranode/bitcoin/1.0.0/stn-subtree'
```

## Message Types

When using `decodeMessages: true`, payloads are typed per topic.

> **Note:** `block`, `subtree`, and `rejected-tx` use PascalCase keys (Go default marshaling). `node_status` uses snake_case keys (explicit Go json tags). The TypeScript interfaces match the wire format exactly.

### BlockMessage

```typescript
interface BlockMessage {
  PeerID: string        // libp2p peer ID
  ClientName: string    // e.g. "TAAL-mainnet-1"
  DataHubURL: string    // URL to fetch full block data
  Hash: string          // Block hash (hex)
  Height: number        // Block height
  Header: string        // 80-byte block header (hex, 160 chars)
  Coinbase: string      // Coinbase transaction data
}
```

### SubtreeMessage

```typescript
interface SubtreeMessage {
  PeerID: string
  ClientName: string
  DataHubURL: string
  Hash: string          // Merkle root of the transaction batch
}
```

### RejectedTxMessage

```typescript
interface RejectedTxMessage {
  PeerID: string
  ClientName: string
  TxID: string          // Rejected transaction ID (hex)
  Reason: string        // e.g. "insufficient fee"
}
```

### NodeStatusMessage

```typescript
interface NodeStatusMessage {
  peer_id: string
  client_name: string
  type: string                  // "node_status"
  base_url: string
  propagation_url?: string
  version: string
  commit_hash: string
  best_block_hash: string
  best_height: number
  tx_count?: number
  subtree_count?: number
  fsm_state: string             // "RUNNING", "CATCHINGBLOCKS", etc.
  start_time: number            // Unix epoch
  uptime: number                // Seconds (float)
  miner_name: string            // e.g. "/GorillaPool.com"
  listen_mode: string           // "full" or "listen_only"
  chain_work: string
  connected_peers_count?: number
  storage?: string
}
```

### Standalone Decoding

You can also decode messages outside the listener:

```typescript
import { decodeMessage, tryDecodeMessage, type BlockMessage } from '@bsv/teranode-listener'

// Throws on invalid input
const msg = decodeMessage<BlockMessage>(rawBytes)
console.log(msg.sender, msg.payload.Height)

// Returns null on invalid input (safe for high-volume streams)
const maybe = tryDecodeMessage(rawBytes)
if (maybe) console.log(maybe.payload)
```

## Wire Format

Messages arrive on GossipSub in a two-layer JSON format defined by [go-p2p-message-bus](https://github.com/bsv-blockchain/go-p2p-message-bus):

**Layer 1 — Envelope:**
```json
{ "name": "GorillaPool-mainnet-1", "data": "eyJwZWVyX2lkIj..." }
```

**Layer 2 — Payload (base64-decoded):**
```json
{ "peer_id": "12D3KooW...", "best_height": 945826, "miner_name": "/GorillaPool.com" }
```

The `decodeMessage()` function handles both layers automatically. Non-JSON messages on the wire (libp2p peer discovery probes) return `null` from `tryDecodeMessage()`.

## Auto-Reconnect

The listener includes a peer health monitor that runs every 15 seconds. If all peers drop and stay at zero for 60 seconds, the listener automatically tears down the libp2p node and rebuilds from scratch — new peer ID, fresh bootstrap, clean connection state.

This handles the real-world scenario where DNS-resolved bootstrap peers rotate IPs or Teranode nodes restart. No manual intervention needed.

```typescript
// Check reconnect stats
console.log('Reconnects:', listener.getReconnectCount())
console.log('Peers:', listener.getConnectedPeerCount())
```

## Configuration

All configuration is optional. Defaults match the [Go reference client](https://github.com/bsv-blockchain/go-teranode-p2p-client):

```typescript
const listener = new TeranodeListener(callbacks, {
  network: 'main',           // 'main' | 'test' | 'stn'
  decodeMessages: true,       // Auto-decode messages (default: false)
  bootstrapPeers: [...],      // Override bootstrap multiaddrs
  staticPeers: [...],         // Additional persistent peers
  listenAddresses: [...],     // Default: ['/ip4/127.0.0.1/tcp/9901']
  sharedKey: '...',           // Hex PSK (only for private networks)
  dhtProtocolID: '/teranode', // DHT protocol prefix
})
```

### Defaults

| Setting | Value | Source |
|---------|-------|--------|
| Bootstrap peers | DNS-based (`/dnsaddr/mainnet.bootstrap.teranode.bsvb.tech`) | [config.go](https://github.com/bsv-blockchain/go-teranode-p2p-client/blob/main/config.go) |
| Max connections | 35 | config.go |
| Listen address | `/ip4/127.0.0.1/tcp/9901` | config.go |
| PSK | None (public network) | config.go |
| Topics | 4 canonical topics | [topics.go](https://github.com/bsv-blockchain/go-teranode-p2p-client/blob/main/topics.go) |
| Peer health check | Every 15s, reconnect after 60s at 0 peers | — |

## API Reference

### TeranodeListener

```typescript
class TeranodeListener {
  constructor(callbacks: TopicCallbacks, config?: TeranodeListenerConfig)
  start(): Promise<void>             // Auto-called by constructor
  stop(): Promise<void>              // Graceful shutdown
  restart(): Promise<void>           // Full reconnect (new peer ID)
  addTopicCallback(topic, cb): void  // Subscribe to a new topic
  removeTopicCallback(topic): void   // Unsubscribe
  getNode(): Libp2p | null           // Access underlying libp2p node
  getConnectedPeerCount(): number    // Current peer count
  getReconnectCount(): number        // Times auto-reconnected
}
```

### Exported Helpers

```typescript
// Topic construction
topicName(network: string, topic: string): string
allTopics(network?: Network): string[]

// Defaults
getDefaultBootstrapPeers(network?: Network): string[]
defaultConnectionConfig: { maxConnections, listenAddress, ... }

// Message decoding
decodeMessage<T>(data: Uint8Array): DecodedMessage<T>    // Throws on failure
tryDecodeMessage<T>(data: Uint8Array): DecodedMessage<T> | null  // Returns null on failure

// Topic constants
TopicBlock, TopicSubtree, TopicRejectedTx, TopicNodeStatus
```

## Networks

| Network | Config name | Bootstrap |
|---------|-------------|-----------|
| Mainnet | `'main'` | `mainnet.bootstrap.teranode.bsvb.tech` |
| Testnet | `'test'` | `testnet.bootstrap.teranode.bsvb.tech` |
| STN | `'stn'` | `teratestnet.bootstrap.teranode.bsvb.tech` |

## Project Structure

```
ts-p2p/
├── src/
│   ├── index.ts          # TeranodeListener class, libp2p setup
│   ├── defaults.ts       # Bootstrap peers, topics, connection config
│   └── messages.ts       # Message types, two-layer JSON decoder
├── dist/                 # Compiled output
├── package.json
├── tsconfig.json
└── README.md
```

## Development

```bash
git clone https://github.com/bsv-blockchain/ts-p2p.git
cd ts-p2p
npm install
npm run build
```

## Contributing

See [CONTRIBUTING](./CONTRIBUTING.md) or open an issue at [github.com/bsv-blockchain/ts-p2p](https://github.com/bsv-blockchain/ts-p2p/issues).

## License

MIT — see [LICENSE](./LICENSE).
