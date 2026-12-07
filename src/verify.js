import { CONFIG } from './config.js';

/**
 * Independent safety checks for a proposed transfer. The UI shows these next to the
 * Approve button so a human reviewer can see *why* the proposal is safe.
 * @returns {{id:string, label:string, pass:boolean, detail:string}[]}
 */
export function verifyTransfer(transfer, plan) {
  const rowOf = (fid) => plan.rows.find((r) => r.facilityId === fid && r.medicineId === transfer.medicineId);
  const donor = rowOf(transfer.fromFacilityId);
  const recipient = rowOf(transfer.toFacilityId);
  const med = plan.medicineById.get(transfer.medicineId);
  const minShelf = Math.min(...transfer.lines.map((l) => l.expiryDay - transfer.arrivalDay));
  const inboundIds = new Set(transfer.lines.map((l) => `${l.batchId}>${transfer.toFacilityId}`));
  const wasted = recipient.after.waste.some((w) => inboundIds.has(w.batchId));
  const donorSafe = donor.after.stockoutDay === null || donor.after.stockoutDay > med.leadTimeDays;
  const beforeOut = recipient.stockoutDay;

  return [
    {
      id: 'distance',
      label: 'Within transport range',
      pass: transfer.distanceKm <= CONFIG.MAX_TRANSFER_KM,
      detail: `${transfer.distanceKm} km (limit ${CONFIG.MAX_TRANSFER_KM} km)`,
    },
    {
      id: 'arrival',
      label: 'Arrives before stock-out',
      pass: beforeOut === null || transfer.arrivalDay < beforeOut,
      detail: `Arrives day ${transfer.arrivalDay}; recipient runs out in ${beforeOut === null ? 'n/a' : beforeOut.toFixed(1) + ' days'}`,
    },
    {
      id: 'shelf',
      label: 'Enough shelf life on arrival',
      pass: minShelf >= CONFIG.MIN_SHELF_LIFE_DAYS,
      detail: `${minShelf} days left (minimum ${CONFIG.MIN_SHELF_LIFE_DAYS})`,
    },
    {
      id: 'usable',
      label: 'Recipient can use every unit before expiry',
      pass: !wasted,
      detail: wasted ? 'Some units would expire unused' : 'No projected waste from this shipment',
    },
    {
      id: 'donor',
      label: 'Donor keeps enough stock for itself',
      pass: donorSafe,
      detail: donorSafe
        ? 'Donor stays above its own lead-time cover'
        : `Donor would run out in ${donor.after.stockoutDay.toFixed(1)} days`,
    },
  ];
}
