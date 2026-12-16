const fields = {
  text: (name, label) => ({ name, label, type: 'text' }),
  date: (name, label) => ({ name, label, type: 'date' }),
  time: (name, label) => ({ name, label, type: 'time' }),
  amount: (name, label) => ({ name, label, type: 'number', min: 0.01, max: 100000, step: 0.01 }),
  employee: { name: 'employee', label: 'Pekerja contoh', type: 'employee' }
};

const { text, date, time, amount, employee } = fields;
const approval = [
  { from: 'Menunggu', roles: ['manager', 'hr'], to: 'Diluluskan', label: 'Lulus' },
  { from: 'Menunggu', roles: ['manager', 'hr'], to: 'Ditolak', label: 'Tolak' }
];

export const workflows = {
  syif: {
    title: 'Jadual syif', description: 'HR menjadualkan satu syif setiap pekerja bagi setiap tarikh.',
    create: ['hr'], initial: 'Dijadualkan', selfOnly: true, unique: ['employee', 'date'],
    fields: [employee, date('date', 'Tarikh syif'), text('site', 'Cawangan'), time('start', 'Waktu mula'), time('end', 'Waktu tamat')]
  },
  'lebih-masa': {
    title: 'Kerja lebih masa', description: 'Pekerja merekod tempoh kerja. Pengurus atau HR menyemak sebelum dimasukkan ke draf payroll.',
    create: ['employee'], initial: 'Menunggu', selfOnly: true, transitions: approval, payrollField: 'overtimeSen',
    fields: [date('date', 'Tarikh kerja'), time('start', 'Waktu mula'), time('end', 'Waktu tamat'), amount('amount', 'Amaun contoh (RM)'), text('detail', 'Sebab')]
  },
  'keluar-pejabat': {
    title: 'Keluar pejabat', description: 'Permohonan masa keluar semasa waktu kerja.',
    create: ['employee'], initial: 'Menunggu', selfOnly: true, transitions: approval,
    fields: [date('date', 'Tarikh'), time('start', 'Waktu keluar'), time('end', 'Waktu kembali'), text('detail', 'Sebab')]
  },
  'tuntutan-wang': {
    title: 'Tuntutan perbelanjaan', description: 'Kelulusan Finance memasukkan tuntutan contoh ke draf payroll bagi bulan berkaitan.',
    create: ['employee'], initial: 'Menunggu', selfOnly: true, payrollField: 'claimSen',
    transitions: [
      { from: 'Menunggu', roles: ['manager', 'hr'], to: 'Menunggu Finance', label: 'Sokong' },
      { from: 'Menunggu', roles: ['manager', 'hr'], to: 'Ditolak', label: 'Tolak' },
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Diluluskan', label: 'Lulus' },
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Ditolak', label: 'Tolak' }
    ],
    fields: [date('date', 'Tarikh resit'), text('detail', 'Butiran perbelanjaan'), amount('amount', 'Amaun contoh (RM)'), text('reference', 'Nombor resit contoh')]
  },
  takwim: {
    title: 'Takwim pasukan', description: 'Acara dan cuti yang diluluskan bagi syarikat terpilih.',
    create: ['hr', 'manager'], initial: 'Diterbitkan',
    fields: [date('date', 'Tarikh acara'), text('title', 'Nama acara'), text('site', 'Lokasi')]
  },
  hebahan: {
    title: 'Hebahan', description: 'HR menyimpan draf dan menerbitkan hebahan kepada syarikat terpilih.',
    create: ['hr'], initial: 'Draf', publishedOnly: true,
    transitions: [{ from: 'Draf', roles: ['hr'], to: 'Diterbitkan', label: 'Terbit' }],
    fields: [text('title', 'Tajuk hebahan'), text('detail', 'Mesej')]
  },
  baucar: {
    title: 'Baucar bayaran', description: 'HR menyediakan baucar contoh dan Finance membuat keputusan.',
    create: ['hr'], initial: 'Menunggu Finance', employeeHidden: true,
    transitions: [
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Diluluskan', label: 'Lulus' },
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Ditolak', label: 'Tolak' }
    ],
    fields: [employee, date('date', 'Tarikh'), text('detail', 'Tujuan'), amount('amount', 'Amaun contoh (RM)')]
  },
  pendahuluan: {
    title: 'Pendahuluan gaji', description: 'Permohonan dan keputusan contoh. Pindahan wang memerlukan integrasi berasingan.',
    create: ['employee'], initial: 'Menunggu Finance', selfOnly: true,
    transitions: [
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Diluluskan', label: 'Lulus' },
      { from: 'Menunggu Finance', roles: ['finance'], to: 'Ditolak', label: 'Tolak' }
    ],
    fields: [date('date', 'Tarikh diperlukan'), amount('amount', 'Amaun contoh (RM)'), text('detail', 'Tujuan')]
  },
  prestasi: {
    title: 'Prestasi & penilaian', description: 'Pengurus merekod sasaran dan catatan. Pekerja melihat penilaian sendiri selepas HR menerbitkannya.',
    create: ['manager', 'hr'], initial: 'Draf', selfOnly: true, publishedOnly: true,
    transitions: [{ from: 'Draf', roles: ['hr'], to: 'Diterbitkan', label: 'Terbit' }],
    fields: [employee, date('date', 'Tarikh semakan'), text('title', 'Sasaran'), text('detail', 'Penilaian contoh')]
  },
  surat: {
    title: 'Surat pekerja', description: 'Sediakan surat ringkas DMR untuk semakan HR dan paparan pekerja.',
    create: ['hr'], initial: 'Draf', selfOnly: true, publishedOnly: true,
    transitions: [{ from: 'Draf', roles: ['hr'], to: 'Diterbitkan', label: 'Terbit' }],
    fields: [employee, date('date', 'Tarikh surat'), text('title', 'Perkara'), text('detail', 'Kandungan surat contoh')]
  },
  'perjalanan-pekerja': {
    title: 'Perjalanan pekerja', description: 'Jejak tugasan kemasukan, perkembangan dan penamatan pekerja.',
    create: ['hr', 'manager'], initial: 'Belum selesai', selfOnly: true,
    transitions: [{ from: 'Belum selesai', roles: ['hr', 'manager'], to: 'Selesai', label: 'Tandakan selesai' }],
    fields: [employee, date('date', 'Tarikh sasaran'), text('title', 'Tugasan'), text('detail', 'Butiran')]
  },
  organisasi: {
    title: 'Struktur organisasi', description: 'Susun jabatan, ketua dan cawangan mengikut syarikat.',
    create: ['hr'], initial: 'Aktif', unique: ['title', 'site'],
    fields: [text('title', 'Jabatan'), text('site', 'Cawangan'), { ...employee, label: 'Ketua jabatan' }]
  }
};

