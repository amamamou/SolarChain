import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const abi = JSON.parse(
  fs.readFileSync(
    new URL('../contracts/SolarChainEnergy.abi.json', import.meta.url),
    'utf8',
  ),
);

const source = fs.readFileSync(
  new URL('../contracts/SolarChainEnergy.sol', import.meta.url),
  'utf8',
);

function fn(name) {
  return abi.find((item) => item.type === 'function' && item.name === name);
}

test('buyEnergy is buyer-authorized and payable', () => {
  const buy = fn('buyEnergy');
  assert.ok(buy, 'buyEnergy must exist in the ABI');
  assert.equal(buy.stateMutability, 'payable');
  assert.deepEqual(
    buy.inputs.map((input) => [input.name, input.type]),
    [
      ['sellerId', 'uint256'],
      ['amount', 'uint256'],
    ],
  );
  assert.equal(buy.outputs[0]?.name, 'transferId');
  assert.equal(
    buy.inputs.some((input) => /buyer/i.test(input.name)),
    false,
    'the buyer must be derived from msg.sender, never supplied by the backend',
  );

  assert.match(source, /function buyEnergy\(/);
  assert.match(source, /uint256 buyerId = householdIdByWallet\[msg\.sender\]/);
  assert.match(source, /if \(msg\.value != priceWei\)/);
});

test('the exact ETH payment is forwarded to the registered seller wallet', () => {
  assert.match(source, /quoteEnergy/);
  assert.match(source, /priceWei = \(costCents \* 1e36\) \/ \(100 \* eurPerEth\)/);
  assert.match(source, /address payable sellerWallet = payable\(householdWallets\[sellerId\]\)/);
  assert.match(source, /sellerWallet\.call\{value: priceWei\}\(""\)/);
  assert.match(source, /if \(!paid\) revert PaymentFailed/);
  assert.match(source, /nonReentrant/);
});

test('the administrator cannot be registered as a household payment recipient', () => {
  assert.match(source, /wallet == owner/);
  assert.match(source, /wallet == address\(this\)/);
  assert.match(source, /function registerHouseholdWallet\(/);
  assert.match(source, /onlyOwner/);
  assert.match(source, /WalletAlreadyRegistered/);
  assert.match(source, /function setEurPerEth\(/);
  assert.match(source, /event EurPerEthUpdated/);
});

test('quoteEnergy uses an explicit configurable EUR/ETH rate', () => {
  const quote = fn('quoteEnergy');
  const rate = fn('eurPerEth');
  assert.ok(quote, 'quoteEnergy must exist in the ABI');
  assert.equal(quote.stateMutability, 'view');
  assert.deepEqual(
    quote.outputs.map((output) => output.name),
    ['costCents', 'priceWei'],
  );
  assert.ok(rate, 'eurPerEth must exist in the ABI');
  assert.equal(rate.stateMutability, 'view');

  assert.match(source, /uint256 public eurPerEth/);
  assert.match(source, /constructor\(uint256 initialEurPerEth\)/);
  assert.match(source, /if \(initialEurPerEth == 0\) revert InvalidRate\(\)/);
  assert.doesNotMatch(source, /1 EUR = 1 ETH/i);
});

test('household wallet registration and reverse lookup are exposed', () => {
  const wallets = fn('householdWallets');
  const reverse = fn('householdIdByWallet');
  const register = fn('registerHouseholdWallet');

  assert.ok(wallets);
  assert.ok(reverse);
  assert.ok(register);
  assert.equal(register.inputs.length, 2);
  assert.deepEqual(
    register.inputs.map((input) => input.type),
    ['uint256', 'address'],
  );

  assert.match(source, /event HouseholdWalletRegistered/);
});

test('EnergyTransferred keeps the historical chain shape', () => {
  const event = abi.find(
    (item) => item.type === 'event' && item.name === 'EnergyTransferred',
  );
  assert.ok(event);
  assert.deepEqual(
    event.inputs.map((input) => input.name),
    [
      'transferId',
      'sellerId',
      'buyerId',
      'amount',
      'costCents',
      'timestamp',
    ],
  );
  assert.deepEqual(
    event.inputs.map((input) => input.type),
    ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'uint256'],
  );
  assert.deepEqual(
    event.inputs.map((input) => Boolean(input.indexed)),
    [true, true, true, false, false, false],
  );
});

test('EnergyPayment exposes the exact wei amount and rate used', () => {
  const event = abi.find(
    (item) => item.type === 'event' && item.name === 'EnergyPayment',
  );
  assert.ok(event);
  assert.deepEqual(
    event.inputs.map((input) => input.name),
    [
      'transferId',
      'sellerId',
      'buyerId',
      'amount',
      'costCents',
      'priceWei',
      'eurPerEth',
      'timestamp',
    ],
  );
  assert.deepEqual(
    event.inputs.map((input) => input.type),
    [
      'uint256',
      'uint256',
      'uint256',
      'uint256',
      'uint256',
      'uint256',
      'uint256',
      'uint256',
    ],
  );
});

test('accounting constants preserve the existing microgrid rules', () => {
  assert.match(source, /INITIAL_BALANCE = 36 \* UNIT/);
  assert.match(source, /HOUSEHOLD_QUOTA = 72 \* UNIT/);
  assert.match(source, /MIN_TRANSFER = UNIT \/ 10/);
  assert.match(source, /tariffCentsPerKWh = 18/);
});
