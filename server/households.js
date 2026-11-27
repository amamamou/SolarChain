/**
 * The four virtual households of the SolarChain microgrid.
 *
 * Every household has both a photovoltaic array (`capacityKw`) and an
 * electrical load (`baseLoadKw` / `maxLoadKw`). The simulation engine combines
 * these values with a shared daylight curve, roof orientation, household-specific
 * occupancy patterns and short appliance events. Because the ranges overlap,
 * each household can be a seller or a buyer at different moments; no role is
 * assigned in this file.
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
  },
];
