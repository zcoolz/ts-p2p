/**
 * Unit test for message decoding.
 *
 * Creates mock messages in the exact two-layer JSON wire format
 * (envelope + base64 payload) and verifies the decoder produces
 * typed objects.
 */
import { decodeMessage, tryDecodeMessage } from './dist/messages.js'

const encoder = new TextEncoder()

/** Helper: create a two-layer encoded message (mimics go-p2p-message-bus). */
function mockWireMessage (senderName, payload) {
  const innerJson = JSON.stringify(payload)
  const innerB64 = Buffer.from(innerJson).toString('base64')
  const envelope = JSON.stringify({ name: senderName, data: innerB64 })
  return encoder.encode(envelope)
}

let passed = 0
let failed = 0

function assert (condition, label) {
  if (condition) {
    console.log(`  OK: ${label}`)
    passed++
  } else {
    console.error(`  FAIL: ${label}`)
    failed++
  }
}

// ---------------------------------------------------------------------------
// Test 1: node_status (snake_case)
// ---------------------------------------------------------------------------
console.log('\n=== Test 1: node_status (snake_case) ===')
{
  const payload = {
    peer_id: '12D3KooWH5JVqGdaw7JEizmysCfRRcPGTFfvRJF7Hkure7oQWYnb',
    client_name: 'GorillaPool-mainnet-1',
    type: 'node_status',
    base_url: 'https://node1.gorillapool.io',
    version: '0.14.1-beta-8',
    commit_hash: 'abc123',
    best_block_hash: '000000000000000003abcdef',
    best_height: 892451,
    fsm_state: 'RUNNING',
    start_time: 1713700000,
    uptime: 86400.5,
    miner_name: 'GorillaPool',
    listen_mode: 'full',
    chain_work: '00000000000000000000abcdef'
  }

  const wire = mockWireMessage('GorillaPool-mainnet-1', payload)
  const decoded = decodeMessage(wire)

  assert(decoded.sender === 'GorillaPool-mainnet-1', 'sender name extracted')
  assert(decoded.payload.peer_id === payload.peer_id, 'peer_id decoded')
  assert(decoded.payload.best_height === 892451, 'best_height is a number')
  assert(decoded.payload.miner_name === 'GorillaPool', 'miner_name decoded')
  assert(decoded.payload.uptime === 86400.5, 'uptime is a float')
}

// ---------------------------------------------------------------------------
// Test 2: block (PascalCase)
// ---------------------------------------------------------------------------
console.log('\n=== Test 2: block (PascalCase) ===')
{
  const payload = {
    PeerID: '12D3KooWH5JVqGdaw7JEizmysCfRRcPGTFfvRJF7Hkure7oQWYnb',
    ClientName: 'TAAL-mainnet-1',
    DataHubURL: 'https://datahub.taal.com',
    Hash: '000000000000000003abcdef1234567890',
    Height: 892452,
    Header: '00e0ff2f' + '00'.repeat(76),
    Coinbase: '01000000010000000000000000'
  }

  const wire = mockWireMessage('TAAL-mainnet-1', payload)
  const decoded = decodeMessage(wire)

  assert(decoded.sender === 'TAAL-mainnet-1', 'sender name extracted')
  assert(decoded.payload.PeerID === payload.PeerID, 'PeerID decoded (PascalCase)')
  assert(decoded.payload.Height === 892452, 'Height is a number')
  assert(decoded.payload.Hash.startsWith('00000000'), 'Hash decoded')
  assert(decoded.payload.Header.length === 160, 'Header is 80 bytes hex (160 chars)')
}

// ---------------------------------------------------------------------------
// Test 3: subtree (PascalCase)
// ---------------------------------------------------------------------------
console.log('\n=== Test 3: subtree (PascalCase) ===')
{
  const payload = {
    PeerID: '12D3KooWxyz',
    ClientName: 'BSVA-mainnet-eu-1',
    DataHubURL: 'https://datahub.bsva.io',
    Hash: 'aabbccddee112233'
  }

  const wire = mockWireMessage('BSVA-mainnet-eu-1', payload)
  const decoded = decodeMessage(wire)

  assert(decoded.sender === 'BSVA-mainnet-eu-1', 'sender name extracted')
  assert(decoded.payload.Hash === 'aabbccddee112233', 'subtree hash decoded')
}

// ---------------------------------------------------------------------------
// Test 4: rejected_tx (PascalCase)
// ---------------------------------------------------------------------------
console.log('\n=== Test 4: rejected_tx (PascalCase) ===')
{
  const payload = {
    PeerID: '12D3KooWxyz',
    ClientName: 'TAAL-mainnet-1',
    TxID: 'deadbeef12345678',
    Reason: 'insufficient fee'
  }

  const wire = mockWireMessage('TAAL-mainnet-1', payload)
  const decoded = decodeMessage(wire)

  assert(decoded.sender === 'TAAL-mainnet-1', 'sender name extracted')
  assert(decoded.payload.TxID === 'deadbeef12345678', 'TxID decoded')
  assert(decoded.payload.Reason === 'insufficient fee', 'Reason decoded')
}

// ---------------------------------------------------------------------------
// Test 5: tryDecodeMessage on garbage data
// ---------------------------------------------------------------------------
console.log('\n=== Test 5: tryDecodeMessage on garbage ===')
{
  const garbage = encoder.encode('this is not json')
  const result = tryDecodeMessage(garbage)
  assert(result === null, 'returns null on garbage input')
}

// ---------------------------------------------------------------------------
// Test 6: tryDecodeMessage on valid envelope but bad inner data
// ---------------------------------------------------------------------------
console.log('\n=== Test 6: bad inner base64 ===')
{
  const badEnvelope = encoder.encode(JSON.stringify({ name: 'test', data: '!!!notbase64!!!' }))
  const result = tryDecodeMessage(badEnvelope)
  assert(result === null, 'returns null on bad base64')
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(40)}`)
console.log(`Results: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
console.log('All tests passed!')
