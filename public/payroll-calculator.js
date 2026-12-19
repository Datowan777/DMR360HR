export function ringgitToSen(value) {
  if (value === '') return 0;
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) throw new Error('Masukkan amaun RM yang sah.');
  const [ringgit, fraction = ''] = String(value).split('.');
  const sen = Number(ringgit) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(sen) || sen > 100000000) throw new Error('Amaun gaji melebihi had.');
  return sen;
}

// Standard KWSP Part A and SIP Act 800 schedule for eligible Malaysian staff
// aged 18–59, on ordinary monthly wages with no bonus or special rates.
export function monthlyPayroll({ period, grossSen, epfWageSen, sipWageSen, advanceSen, otherSen }) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period < '2025-10') {
    throw new Error('Pilih bulan gaji Oktober 2025 atau selepasnya.');
  }
  if (grossSen <= 0 || epfWageSen < 100000 || epfWageSen > grossSen || sipWageSen > grossSen || sipWageSen <= 0) {
    throw new Error('Semak gaji kasar dan asas caruman. Pengiraan KWSP automatik ini menyokong asas caruman RM1,000 ke atas.');
  }
  const step = epfWageSen <= 500000 ? 2000 : 10000;
  const epfBand = epfWageSen > 2000000 ? epfWageSen : Math.ceil(epfWageSen / step) * step;
  const epfEmployeeSen = Math.ceil(epfBand * 11 / 10000) * 100;
  const epfEmployerSen = Math.ceil(epfBand * (epfWageSen <= 500000 ? 13 : 12) / 10000) * 100;
  const smallSipBands = [[3000, 5], [5000, 10], [7000, 15], [10000, 20], [14000, 25], [20000, 35]];
  const sipEmployeeSen = smallSipBands.find(([limit]) => sipWageSen <= limit)?.[1]
    ?? Math.ceil(Math.min(sipWageSen, 600000) / 10000) * 20 - 10;
  const deductionsSen = epfEmployeeSen + sipEmployeeSen + advanceSen + otherSen;
  if (deductionsSen > grossSen) throw new Error('Jumlah potongan melebihi gaji kasar.');
  return { period, grossSen, deductionsSen, epfWageSen, sipWageSen, epfEmployeeSen, epfEmployerSen,
    sipEmployeeSen, sipEmployerSen: sipEmployeeSen, advanceSen, otherSen };
}
