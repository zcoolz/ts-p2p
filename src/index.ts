import { createLibp2p, type Libp2p } from 'libp2p';
import { tcp } from '@libp2p/tcp';
import { noise } from '@chainsafe/libp2p-noise';
import { yamux } from '@chainsafe/libp2p-yamux';
import { bootstrap } from '@libp2p/bootstrap';
import { kadDHT } from '@libp2p/kad-dht';
import { gossipsub, type GossipSub } from '@chainsafe/libp2p-gossipsub';
import { preSharedKey } from '@libp2p/pnet';
import { pubsubPeerDiscovery } from '@libp2p/pubsub-peer-discovery';
import { identify } from '@libp2p/identify';
import { ping } from '@libp2p/ping';
import { multiaddr } from '@multiformats/multiaddr';
import { generateKeyPair } from '@libp2p/crypto/keys';
import type { PrivateKey } from '@libp2p/interface';
import {
  type Network,
  getDefaultBootstrapPeers,
  allTopics,
  defaultConnectionConfig,
} from './defaults.js';

// Re-export defaults and message types so consumers get everything from one import.
export * from './defaults.js';
export * from './messages.js';

import { decodeMessage, tryDecodeMessage, type DecodedMessage, type TeranodeMessage } from './messages.js';

// Type definitions
type MessageCallback = (data: Uint8Array, topic: Topic, from: string) => void;

/**
 * Callback that receives a decoded message instead of raw bytes.
 * Used when `decodeMessages: true` is set in the listener config.
 */
type DecodedMessageCallback = (message: DecodedMessage, topic: Topic, from: string) => void;

/**
 * Topic type for Teranode P2P messages.
 *
 * Accepts the canonical format from the Go reference client
 * (e.g. 'teranode/bitcoin/1.0.0/mainnet-block') as well as the
 * legacy short format (e.g. 'bitcoin/mainnet-block') for
 * backwards compatibility.
 */
export type Topic = string

type TopicCallbacks = Record<string, MessageCallback | DecodedMessageCallback>;

interface SubscriberConfig {
  network?: Network;          // 'main' | 'test' | 'stn' — default 'main'
  bootstrapPeers?: string[];  // Override bootstrap peer multiaddrs
  staticPeers?: string[];     // Additional static peer multiaddrs
  sharedKey?: string;         // Hex PSK — omit for public networks
  dhtProtocolID?: string;     // DHT protocol prefix, default '/teranode'
  topics?: string[];          // Override topics to subscribe to
  listenAddresses?: string[]; // Listening addresses
  usePrivateDHT?: boolean;    // Whether to use private DHT
}

interface TeranodeListenerConfig extends Omit<SubscriberConfig, 'topics'> {
  /**
   * When true, messages are automatically decoded from the two-layer
   * JSON wire format (envelope + base64 payload) before being passed
   * to callbacks. Callbacks receive DecodedMessage objects instead of
   * raw Uint8Array.
   *
   * When false (default), callbacks receive raw Uint8Array for
   * backward compatibility.
   */
  decodeMessages?: boolean;
}

/**
 * TeranodeListener provides a callback-based API for subscribing to Teranode P2P topics.
 * Each topic can have its own callback function for handling messages.
 */
export class TeranodeListener {
  private node: Libp2p | null = null;
  private topicCallbacks: TopicCallbacks;
  private config: TeranodeListenerConfig;
  private decodeMessages: boolean;
  private reconnectionInterval?: NodeJS.Timeout;
  private peerHealthInterval?: NodeJS.Timeout;
  private zeroPeerStreak: number = 0;
  private reconnectCount: number = 0;
  private reconnecting: boolean = false;
  private sigintRegistered: boolean = false;

  /**
   * Creates a new TeranodeListener instance.
   * @param topicCallbacks - Object mapping topic names to callback functions
   * @param config - Optional configuration (uses Teranode mainnet defaults)
   */
  constructor(topicCallbacks: TopicCallbacks, config: TeranodeListenerConfig = {}) {
    this.topicCallbacks = topicCallbacks;
    this.config = config;
    this.decodeMessages = config.decodeMessages ?? false;

    // Start the listener automatically
    this.start().catch(console.error);
  }

