import { formatEther, formatUnits } from 'ethers';
import { scaledRateToEur } from './payments.js';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function sameAddress(a, b) {
  return Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();
}

function isZeroAddress(value) {
  return !value || sameAddress(value, ZERO_ADDRESS);
}

function toBigInt(value) {
  if (value == null) return null;

  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function toNumber(value) {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function eventArg(event, name, index) {
  const args = event?.args;
  if (!args) return undefined;
  if (args[name] !== undefined) return args[name];

  if (typeof args.toArray === 'function') return args.toArray()[index];
  if (Array.isArray(args)) return args[index];
  return args[index];
}

function registeredWallet(registeredWalletsById, chainId, household) {
  if (registeredWalletsById && chainId != null) {
    const mapped =
      registeredWalletsById[chainId] ??
      registeredWalletsById[String(chainId)] ??
      null;
    if (mapped && !isZeroAddress(mapped)) return mapped;
  }

  return household?.walletAddress ?? household?.walletSignerAddress ?? null;
}

/**
 * Recompute the contract's exact quote from the amount paid and the rate
 * emitted with the payment. This does not depend on the current tariff or
 * current EUR/ETH rate, so old transactions remain verifiable.
 */
export function quotedPriceWei(costCents, eurPerEth) {
  const cents = toBigInt(costCents);
  const rate = toBigInt(eurPerEth);

  if (cents == null || rate == null || cents <= 0n || rate <= 0n) return null;

  const priceWei = (cents * 10n ** 36n) / (100n * rate);
  return priceWei === 0n ? 1n : priceWei;
}

/**
 * Verify a buyer-paid SolarChain exchange from the actual network transaction,
 * receipt, block and the two contract events. Nothing about a particular
 * household, amount, hash or block is assumed.
 */
export function verifyContractExchange({
  transaction = null,
  receipt = null,
  block = null,
  households = [],
  contractAddress = null,
  transferEvent = null,
  paymentEvent = null,
  registeredWalletsById = null,
  expected = null,
} = {}) {
  const errors = [];

  const transferId = toNumber(eventArg(transferEvent, 'transferId', 0));
  const transferSellerId = toNumber(eventArg(transferEvent, 'sellerId', 1));
  const transferBuyerId = toNumber(eventArg(transferEvent, 'buyerId', 2));
  const transferAmount = toBigInt(eventArg(transferEvent, 'amount', 3));
  const transferCostCents = toBigInt(
    eventArg(transferEvent, 'costCents', 4),
  );
  const transferTimestamp = toNumber(eventArg(transferEvent, 'timestamp', 5));

  const paymentTransferId = toNumber(eventArg(paymentEvent, 'transferId', 0));
  const paymentSellerId = toNumber(eventArg(paymentEvent, 'sellerId', 1));
  const paymentBuyerId = toNumber(eventArg(paymentEvent, 'buyerId', 2));
  const paymentAmount = toBigInt(eventArg(paymentEvent, 'amount', 3));
  const paymentCostCents = toBigInt(eventArg(paymentEvent, 'costCents', 4));
  const paymentPriceWei = toBigInt(eventArg(paymentEvent, 'priceWei', 5));
  const paymentEurPerEth = toBigInt(eventArg(paymentEvent, 'eurPerEth', 6));
  const paymentTimestamp = toNumber(eventArg(paymentEvent, 'timestamp', 7));

  const sellerChainId = transferSellerId ?? paymentSellerId;
  const buyerChainId = transferBuyerId ?? paymentBuyerId;
  const txHash =
    transaction?.hash ??
    receipt?.transactionHash ??
    transferEvent?.transactionHash ??
    paymentEvent?.transactionHash ??
    null;
  const blockNumber =
    receipt?.blockNumber ??
    transaction?.blockNumber ??
    transferEvent?.blockNumber ??
    paymentEvent?.blockNumber ??
    null;
  const fromAddress = transaction?.from ?? receipt?.from ?? null;
  const toAddress = transaction?.to ?? receipt?.to ?? null;
  const txValueWei = toBigInt(transaction?.value);
  const receiptStatus = receipt?.status == null ? null : Number(receipt.status);
  const blockTimestamp =
    block?.timestamp == null ? null : Number(block.timestamp);

  const buyerByWallet =
    households.find(
      (household) =>
        sameAddress(household.walletAddress, fromAddress) ||
        sameAddress(household.walletSignerAddress, fromAddress),
    ) ?? null;
  const buyerByEvent =
    households.find(
      (household) => Number(household.chainId) === buyerChainId,
    ) ?? null;
  const seller =
    households.find(
      (household) => Number(household.chainId) === sellerChainId,
    ) ?? null;

  const buyer = buyerByWallet ?? buyerByEvent;
  const buyerWallet = registeredWallet(
    registeredWalletsById,
    buyerChainId,
    buyer,
  );
  const sellerWallet = registeredWallet(
    registeredWalletsById,
    sellerChainId,
    seller,
  );
  const payerWallet = fromAddress ?? buyerWallet;
  const recipientWallet = sellerWallet;
  const senderMatchesBuyer = Boolean(
    fromAddress && buyerWallet && sameAddress(fromAddress, buyerWallet),
  );
  const senderMatchesSeller = Boolean(
    fromAddress && sellerWallet && sameAddress(fromAddress, sellerWallet),
  );
  const paymentRecipientMatchesSeller = Boolean(
    recipientWallet && sellerWallet && sameAddress(recipientWallet, sellerWallet),
  );

  if (!transaction) {
    errors.push('The network transaction could not be loaded.');
  }
  if (!receipt) {
    errors.push('The transaction receipt could not be loaded.');
  } else {
    if (receiptStatus !== 1) {
      errors.push('The receipt status is not successful.');
    }
    if (receipt.transactionHash && txHash && !sameAddress(receipt.transactionHash, txHash)) {
      errors.push('The receipt belongs to a different transaction hash.');
    }
    if (receipt.from && fromAddress && !sameAddress(receipt.from, fromAddress)) {
      errors.push('The receipt sender does not match the transaction sender.');
    }
  }

  if (!contractAddress) {
    errors.push('The configured SolarChain contract address is unavailable.');
  } else if (!toAddress) {
    errors.push('The outer transaction recipient is unavailable.');
  } else if (!sameAddress(toAddress, contractAddress)) {
    errors.push(
      `The outer transaction recipient ${toAddress} is not the configured SolarChain contract ${contractAddress}.`,
    );
  }

  if (receipt?.to && contractAddress && !sameAddress(receipt.to, contractAddress)) {
    errors.push(
      `The receipt recipient ${receipt.to} is not the configured SolarChain contract.`,
    );
  }

  if (!fromAddress) {
    errors.push('The outer transaction sender is unavailable.');
  } else if (!buyerByWallet) {
    errors.push(
      `The outer transaction sender ${fromAddress} is not a registered household wallet.`,
    );
  } else if (
    buyerChainId != null &&
    Number(buyerByWallet.chainId) !== buyerChainId
  ) {
    errors.push(
      `The event buyer H-${buyerChainId} does not match the sender's registered household H-${buyerByWallet.chainId}.`,
    );
  }

  if (buyerChainId == null) {
    errors.push('The buyer household cannot be determined from the events.');
  }
  if (sellerChainId == null) {
    errors.push('The seller household cannot be determined from the events.');
  } else if (!seller) {
    errors.push(`The selling household H-${sellerChainId} is not registered.`);
  }

  const registeredSellerWallet =
    registeredWalletsById?.[sellerChainId] ??
    registeredWalletsById?.[String(sellerChainId)] ??
    null;
  if (!sellerWallet || isZeroAddress(sellerWallet)) {
    errors.push('The seller payment recipient is not a registered wallet.');
  } else if (
    registeredSellerWallet &&
    seller?.walletAddress &&
    !sameAddress(registeredSellerWallet, seller.walletAddress)
  ) {
    errors.push(
      `The seller registration maps H-${sellerChainId} to ${registeredSellerWallet}, not ${seller.walletAddress}.`,
    );
  }

  const registeredBuyerWallet =
    registeredWalletsById?.[buyerChainId] ??
    registeredWalletsById?.[String(buyerChainId)] ??
    null;
  if (
    registeredBuyerWallet &&
    buyerWallet &&
    !sameAddress(registeredBuyerWallet, buyerWallet)
  ) {
    errors.push(
      `The buyer registration maps H-${buyerChainId} to ${registeredBuyerWallet}, not ${buyerWallet}.`,
    );
  }

  if (!transferEvent) errors.push('The EnergyTransferred event is missing.');
  if (!paymentEvent) errors.push('The EnergyPayment event is missing.');

  if (transferEvent && paymentEvent) {
    if (
      transferId == null ||
      transferId !== paymentTransferId
    ) {
      errors.push('The two contract events carry different transfer IDs.');
    }
    if (sellerChainId !== paymentSellerId || buyerChainId !== paymentBuyerId) {
      errors.push('The two contract events carry different household IDs.');
    }
    if (transferAmount == null || transferAmount !== paymentAmount) {
      errors.push('The two contract events carry different energy amounts.');
    }
    if (
      transferCostCents == null ||
      transferCostCents !== paymentCostCents
    ) {
      errors.push('The two contract events carry different billing amounts.');
    }
    if (
      transferTimestamp == null ||
      transferTimestamp !== paymentTimestamp
    ) {
      errors.push('The two contract events carry different timestamps.');
    }
  }

  if (transferAmount == null || transferAmount <= 0n) {
    errors.push('The energy amount is missing or invalid.');
  }

  if (paymentPriceWei == null || paymentPriceWei <= 0n) {
    errors.push('The ETH payment amount is missing or invalid.');
  } else if (txValueWei != null && txValueWei !== paymentPriceWei) {
    errors.push(
      `The outer transaction value ${txValueWei} wei does not match the EnergyPayment amount ${paymentPriceWei} wei.`,
    );
  }

  const expectedPriceWei = quotedPriceWei(
    paymentCostCents ?? transferCostCents,
    paymentEurPerEth,
  );
  if (expectedPriceWei == null) {
    errors.push('The emitted EUR/ETH rate and billing amount cannot be verified.');
  } else if (
    paymentPriceWei != null &&
    paymentPriceWei !== expectedPriceWei
  ) {
    errors.push(
      `The emitted payment ${paymentPriceWei} wei does not match the contract quote ${expectedPriceWei} wei.`,
    );
  }

  if (blockTimestamp != null) {
    const eventTimestamp = transferTimestamp ?? paymentTimestamp;
    if (eventTimestamp != null && eventTimestamp !== blockTimestamp) {
      errors.push(
        `The event timestamp ${eventTimestamp} does not match block timestamp ${blockTimestamp}.`,
      );
    }
  } else {
    errors.push('The block timestamp could not be loaded.');
  }

  if (
    block?.number != null &&
    receipt?.blockNumber != null &&
    Number(block.number) !== Number(receipt.blockNumber)
  ) {
    errors.push('The block number does not match the receipt block number.');
  }

  if (expected) {
    if (
      expected.txHash &&
      txHash &&
      !sameAddress(expected.txHash, txHash)
    ) {
      errors.push('The confirmed hash does not match the expected submission.');
    }
    if (
      expected.sellerChainId != null &&
      Number(expected.sellerChainId) !== sellerChainId
    ) {
      errors.push('The confirmed seller does not match the requested seller.');
    }
    if (
      expected.buyerChainId != null &&
      Number(expected.buyerChainId) !== buyerChainId
    ) {
      errors.push('The confirmed buyer does not match the requested buyer.');
    }
    if (
      expected.energyKwh != null &&
      (transferAmount == null ||
        Math.abs(
          Number(formatUnits(transferAmount, 18)) -
            Number(expected.energyKwh),
        ) > 1e-9)
    ) {
      errors.push('The confirmed energy amount does not match the request.');
    }
    if (expected.priceWei != null) {
      const expectedWei = toBigInt(expected.priceWei);
      if (expectedWei != null && paymentPriceWei !== expectedWei) {
        errors.push('The confirmed payment does not match the expected quote.');
      }
    }
  }

  const status =
    !transaction || !receipt
      ? 'pending'
      : errors.length > 0
        ? 'invalid'
        : 'verified';
  const timestamp =
    blockTimestamp != null
      ? new Date(blockTimestamp * 1000).toISOString()
      : transferTimestamp != null
        ? new Date(transferTimestamp * 1000).toISOString()
        : paymentTimestamp != null
          ? new Date(paymentTimestamp * 1000).toISOString()
          : null;

  return {
    ok: status === 'verified',
    status,
    errors,
    txHash,
    blockNumber,
    fromAddress,
    toAddress,
    contractAddress,
    receiptStatus,
    transferId,
    sellerChainId,
    buyerChainId,
    seller,
    buyer,
    sellerName: seller?.name ?? null,
    buyerName: buyer?.name ?? null,
    sellerWallet,
    buyerWallet,
    payerWallet,
    recipientWallet,
    senderMatchesBuyer,
    senderMatchesSeller,
    paymentRecipientMatchesSeller,
    energyKwh:
      transferAmount == null ? null : Number(formatUnits(transferAmount, 18)),
    costCents:
      paymentCostCents == null ? null : Number(paymentCostCents),
    priceWei: paymentPriceWei == null ? null : paymentPriceWei.toString(),
    priceEth:
      paymentPriceWei == null ? null : Number(formatEther(paymentPriceWei)),
    eurPerEth:
      paymentEurPerEth == null ? null : scaledRateToEur(paymentEurPerEth),
    valueWei: txValueWei == null ? null : txValueWei.toString(),
    paymentWei: paymentPriceWei == null ? null : paymentPriceWei.toString(),
    timestamp,
    verifiedAt: new Date().toISOString(),
    expectedPriceWei:
      expectedPriceWei == null ? null : expectedPriceWei.toString(),
  };
}
