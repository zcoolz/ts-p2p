/**
 * Default configuration values for connecting to Teranode P2P networks.
 *
 * Ported from the Go reference client:
 * https://github.com/bsv-blockchain/go-teranode-p2p-client
 *
 * config.go — bootstrap peers, connection limits
 * topics.go — topic name construction, network constants
 */

// ---------------------------------------------------------------------------
// Networks
// ---------------------------------------------------------------------------

/** Short config names accepted by the library. */
export type Network = 'main' | 'test' | 'stn'

/** Topic-level network labels (used inside topic strings). */
export const NetworkMainnet  = 'mainnet'
export const NetworkTestnet  = 'testnet'
export const NetworkSTN      = 'stn'
export const NetworkTeratestnet = 'teratestnet'

const networkToTopic: Record<string, string> = {
  main:               NetworkMainnet,
  [NetworkMainnet]:   NetworkMainnet,
  test:               NetworkTestnet,
  [NetworkTestnet]:   NetworkTestnet,
  [NetworkSTN]:       NetworkSTN,
  teratest:           NetworkTeratestnet,
  [NetworkTeratestnet]: NetworkTeratestnet,
}

/** Map a config-level network name to the label used in topic strings. */
export function resolveNetwork(network: string): string {
  return networkToTopic[network] ?? network
}

// ---------------------------------------------------------------------------
// Bootstrap peers (DNS-based, matches Go client config.go)
// ---------------------------------------------------------------------------

/**
 * Default bootstrap peers per network.
 *
 * The canonical source is the `/dnsaddr/` record (TXT lookup on
 * `_dnsaddr.<host>` returns multiaddrs).  Because not all libp2p
 * transports resolve dnsaddr on every platform, the resolved
 * `/dns4/` multiaddrs are included as well.
 */
export const defaultBootstrapPeers: Record<string, string[]> = {
  main: [
    // Canonical dnsaddr entry (resolves via TXT records)
    '/dnsaddr/mainnet.bootstrap.teranode.bsvb.tech',
    // Resolved multiaddrs (from TXT: _dnsaddr.mainnet.bootstrap.teranode.bsvb.tech)
    '/dns4/teranode-eks-mainnet-us-1-p2p.bsvb.tech/tcp/9905/p2p/12D3KooWH5JVqGdaw7JEizmysCfRRcPGTFfvRJF7Hkure7oQWYnb',
    '/dns4/teranode-eks-mainnet-eu-1-p2p.bsvb.tech/tcp/9905/p2p/12D3KooW9z2JRV37TqsmU8sDQcSQDZGSgtPpvWUmVegYxYvXfW9H',
  ],
  test: ['/dnsaddr/testnet.bootstrap.teranode.bsvb.tech'],
  stn:  ['/dnsaddr/teratestnet.bootstrap.teranode.bsvb.tech'],
}

/** Return bootstrap peers for a network, falling back to mainnet. */
export function getDefaultBootstrapPeers(network: Network = 'main'): string[] {
  return defaultBootstrapPeers[network] ?? defaultBootstrapPeers.main
}

// ---------------------------------------------------------------------------
// Topics (matches Go client topics.go)
// ---------------------------------------------------------------------------

/** Protocol prefix for Teranode P2P topics. */
export const protocolPrefix = 'teranode/bitcoin/1.0.0'

/** Canonical topic type constants. */
export const TopicBlock      = 'block'
export const TopicSubtree    = 'subtree'
export const TopicRejectedTx = 'rejected-tx'
export const TopicNodeStatus = 'node_status'

/**
 * Construct a full topic name.
 *
 * @example
 *   topicName('main', 'block')
 *   // => 'teranode/bitcoin/1.0.0/mainnet-block'
 */
export function topicName(network: string, topic: string): string {
  const resolved = resolveNetwork(network)
  return `${protocolPrefix}/${resolved}-${topic}`
}

/** Return all canonical topic names for a given network. */
export function allTopics(network: Network = 'main'): string[] {
  return [
    topicName(network, TopicBlock),
    topicName(network, TopicSubtree),
    topicName(network, TopicRejectedTx),
    topicName(network, TopicNodeStatus),
  ]
}

// ---------------------------------------------------------------------------
// Connection defaults (matches Go client config.go SetDefaults)
// ---------------------------------------------------------------------------

export const defaultConnectionConfig = {
  maxConnections: 35,
  minConnections: 25,
  connectionGracePeriod: 20_000,   // 20 seconds (ms)
  peerCacheTTL:          86_400_000, // 24 hours (ms)
  dhtMode:               'off' as const,
  listenAddress:         '/ip4/127.0.0.1/tcp/9901',
  staticPeerReconnect:   30_000,   // 30 seconds (ms)
}
