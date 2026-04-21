/**
 * Live test: connect to Teranode mainnet with decodeMessages enabled.
 * Shows decoded messages as they arrive from the miner mesh.
 *
 * Run: node test-decoded-live.mjs
 * Expected: typed JSON objects within 30 seconds (node_status arrives first).
 * Ctrl+C to stop.
 */
import { TeranodeListener, topicName } from './dist/index.js'

const net = 'main'

console.log('Connecting to Teranode mainnet with decodeMessages: true ...\n')

const listener = new TeranodeListener({
  [topicName(net, 'block')]: (msg, topic, from) => {
    console.log(`\n[BLOCK] sender: ${msg.sender}`)
    console.log(`  Height: ${msg.payload.Height}`)
    console.log(`  Hash:   ${msg.payload.Hash}`)
    console.log(`  Header: ${msg.payload.Header?.slice(0, 40)}...`)
  },

  [topicName(net, 'subtree')]: (msg, topic, from) => {
    console.log(`\n[SUBTREE] sender: ${msg.sender}`)
    console.log(`  Hash: ${msg.payload.Hash}`)
  },

  [topicName(net, 'rejected-tx')]: (msg, topic, from) => {
    console.log(`\n[REJECTED TX] sender: ${msg.sender}`)
    console.log(`  TxID:   ${msg.payload.TxID}`)
    console.log(`  Reason: ${msg.payload.Reason}`)
  },

  [topicName(net, 'node_status')]: (msg, topic, from) => {
    console.log(`\n[NODE STATUS] sender: ${msg.sender}`)
    console.log(`  Miner:  ${msg.payload.miner_name || msg.payload.client_name}`)
    console.log(`  Height: ${msg.payload.best_height}`)
    console.log(`  State:  ${msg.payload.fsm_state}`)
    console.log(`  Uptime: ${Math.floor((msg.payload.uptime || 0) / 3600)}h`)
  }
}, {
  network: 'main',
  decodeMessages: true
})

// Auto-stop after 60 seconds for CI
setTimeout(() => {
  console.log('\n60s elapsed — stopping.')
  listener.stop().then(() => process.exit(0))
}, 60_000)
