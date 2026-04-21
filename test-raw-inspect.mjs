/**
 * Inspect raw bytes from each topic to identify the wire format.
 * Captures first message per topic, dumps hex + attempted text decode.
 */
import { TeranodeListener, topicName } from './dist/index.js'

const net = 'main'
const seen = new Set()

console.log('Connecting to inspect raw message formats...\n')

function inspect (label, data) {
  if (seen.has(label)) return
  seen.add(label)

  const hex = Buffer.from(data).toString('hex')
  const text = new TextDecoder().decode(data)

  console.log(`\n=== ${label} (${data.length} bytes) ===`)
  console.log(`HEX (first 200): ${hex.slice(0, 200)}`)
  console.log(`TEXT (first 200): ${text.slice(0, 200)}`)

  // Check if it starts with JSON
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    console.log('FORMAT: JSON')
    try {
      const obj = JSON.parse(trimmed)
      console.log('KEYS:', Object.keys(obj).join(', '))
      if (obj.data) {
        // Try base64 decode
        try {
          const inner = Buffer.from(obj.data, 'base64').toString('utf8')
          console.log('INNER (first 200):', inner.slice(0, 200))
          const innerObj = JSON.parse(inner)
          console.log('INNER KEYS:', Object.keys(innerObj).join(', '))
        } catch (e) {
          console.log('INNER decode failed:', e.message)
        }
      }
    } catch (e) {
      console.log('JSON parse failed:', e.message)
    }
  } else {
    console.log('FORMAT: BINARY')
    // Check for protobuf markers
    console.log(`FIRST BYTES: ${[...data.slice(0, 16)].map(b => '0x' + b.toString(16).padStart(2, '0')).join(' ')}`)
  }

  if (seen.size >= 4) {
    console.log('\n--- All 4 topics captured. Stopping. ---')
    listener.stop().then(() => process.exit(0))
  }
}

const listener = new TeranodeListener({
  [topicName(net, 'block')]: (data, topic, from) => inspect('block', data),
  [topicName(net, 'subtree')]: (data, topic, from) => inspect('subtree', data),
  [topicName(net, 'rejected-tx')]: (data, topic, from) => inspect('rejected-tx', data),
  [topicName(net, 'node_status')]: (data, topic, from) => inspect('node_status', data)
})

setTimeout(() => {
  console.log('\n60s timeout — stopping.')
  listener.stop().then(() => process.exit(0))
}, 60000)
