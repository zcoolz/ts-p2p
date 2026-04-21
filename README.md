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
│   └── defaults.ts       # Bootstrap peers, topics, connection config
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