  /**
   * Start the P2P listener and subscribe to topics
   */
  async start(): Promise<void> {
    if (this.node) {
      console.warn('TeranodeListener is already started');
      return;
    }

    const topics = Object.keys(this.topicCallbacks) as Topic[];
    const fullConfig: SubscriberConfig = {
      ...this.config,
      topics
    };

    // Resolve network and apply defaults from the Go reference client
    const network: Network = fullConfig.network ?? 'main';
    const {
      bootstrapPeers = getDefaultBootstrapPeers(network),
      staticPeers = [],
      sharedKey,
      dhtProtocolID = '/teranode',
      listenAddresses = [defaultConnectionConfig.listenAddress],
    } = fullConfig;

    // PSK is optional — only used for private networks.
    // Public Teranode networks (mainnet/testnet/stn) do not require a PSK.
    let connectionProtector;
    if (sharedKey) {
      const pskText = `/key/swarm/psk/1.0.0/\n/base16/\n${sharedKey}`;
      const psk = new TextEncoder().encode(pskText);
      connectionProtector = preSharedKey({ psk });
    }

    const privateKey: PrivateKey = await generateKeyPair('Ed25519');

    this.node = await createLibp2p({
      privateKey,
      addresses: {
        listen: listenAddresses,
      },
      transports: [tcp()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      ...(connectionProtector ? { connectionProtector } : {}),
      connectionManager: {
        maxConnections: defaultConnectionConfig.maxConnections,
      },
      peerDiscovery: [
        bootstrap({ list: bootstrapPeers }),
        pubsubPeerDiscovery({
          topics,
          interval: 5000,
        }),
      ],
      services: {
        dht: kadDHT({
          protocol: `${dhtProtocolID}/kad/1.0.0`,
          clientMode: false,
          validators: {},
          selectors: {},
        }),
        pubsub: gossipsub({
          allowPublishToZeroTopicPeers: true,
          emitSelf: false,
          fallbackToFloodsub: true,
          floodPublish: true,
          doPX: true,
        }),
        identify: identify(),
        ping: ping(),
      },
    });

    await this.node.start();
    console.log('TeranodeListener started with Peer ID:', this.node.peerId.toString());

    // Set up event listeners
    this.setupEventListeners();

    // Subscribe to topics with callbacks
    this.setupTopicSubscriptions();

    // Connect to static peers if provided
    if (staticPeers.length > 0) {
      await this.connectToStaticPeers(staticPeers);
      this.reconnectionInterval = this.startStaticPeerMonitoring(staticPeers);
    }

    // Start peer health monitor (auto-reconnect on sustained peer loss)
    this.startPeerHealthMonitor();

    // Handle graceful shutdown (register once, not on every restart)
    if (!this.sigintRegistered) {
      process.on('SIGINT', () => this.stop());
      this.sigintRegistered = true;
    }
  }

  /**
   * Stop the P2P listener
   */
  async stop(): Promise<void> {
    if (!this.node) {
      return;
    }

    console.log('Stopping TeranodeListener...');

    if (this.peerHealthInterval) {
      clearInterval(this.peerHealthInterval);
      this.peerHealthInterval = undefined;
    }
    this.zeroPeerStreak = 0;

    if (this.reconnectionInterval) {
      clearInterval(this.reconnectionInterval);
    }

    await this.node.stop();
    this.node = null;
    console.log('TeranodeListener stopped');
  }

  /**
   * Restart the listener with a fresh libp2p node.
   * Called automatically when peers drop to 0 for 60+ seconds.
   */
  async restart(): Promise<void> {
    if (this.reconnecting) return;
    this.reconnecting = true;
    this.reconnectCount++;

    try {
      console.log(`TeranodeListener: reconnect attempt #${this.reconnectCount}`);
      await this.stop();
      await this.start();
      console.log(`TeranodeListener: reconnected successfully (attempt #${this.reconnectCount})`);
    } catch (err) {
      console.error('TeranodeListener: reconnect failed:', err);
    } finally {
      this.reconnecting = false;
    }
  }

  /**
   * Get the number of times the listener has auto-reconnected.
   */
  getReconnectCount(): number {
    return this.reconnectCount;
  }

  /**
   * Add a new topic callback
   */
  addTopicCallback(topic: Topic, callback: MessageCallback): void {
    this.topicCallbacks[topic] = callback;
    
    if (this.node) {
      (this.node.services.pubsub as any).subscribe(topic);
      console.log(`Subscribed to new topic: ${topic}`);
    }
  }

  /**
   * Remove a topic callback
   */
  removeTopicCallback(topic: Topic): void {
    delete this.topicCallbacks[topic];
    
    if (this.node) {
      (this.node.services.pubsub as any).unsubscribe(topic);
      console.log(`Unsubscribed from topic: ${topic}`);
    }
  }

  /**
   * Get the current libp2p node instance
   */
  getNode(): Libp2p | null {
    return this.node;
  }

  /**
   * Get connected peer count
   */
  getConnectedPeerCount(): number {
    return this.node ? this.node.getPeers().length : 0;
  }

  private setupEventListeners(): void {
    if (!this.node) return;

    this.node.addEventListener('peer:discovery', (evt: any) => {
      console.log('Peer discovered:', evt.detail.id.toString());
    });

    this.node.addEventListener('peer:connect', (evt: any) => {
      console.log('✅ Peer connected:', evt.detail.toString());
      console.log('Total connected peers:', this.node!.getPeers().length);
    });

    this.node.addEventListener('peer:disconnect', (evt: any) => {
      console.log('❌ Peer disconnected:', evt.detail.toString());
      console.log('Remaining connected peers:', this.node!.getPeers().length);
    });
  }

  private setupTopicSubscriptions(): void {
    if (!this.node) return;

    // Subscribe to topics and handle messages with callbacks
    (this.node.services.pubsub as any).addEventListener('gossipsub:message', (evt: any) => {
      const msg = evt.detail.msg;
      const topicKey = msg.topic as Topic;
      const callback = this.topicCallbacks[topicKey];

      if (callback) {
        try {
          if (this.decodeMessages) {
            // Auto-decode: unwrap two-layer JSON, pass typed object.
            // Non-JSON messages (libp2p discovery probes, control frames)
            // are silently skipped — they're protocol noise, not application data.
            const decoded = tryDecodeMessage(msg.data);
            if (decoded) {
              (callback as any)(decoded, topicKey, evt.detail.propagationSource.toString());
            }
          } else {
            // Raw mode: pass Uint8Array (backward compatible)
            callback(msg.data, topicKey, evt.detail.propagationSource.toString());
          }
        } catch (error) {
          console.error(`Error in callback for topic ${topicKey}:`, error);
        }
      } else {
        console.log(`Received message on unhandled topic "${msg.topic}"`);
      }
    });

    // Subscribe to all topics
    for (const topic of Object.keys(this.topicCallbacks) as Topic[]) {
      (this.node.services.pubsub as any).subscribe(topic);
      console.log(`Subscribed to topic: ${topic}`);
    }
  }

  private async connectToStaticPeers(staticPeers: string[]): Promise<void> {
    if (!this.node) return;

    const connectionPromises = staticPeers.map(async (peerAddr) => {
      try {
        console.log(`Attempting to connect to static peer: ${peerAddr}`);
        await this.node!.dial(multiaddr(peerAddr));
        console.log(`✅ Successfully connected to static peer: ${peerAddr}`);
      } catch (error) {
        console.error(`❌ Failed to connect to static peer ${peerAddr}:`, error);
      }
    });

    await Promise.allSettled(connectionPromises);
    console.log(`Static peer connection complete. Total connected peers: ${this.node.getPeers().length}`);
  }

  private startPeerHealthMonitor(): void {
    this.peerHealthInterval = setInterval(async () => {
      if (!this.node || this.reconnecting) return;

      const peers = this.getConnectedPeerCount();

      if (peers === 0) {
        this.zeroPeerStreak++;
        if (this.zeroPeerStreak >= 4) {
          console.log(`TeranodeListener: 0 peers for ${this.zeroPeerStreak * 15}s — restarting...`);
          this.zeroPeerStreak = 0;
          await this.restart();
        }
      } else {
        this.zeroPeerStreak = 0;
      }
    }, 15000);
  }

  private startStaticPeerMonitoring(staticPeers: string[]): NodeJS.Timeout {
    return setInterval(async () => {
      if (!this.node) return;

      const connectedPeerIds = this.node.getPeers().map(p => p.toString());
      const disconnectedStaticPeers = [];

      for (const staticPeer of staticPeers) {
        try {
          const peerIdMatch = staticPeer.match(/\/p2p\/([^/]+)$/);
          if (peerIdMatch) {
            const peerId = peerIdMatch[1];
            if (!connectedPeerIds.includes(peerId)) {
              disconnectedStaticPeers.push(staticPeer);
            }
          }
        } catch (error) {
          console.error(`Error checking static peer ${staticPeer}:`, error);
        }
      }

      if (disconnectedStaticPeers.length > 0) {
        console.log(`Reconnecting to ${disconnectedStaticPeers.length} disconnected static peers...`);
        await this.connectToStaticPeers(disconnectedStaticPeers);
      }
    }, 30000); // 30 seconds
  }
}

export async function startSubscriber(config: SubscriberConfig = {}): Promise<void> {
  const network: Network = config.network ?? 'main';
  const {
    bootstrapPeers = getDefaultBootstrapPeers(network),
    staticPeers = [],
    sharedKey,
    dhtProtocolID = '/teranode',
    topics = allTopics(network),
    listenAddresses = [defaultConnectionConfig.listenAddress],
  } = config;

  // PSK is optional — only used for private networks.
  let connectionProtector;
  if (sharedKey) {
    const pskText = `/key/swarm/psk/1.0.0/\n/base16/\n${sharedKey}`;
    const psk = new TextEncoder().encode(pskText);
    connectionProtector = preSharedKey({ psk });
  }

  const privateKey: PrivateKey = await generateKeyPair('Ed25519');

  const node = await createLibp2p({
    privateKey,
    addresses: {
      listen: listenAddresses,
    },
    transports: [tcp()],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()],
    ...(connectionProtector ? { connectionProtector } : {}),
    connectionManager: {
      maxConnections: defaultConnectionConfig.maxConnections,
    },
    peerDiscovery: [
      bootstrap({ list: bootstrapPeers }),
      pubsubPeerDiscovery({
        topics,
        interval: 5000,
      }),
    ],
    services: {
      dht: kadDHT({
        protocol: `${dhtProtocolID}/kad/1.0.0`,
        clientMode: false,
        validators: {},
        selectors: {},
      }),
      pubsub: gossipsub({
        allowPublishToZeroTopicPeers: true,
        emitSelf: false,
        fallbackToFloodsub: true,
        floodPublish: true,
        doPX: true,
      }),
      identify: identify(),
      ping: ping(),
    },
  });

