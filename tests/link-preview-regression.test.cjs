'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'link-preview.js'), 'utf8');
const match = source.match(/function createPinnedLookup\(address, family\) \{[\s\S]*?\n\}/);
assert.ok(match, 'link preview uses a dedicated pinned DNS lookup adapter');

const createPinnedLookup = vm.runInNewContext('(' + match[0] + ')');
const lookup = createPinnedLookup('93.184.216.34', 4);

let allResult;
lookup('example.com', { all: true, verbatim: true }, (error, addresses) => {
  assert.equal(error, null);
  allResult = addresses;
});
assert.deepEqual(JSON.parse(JSON.stringify(allResult)), [{ address: '93.184.216.34', family: 4 }],
  'custom lookup returns the array shape Node expects when all:true');

let singleResult;
lookup('example.com', {}, (error, address, family) => {
  assert.equal(error, null);
  singleResult = { address, family };
});
assert.deepEqual(JSON.parse(JSON.stringify(singleResult)), { address: '93.184.216.34', family: 4 },
  'custom lookup preserves the standard single-address callback shape');

console.log('PASS link preview pinned DNS lookup supports all:true');
console.log('PASS link preview pinned DNS lookup supports single-result callbacks');
