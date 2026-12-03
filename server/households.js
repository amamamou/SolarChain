/**
 * The four virtual households of the SolarChain microgrid.
 *
 * Every household has both a photovoltaic array (`capacityKw`) and an
 * electrical load (`baseLoadKw` / `maxLoadKw`). The simulation engine combines
 * these values with a shared daylight curve, roof orientation, household-specific
 * occupancy patterns and short appliance events. Because the ranges overlap,
 * each household can be a seller or a buyer at different moments; no role is
 * assigned in this file.
 *
 * Public wallet metadata only. Signing keys are loaded from the server
 * environment by `server/household-wallets.js` and are never serialised to the
 * browser or exposed by an API response.
 */
export const HOUSEHOLD_DEFINITIONS = [
  {
    id: 'H-01',
    chainId: 1,
    name: 'Aurora House',
    capacityKw: 7.4,
    baseLoadKw: 3.0,
    maxLoadKw: 6.0,
    orientationOffset: 0.04,
    phase: 0.35,
    loadSwing: 0.12,
    applianceChance: 0.045,
    walletEnv: 'HOUSEHOLD_1_PRIVATE_KEY',
    walletAddressEnv: 'HOUSEHOLD_1_ADDRESS',
    // The previous operator address 0x6B3a…f0aF is treated as exposed and is
    // deliberately not reused as an active household identity. A replacement
    // address must be configured in HOUSEHOLD_1_ADDRESS and registered on-chain.
    defaultWalletAddress: null,
    exposedWalletAddress: '0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF',
    walletNote: 'Replacement wallet required: the previous operator key is exposed.',
  },
  {
    id: 'H-02',
    chainId: 2,
    name: 'Helios House',
    capacityKw: 6.6,
    baseLoadKw: 3.4,
    maxLoadKw: 7.0,
    orientationOffset: 0.01,
    phase: 1.7,
    loadSwing: 0.13,
    applianceChance: 0.055,
    walletEnv: 'HOUSEHOLD_2_PRIVATE_KEY',
    walletAddressEnv: 'HOUSEHOLD_2_ADDRESS',
    defaultWalletAddress: '0x3ea5B728C9A719b55839C119320A46b587cc7251',
    walletNote: null,
  },
  {
    id: 'H-03',
    chainId: 3,
    name: 'Cedar House',
    capacityKw: 5.8,
    baseLoadKw: 2.1,
    maxLoadKw: 5.4,
    orientationOffset: -0.02,
    phase: 2.9,
    loadSwing: 0.16,
    applianceChance: 0.05,
    walletEnv: 'HOUSEHOLD_3_PRIVATE_KEY',
    walletAddressEnv: 'HOUSEHOLD_3_ADDRESS',
    defaultWalletAddress: '0x6249502e1c540F6c9842BEC5E08cC8c45c3bfaBe',
    walletNote: null,
  },
  {
    id: 'H-04',
    chainId: 4,
    name: 'Meridian House',
    capacityKw: 5.4,
    baseLoadKw: 3.6,
    maxLoadKw: 7.0,
    orientationOffset: -0.05,
    phase: 4.2,
    loadSwing: 0.11,
    applianceChance: 0.075,
    walletEnv: 'HOUSEHOLD_4_PRIVATE_KEY',
    walletAddressEnv: 'HOUSEHOLD_4_ADDRESS',
    defaultWalletAddress: '0x91D4049103da0c1F2d1B7A44C90a4C304E2566aD',
    walletNote: null,
  },
];

export function householdDefinitionByChainId(chainId) {
  return HOUSEHOLD_DEFINITIONS.find((item) => item.chainId === Number(chainId)) ?? null;
}