  await node.start();
  console.log('Libp2p node started with Peer ID:', node.peerId.toString());

  // Event listeners for logging
  node.addEventListener('peer:discovery', (evt) => {
    console.log('Peer discovered:', evt.detail.id.toString());
    console.log('Peer multiaddrs:', evt.detail.multiaddrs.map(ma => ma.toString()));
  });

  node.addEventListener('peer:connect', (evt) => {
    console.log('✅ Peer connected:', evt.detail.toString());
    console.log('Total connected peers:', node.getPeers().length);
  });

  node.addEventListener('peer:disconnect', (evt) => {
    console.log('❌ Peer disconnected:', evt.detail.toString());
    console.log('Remaining connected peers:', node.getPeers().length);
  });

  // Subscribe to topics and handle messages
  // node.services.pubsub.addEventListener('gossipsub:message', (evt) => {
  //   const msg = evt.detail.msg;
  //   console.log(`[${msg.topic}] ${msg.data} - from: ${evt.detail.propagationSource}`);
  // });

  for (const topic of topics) {
    (node.services.pubsub as any).subscribe(topic);
    console.log(`Subscribed to topic: ${topic}`);
  }

  // Connect to static peers if provided
  let reconnectionInterval: NodeJS.Timeout | undefined;
  if (staticPeers.length > 0) {
    await connectToStaticPeers(node, staticPeers);
    reconnectionInterval = startStaticPeerMonitoring(node, staticPeers);
  }

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('Shutting down...');
    if (reconnectionInterval) clearInterval(reconnectionInterval);
    await node.stop();
    process.exit(0);
  });
}

