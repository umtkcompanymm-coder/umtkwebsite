import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTestDbNameAllowed,
  parseTestDbOwnerPid,
  isPidAlive,
} from './helpers.js';

test('isTestDbNameAllowed accepts only realestate_test and realestate_test_<digits>', () => {
  assert.equal(isTestDbNameAllowed('realestate_test'), true);
  assert.equal(isTestDbNameAllowed('realestate_test_123'), true);
  assert.equal(isTestDbNameAllowed('realestate_test_0'), true);
  assert.equal(isTestDbNameAllowed('realestate_test_01'), true);

  assert.equal(isTestDbNameAllowed('realestate_test_'), false);
  assert.equal(isTestDbNameAllowed('realestate_test_abc'), false);
  assert.equal(isTestDbNameAllowed('realestate_test_123;DROP DATABASE x'), false);
  assert.equal(isTestDbNameAllowed('realestate_prod'), false);
  assert.equal(isTestDbNameAllowed('other_test_123'), false);
  assert.equal(isTestDbNameAllowed(''), false);
  assert.equal(isTestDbNameAllowed(null), false);
});

test('parseTestDbOwnerPid extracts pid only from pid-suffixed test DB names', () => {
  assert.equal(parseTestDbOwnerPid('realestate_test_123'), 123);
  assert.equal(parseTestDbOwnerPid('realestate_test'), null);
  assert.equal(parseTestDbOwnerPid('realestate_test_abc'), null);
  assert.equal(parseTestDbOwnerPid('realestate_prod_123'), null);
});

test('isPidAlive treats EPERM as alive and ESRCH/invalid as dead', () => {
  assert.equal(isPidAlive(process.pid), true);
  const realKill = process.kill;
  try {
    process.kill = () => { const e = new Error('eperm'); e.code = 'EPERM'; throw e; };
    assert.equal(isPidAlive(12345), true);
    process.kill = () => { const e = new Error('esrch'); e.code = 'ESRCH'; throw e; };
    assert.equal(isPidAlive(12345), false);
    process.kill = () => { const e = new Error('other'); e.code = 'EINVAL'; throw e; };
    assert.equal(isPidAlive(12345), true); // unknown => fail closed
  } finally {
    process.kill = realKill;
  }
});
