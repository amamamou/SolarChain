// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SolarChainEnergy
 * @notice Energy-token ledger for a four-household solar microgrid.
 *
 * Energy tokens represent electricity. One token unit is 1 kWh and all
 * amounts use 18 decimals, so `1 * UNIT` == 1 kWh.
 *
 * The microgrid operator (the account that deploys the contract) registers
 * the four virtual households and executes validated peer-to-peer transfers.
 * Every transfer is enforced by the contract and emitted as an event, which
 * the SolarChain backend reads to build the immutable transaction history.
 *
 * This contract is intentionally small and does not implement ERC-20,
 * payments, governance or any other feature outside the university scope.
 */
contract SolarChainEnergy {
    /// @notice 1 kWh expressed with 18 decimals.
    uint256 public constant UNIT = 1e18;

    /// @notice The microgrid always has four virtual households.
    uint256 public constant MAX_HOUSEHOLDS = 4;

    /// @notice Smallest meaningful transfer accepted by the microgrid.
    uint256 private constant MIN_TRANSFER = UNIT / 10;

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

    /// @notice Account allowed to execute the automated transfers.
    address public immutable owner;

    /// @notice Number of registered households.
    uint256 public householdCount;

    /// @notice Monotonic identifier of the last executed transfer.
    uint256 public transferCount;

    /// @notice Billing tariff in euro cents per kWh (default: 18 = €0.18/kWh).
    uint256 public tariffCentsPerKWh;

    mapping(uint256 => Household) private _households;

    /// @notice Emitted for every accepted peer-to-peer energy transfer.
    event EnergyTransferred(
        uint256 indexed transferId,
        uint256 indexed sellerId,
        uint256 indexed buyerId,
        uint256 amount,
        uint256 costCents,
        uint256 timestamp
    );

    /// @notice Emitted when the operator updates the billing tariff.
    event TariffUpdated(uint256 previousCents, uint256 newCents);

    error Unauthorized();
    error UnknownHousehold(uint256 householdId);
    error SameHousehold();
    error InvalidAmount();
    error InsufficientBalance(uint256 available, uint256 requested);
    error QuotaExceeded(uint256 quota, uint256 resultingBalance);

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor() {
        owner = msg.sender;
        tariffCentsPerKWh = 18;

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
     * @notice Transfers energy tokens from a seller to a buyer.
     * @dev The contract validates the seller's available balance and the
     *      buyer's quota before updating any state.
     * @return transferId Identifier of the new transfer.
     */
    function transferEnergy(
        uint256 sellerId,
        uint256 buyerId,
        uint256 amount
    ) external onlyOwner returns (uint256 transferId) {
        if (sellerId == buyerId) revert SameHousehold();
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

        // Effects: update both balances before emitting the record.
        seller.balance -= amount;
        buyer.balance += amount;
        transferCount += 1;
        transferId = transferCount;

        // Billing amount in euro cents, rounded to the nearest cent.
        uint256 costCents = (amount * tariffCentsPerKWh + UNIT / 2) / UNIT;

        emit EnergyTransferred(
            transferId,
            sellerId,
            buyerId,
            amount,
            costCents,
            block.timestamp
        );
    }

    /**
     * @notice Updates the tariff used to calculate the billed cost of energy.
     * @param newTariffCentsPerKWh New tariff in euro cents per kWh.
     */
    function setTariff(uint256 newTariffCentsPerKWh) external onlyOwner {
        uint256 previousCents = tariffCentsPerKWh;
        tariffCentsPerKWh = newTariffCentsPerKWh;

        emit TariffUpdated(previousCents, newTariffCentsPerKWh);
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
