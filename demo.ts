import { TeranodeListener, type Topic, topicName, allTopics } from './src/index.js';

// Demo: subscribe to Teranode mainnet using default configuration.
// No bootstrap peers, PSK, or topic strings needed — defaults from
// the Go reference client are applied automatically.

const listener = new TeranodeListener({
  // Use the topicName() helper to build canonical topic strings
  [topicName('main', 'block')]: (data: Uint8Array, topic: Topic, from: string) => {
    console.log(`New block from ${from}: ${data.length} bytes`);
  },
  [topicName('main', 'subtree')]: (data: Uint8Array, topic: Topic, from: string) => {
    console.log(`Subtree from ${from}: ${data.length} bytes`);
  },
  [topicName('main', 'rejected-tx')]: (data: Uint8Array, topic: Topic, from: string) => {
    console.log(`Rejected tx from ${from}: ${data.length} bytes`);
  },
  [topicName('main', 'node_status')]: (data: Uint8Array, topic: Topic, from: string) => {
    console.log(`Node status from ${from}: ${data.length} bytes`);
  },
});

console.log('Subscribed to:', allTopics('main').join(', '));

// Log peer count every 30 seconds
setInterval(() => {
  console.log(`Connected peers: ${listener.getConnectedPeerCount()}`);
}, 30000);

process.on('SIGINT', async () => {
  await listener.stop();
  process.exit(0);
});
