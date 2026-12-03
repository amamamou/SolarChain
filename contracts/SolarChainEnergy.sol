// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SolarChainEnergy
 * @notice Energy-token ledger and ETH settlement for a four-household solar
 *         microgrid.
 *
 * Energy tokens represent electricity. One token unit is 1 kWh and all
 * amounts use 18 decimals, so `1 * UNIT` == 1 kWh.
 *
 * Each household has exactly one registered wallet. A purchase is authorised
 * by the BUYER: the buyer calls `buyEnergy` and sends the exact SepoliaETH
 * price returned by `quoteEnergy`. The contract debits the seller's energy,
 * credits the buyer, and forwards the full payment to the seller's registered
 * wallet in the same transaction. Either every effect happens or the whole
 * transaction reverts.
 *
 * The administrator only registers wallets and updates the tariff and the
 * EUR/ETH rate. The administrator cannot execute a purchase for a household
 * and can never be registered as a household payment recipient.
 *
 * This contract is intentionally small and does not implement ERC-20,
 * governance or any other feature outside the university scope.
 */
contract SolarChainEnergy {
    /// @notice 1 kWh expressed with 18 decimals.
    uint256 public constant UNIT = 1e18;

    /// @notice The microgrid always has four virtual households.
    uint256 public constant MAX_HOUSEHOLDS = 4;

    /// @notice Smallest meaningful transfer accepted by the microgrid.
    uint256 public constant MIN_TRANSFER = UNIT / 10;

    /// @notice Initial energy-token balance of every household (36 kWh).
    uint256 public constant INITIAL_BALANCE = 36 * UNIT;

    /// @notice Maximum token balance a household may hold (72 kWh).
    uint256 public constant HOUSEHOLD_QUOTA = 72 * UNIT;

    struct Household {
        string name;
        uint256 balance; // energy tokens held, in kWh (18 decimals)
        uint256 quota;   // maximum balance allowed, in kWh (18 decimals)
        bool exists;
    }

    /// @notice Administrator allowed to register wallets and update prices.
    address public immutable owner;

    /// @notice Number of registered households.
    uint256 public householdCount;

    /// @notice Monotonic identifier of the last executed transfer.
    uint256 public transferCount;

    /// @notice Billing tariff in euro cents per kWh (default: 18 = €0.18/kWh).
    uint256 public tariffCentsPerKWh;

    /// @notice Conversion rate: 1 ETH = `eurPerEth` EUR, scaled by 1e18.
    /// @dev Example: 3000 EUR/ETH is stored as 3000 * 1e18.
    uint256 public eurPerEth;

    mapping(uint256 => Household) private _households;

    /// @notice Registered signing wallet for each household.
    mapping(uint256 => address) public householdWallets;

    /// @notice Reverse lookup: wallet address to its household ID (0 = none).
    mapping(address => uint256) public householdIdByWallet;

    /// @notice Emitted for every accepted peer-to-peer energy transfer.
    event EnergyTransferred(
        uint256 indexed transferId,
        uint256 indexed sellerId,
        uint256 indexed buyerId,
        uint256 amount,
        uint256 costCents,
        uint256 timestamp
    );

    /// @notice Emitted with the exact ETH payment made by the buyer.
    event EnergyPayment(
        uint256 indexed transferId,
        uint256 indexed sellerId,
        uint256 indexed buyerId,
        uint256 amount,
        uint256 costCents,
        uint256 priceWei,
        uint256 eurPerEth,
        uint256 timestamp
    );

    /// @notice Emitted when the administrator updates the billing tariff.
    event TariffUpdated(uint256 previousCents, uint256 newCents);

    /// @notice Emitted when the administrator updates the EUR/ETH rate.
    event EurPerEthUpdated(uint256 previousRate, uint256 newRate);

    /// @notice Emitted when a household wallet is registered or replaced.
    event HouseholdWalletRegistered(
        uint256 indexed householdId,
        address indexed wallet,
        address previousWallet
    );

    error Unauthorized();
    error UnknownHousehold(uint256 householdId);
    error SameHousehold();
    error InvalidAmount();
    error InvalidWallet();
    error InvalidRate();
    error InvalidTariff();
    error WalletAlreadyRegistered(address wallet, uint256 householdId);
    error WalletNotRegistered(address sender);
    error InsufficientBalance(uint256 available, uint256 requested);
    error QuotaExceeded(uint256 quota, uint256 resultingBalance);
    error IncorrectPayment(uint256 expectedWei, uint256 receivedWei);
    error PaymentFailed(address recipient, uint256 amountWei);
    error Reentrancy();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    uint256 private _locked = 1;

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    /**
     * @param initialEurPerEth EUR value of one ETH, scaled by 1e18.
     *        Example: 3000 EUR/ETH is `3000 * 1e18`.
     */
    constructor(uint256 initialEurPerEth) {
        if (initialEurPerEth == 0) revert InvalidRate();

        owner = msg.sender;
        tariffCentsPerKWh = 18;
        eurPerEth = initialEurPerEth;

        _registerHousehold("Aurora House");
        _registerHousehold("Helios House");
        _registerHousehold("Cedar House");
        _registerHousehold("Meridian House");
    }

    /**
     * @notice Returns the public data of a household.
     * @param householdId Identifier from 1 to 4.
     */
    function getHousehold(
        uint256 householdId
    ) external view returns (string memory name, uint256 balance, uint256 quota) {
        Household storage household = _households[householdId];
        if (!household.exists) revert UnknownHousehold(householdId);

        return (household.name, household.balance, household.quota);
    }

    /**
     * @notice Returns the billing cost and exact ETH price for an amount.
     * @param amount Energy amount in kWh, using 18 decimals.
     * @return costCents Billing amount in euro cents, rounded to nearest cent.
     * @return priceWei Exact wei the buyer must send with `buyEnergy`.
     */
    function quoteEnergy(
        uint256 amount
    ) public view returns (uint256 costCents, uint256 priceWei) {
        if (amount < MIN_TRANSFER) revert InvalidAmount();

        costCents = (amount * tariffCentsPerKWh + UNIT / 2) / UNIT;
        if (costCents == 0) costCents = 1;

        // EUR = cents / 100; ETH = EUR / eurPerEth; wei = ETH * 1e18.
        // eurPerEth already carries 18 decimals.
        priceWei = (costCents * 1e36) / (100 * eurPerEth);
        if (priceWei == 0) priceWei = 1;
    }

    /**
     * @notice Registers or replaces the signing wallet of one household.
     * @dev Only the administrator may call this. A wallet can belong to at
     *      most one household. The administrator cannot be a household wallet,
     *      which guarantees that household payments never go to the operator.
     * @param householdId Identifier from 1 to 4.
     * @param wallet The household's Ethereum signing address.
     */
    function registerHouseholdWallet(
        uint256 householdId,
        address wallet
    ) external onlyOwner {
        if (!_households[householdId].exists) {
            revert UnknownHousehold(householdId);
        }
        if (wallet == address(0) || wallet == owner || wallet == address(this)) {
            revert InvalidWallet();
        }

        uint256 existingHousehold = householdIdByWallet[wallet];
        if (existingHousehold != 0 && existingHousehold != householdId) {
            revert WalletAlreadyRegistered(wallet, existingHousehold);
        }

        address previousWallet = householdWallets[householdId];
        if (previousWallet == wallet) return;

        if (previousWallet != address(0)) {
            delete householdIdByWallet[previousWallet];
        }

        householdWallets[householdId] = wallet;
        householdIdByWallet[wallet] = householdId;

        emit HouseholdWalletRegistered(householdId, wallet, previousWallet);
    }

    /**
     * @notice Buys energy from a seller and pays that seller in the same call.
     * @dev The buyer is derived from `msg.sender`; a backend cannot choose a
     *      buyer on behalf of another wallet. `msg.value` must equal the exact
     *      quote. The seller's registered wallet receives all of it.
     * @param sellerId Identifier of the selling household.
     * @param amount Energy amount in kWh, using 18 decimals.
     * @return transferId Identifier of the new transfer.
     */
    function buyEnergy(
        uint256 sellerId,
        uint256 amount
    ) external payable nonReentrant returns (uint256 transferId) {
        uint256 buyerId = householdIdByWallet[msg.sender];
        if (buyerId == 0) revert WalletNotRegistered(msg.sender);

        if (buyerId == sellerId) revert SameHousehold();
        if (amount < MIN_TRANSFER) revert InvalidAmount();

        Household storage seller = _households[sellerId];
        Household storage buyer = _households[buyerId];

        if (!seller.exists) revert UnknownHousehold(sellerId);
        if (!buyer.exists) revert UnknownHousehold(buyerId);

        if (seller.balance < amount) {
            revert InsufficientBalance(seller.balance, amount);
        }

        uint256 resultingBuyerBalance = buyer.balance + amount;
        if (resultingBuyerBalance > buyer.quota) {
            revert QuotaExceeded(buyer.quota, resultingBuyerBalance);
        }

        (uint256 costCents, uint256 priceWei) = quoteEnergy(amount);
        if (msg.value != priceWei) {
            revert IncorrectPayment(priceWei, msg.value);
        }

        // Effects: update both balances before transferring ETH.
        seller.balance -= amount;
        buyer.balance += amount;
        transferCount += 1;
        transferId = transferCount;

        emit EnergyTransferred(
            transferId,
            sellerId,
            buyerId,
            amount,
            costCents,
            block.timestamp
        );

        emit EnergyPayment(
            transferId,
            sellerId,
            buyerId,
            amount,
            costCents,
            priceWei,
            eurPerEth,
            block.timestamp
        );

        address payable sellerWallet = payable(householdWallets[sellerId]);
        if (sellerWallet == address(0)) revert InvalidWallet();

        (bool paid, ) = sellerWallet.call{value: priceWei}("");
        if (!paid) revert PaymentFailed(sellerWallet, priceWei);
    }

    /**
     * @notice Updates the tariff used to calculate the billed cost of energy.
     * @param newTariffCentsPerKWh New tariff in euro cents per kWh.
     */
    function setTariff(uint256 newTariffCentsPerKWh) external onlyOwner {
        if (newTariffCentsPerKWh == 0) revert InvalidTariff();

        uint256 previousCents = tariffCentsPerKWh;
        tariffCentsPerKWh = newTariffCentsPerKWh;

        emit TariffUpdated(previousCents, newTariffCentsPerKWh);
    }

    /**
     * @notice Updates the EUR/ETH conversion rate.
     * @param newEurPerEth EUR value of one ETH, scaled by 1e18.
     */
    function setEurPerEth(uint256 newEurPerEth) external onlyOwner {
        if (newEurPerEth == 0) revert InvalidRate();

        uint256 previousRate = eurPerEth;
        eurPerEth = newEurPerEth;

        emit EurPerEthUpdated(previousRate, newEurPerEth);
    }

    function _registerHousehold(string memory name) internal {
        householdCount += 1;

        _households[householdCount] = Household({
            name: name,
            balance: INITIAL_BALANCE,
            quota: HOUSEHOLD_QUOTA,
            exists: true
        });
    }
}