export function recordList(company, module, role) {
  const config = workflows[module];
  const records = company.records[module] ?? [];
  if (role !== 'employee') return records;
  if (config.employeeHidden) return [];
  return records.filter(record =>
    (!config.selfOnly || record.employee === company.currentEmployee) &&
    (!config.publishedOnly || record.status === 'Diterbitkan')
  );
}

export function addRecord(company, module, role, input) {
  const config = Object.hasOwn(workflows, module) ? workflows[module] : null;
  if (!config?.create.includes(role)) return 'Peranan ini tidak boleh menambah rekod.';
  const records = company.records[module] ?? [];
  const record = { id: records.length + 1, status: config.initial };
  if (role === 'employee') record.employee = company.currentEmployee;
  for (const field of config.fields) {
    const value = String(input.get(field.name) ?? '').trim();
    if (!value || value.length > 240) return 'Lengkapkan semua medan.';
    if (field.type === 'employee' && !company.employees.some(item => item.id === value)) return 'Pekerja bukan dalam syarikat ini.';
    if (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) return 'Masukkan tarikh yang sah.';
    if (field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return 'Masukkan masa yang sah.';
    if (field.type === 'number') {
      const amount = Number(value);
      if (!/^\d+(?:\.\d{1,2})?$/.test(value) || amount < field.min || amount > field.max) return 'Amaun di luar julat.';
      record[field.name] = Math.round(amount * 100);
    } else record[field.name] = value;
  }
  if (record.start === record.end && record.start) return 'Waktu mula dan tamat perlu berbeza.';
  if (module === 'keluar-pejabat' && record.end < record.start) return 'Waktu kembali perlu selepas waktu keluar.';
  if (config.unique && records.some(item => config.unique.every(field => item[field] === record[field]))) return 'Rekod untuk pilihan ini sudah ada.';
  if (config.payrollField && company.payroll?.period === record.date.slice(0, 7)) return 'Payroll bulan ini sudah dijana. Masukkan pelarasan dalam tempoh terbuka.';
  company.records[module] = [...records, record];
  audit(company, module, role, record);
  return null;
}

export function availableTransitions(module, record, role) {
  return (workflows[module].transitions ?? []).filter(item => item.from === record.status && item.roles.includes(role));
}

export function updateRecord(company, module, role, id, status) {
  if (!Object.hasOwn(workflows, module)) return false;
  const record = (company.records[module] ?? []).find(item => item.id === id);
  if (!record || !availableTransitions(module, record, role).some(item => item.to === status)) return false;
  if (workflows[module].payrollField && status === 'Diluluskan' && company.payroll?.period === record.date.slice(0, 7)) return false;
  record.status = status;
  audit(company, module, role, record);
  return true;
}

export function audit(company, module, role, record) {
  company.audit.push({ module, role, id: record.id, status: record.status, time: new Date() });
}

export function payrollInputs(company, employee, period) {
  const result = { overtimeSen: 0, claimSen: 0 };
  for (const [module, config] of Object.entries(workflows)) {
    if (!config.payrollField) continue;
    result[config.payrollField] = (company.records[module] ?? [])
      .filter(record => record.employee === employee && record.status === 'Diluluskan' && record.date.slice(0, 7) === period)
      .reduce((total, record) => total + record.amount, 0);
  }
  return result;
}