async function connectToStaticPeers(node: Libp2p, staticPeers: string[]) {
  const connectionPromises = staticPeers.map(async (peerAddr) => {
    try {
      console.log(`Attempting to connect to static peer: ${peerAddr}`);
      await node.dial(multiaddr(peerAddr));
      console.log(`✅ Successfully connected to static peer: ${peerAddr}`);
    } catch (error) {
      console.error(`❌ Failed to connect to static peer ${peerAddr}:`, error);
    }
  });

  await Promise.allSettled(connectionPromises);
  console.log(`Static peer connection complete. Total connected peers: ${node.getPeers().length}`);
}

function startStaticPeerMonitoring(node: Libp2p, staticPeers: string[]): NodeJS.Timeout {
  return setInterval(async () => {
    const connectedPeerIds = node.getPeers().map(p => p.toString());
    const disconnectedStaticPeers: string[] = [];

    for (const staticPeer of staticPeers) {
      try {
        const peerIdMatch = staticPeer.match(/\/p2p\/([^/]+)$/);
        if (peerIdMatch) {
          const peerId = peerIdMatch[1];
          if (!connectedPeerIds.includes(peerId)) {
            disconnectedStaticPeers.push(staticPeer);
          }
        }
      } catch (error) {
        console.error(`Error checking static peer ${staticPeer}:`, error);
      }
    }

    if (disconnectedStaticPeers.length > 0) {
      console.log(`Reconnecting to ${disconnectedStaticPeers.length} disconnected static peers...`);
      await connectToStaticPeers(node, disconnectedStaticPeers);
    }
  }, 30000); // 30 seconds
}