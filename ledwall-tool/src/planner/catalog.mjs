// Equipment catalog. EVERY figure carries provenance so the UI never presents a guess as fact.
//   verified   = stated in a vendor/distributor source we read
//   derived    = computed from verified figures (e.g. total / ports)
//   unverified = taken from a third-party planner or an assumption; shown with a warning
// Third-party source: samandrsn/ledwalltool Catalog.swift (MIT, (c) 2026 Sam Anderson). Its own disclaimer says figures may be wrong.
export const PROV = { verified: 'verified', derived: 'derived', unverified: 'unverified' };

const px650 = { value: 650000, status: PROV.derived, note: 'total capacity / ports = 650,000 for VX400/600/1000/2000 Pro; no source states the per-port figure directly' };
export const PROCESSORS = {
  novaVX400Pro:  { vendor: 'NovaStar', name: 'VX400 Pro',  directPorts: 4,  maxPixels: 2_600_000,  maxInputW: 4096, maxInputH: 2160, portPixels: px650, halfAbove8Bit: true },
  novaVX600Pro:  { vendor: 'NovaStar', name: 'VX600 Pro',  directPorts: 6,  maxPixels: 3_900_000,  maxInputW: 4096, maxInputH: 2160, portPixels: px650, halfAbove8Bit: true },
  novaVX1000Pro: { vendor: 'NovaStar', name: 'VX1000 Pro', directPorts: 10, maxPixels: 6_500_000,  maxInputW: 4096, maxInputH: 2160, portPixels: px650, halfAbove8Bit: true },
  novaVX2000Pro: { vendor: 'NovaStar', name: 'VX2000 Pro', directPorts: 20, maxPixels: 13_000_000, maxInputW: 4096, maxInputH: 2160, portPixels: px650, halfAbove8Bit: true },
};
// Provenance of the non-derived fields above.
export const PROCESSOR_PROVENANCE = {
  directPorts: { status: PROV.verified, note: 'ports: 4/6/10/20 corroborated by several distributor listings' },
  maxPixels: { status: PROV.verified, note: '2.6M/3.9M/6.5M/13M corroborated by distributor listings' },
  maxInput: { status: PROV.unverified, note: '4096x2160 comes from the third-party planner; not confirmed in any source we could read' },
  halfAbove8Bit: { status: PROV.unverified, note: 'capacity halving above 8-bit comes from the third-party planner; not confirmed' },
};

export function processorSpec(model, profile) {
  const s = PROCESSORS[model];
  if (!s) return null;
  return { ...s, portPixels: s.portPixels.value };
}
export const VOLTS = { '120': 120, '208': 208, '230': 230, '240': 240 };
