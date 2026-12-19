# DMR HR & Payroll

Demo DMR360HR untuk semakan awal aliran kerja. Dua syarikat dan semua data pekerja ialah rekaan. Data demo berada dalam memori halaman dan diset semula apabila halaman dimuat semula. Pemilih peranan membolehkan aliran HR, Finance dan pekerja diuji menggunakan sesi yang sama.

## Cuba demo

Hidangkan folder `public` melalui pelayan web, contohnya `python3 -m http.server 8000 --directory public`. Buka aplikasi melalui URL pelayan. Jalankan `npm run check` dan `npm test` untuk semakan kod dan aliran payroll simulasi.

1. Pilih Meridian Niaga dan peranan Pekerja. Rekod kehadiran dan hantar permohonan contoh.
2. Tukar ke HR untuk semak permohonan. Pada Payroll, jana draf dan hantar kepada Finance.
3. Tukar ke Finance untuk meluluskan payroll. Tukar semula ke HR untuk menutup contoh.
4. Pilih Pekerja untuk menyemak slip contoh. Pilih Nusa Digital untuk memeriksa rekod simulasi yang berasingan.

## Penyediaan penyedia awan

| Penyedia | Konfigurasi |
| --- | --- |
| GitHub | Simpan demo dan konfigurasi projek. Simpan kod sistem dalaman dalam repositori persendirian sebelum kerja produksi. |
| Netlify | Import repositori GitHub untuk demo. Direktori penerbitan ialah `public`, tanpa arahan binaan. |
| Firebase | Sediakan projek UAT khusus dengan Authentication dan Firestore, serta projek Production yang berasingan apabila sedia. Gunakan `firebase deploy --only firestore:rules --project <PROJECT_ID_UAT>` selepas menguji peraturan dalam emulator. |
| Hostinger | Tambah subdomain UAT yang dipersetujui melalui Domain management di Netlify. Di zon DNS Hostinger, gunakan nilai CNAME yang ditunjukkan Netlify dan semak HTTPS aktif. |

## Dashboard Firebase UAT

Buka `/akses-awan.html`. Owner UAT boleh pilih dua syarikat simulasi, menyemak ahli dan kehadiran serta membaca permohonan. Ahli aktif dengan e-mel disahkan dan medan `role: "employee"` boleh merekod Clock In dan Clock Out dari dashboard dengan kamera depan, membaca 10 sesi terkini, serta menghantar cuti dan tuntutan. Ahli aktif dengan e-mel disahkan dan `role: "hr"` boleh menyemak rekod dan memberi keputusan permohonan. Sediakan keahlian melalui konsol pentadbir Firebase di `companies/{companyId}/members/{uid}` dengan `active: true`, peranan dan `displayName` jika ada.

Setiap sesi menyimpan dua swafoto JPEG terhad kepada 90 KB setiap satu sebagai lampiran Firestore pada dokumen syif UAT. Permulaan dan penutupan syif menggunakan masa pelayan dan kemas kini atomik. Gunakan akaun dan bukti simulasi sahaja dalam projek ini. Payroll dan modul lain pada halaman utama masih menggunakan data demo dalam memori.

Sebelum penerbitan, uji peraturan emulator dengan akaun simulasi Owner, HR dan dua pekerja berlainan syarikat. Uji dua permintaan Clock In serentak, Clock Out, capaian rentas syarikat, kehadiran tanpa gambar, cuti dan tuntutan. Selepas peraturan diterbitkan, ulang ujian di UAT melalui HTTPS.

### Dashboard pekerja dan majikan

Di halaman akses awan, pekerja disahkan menggunakan dashboard Kerja Hari Ini. Owner UAT dan HR membuka Pusat Kawalan Majikan. Pilih pekerja simulasi untuk semak cuti, OT dan tuntutan, tugaskan arahan, tetapkan KPI atau terbitkan satu slip simulasi bagi setiap bulan. Pekerja boleh mengesahkan arahan dan merekod catatan hasil. Akses modul ini dikawal melalui Firestore Rules dan memerlukan versi peraturan yang sepadan.

Slip UAT menggunakan gaji kasar dan potongan yang diisi oleh majikan. Pekerja boleh membuka slip sendiri dan menggunakan fungsi Cetak / Simpan PDF. Draf dan pengiraan payroll berkanun kekal di luar aliran slip UAT ini.


## Firebase Production

Firebase Production menggunakan projek `dmr360-hr-production` dengan peraturan dalam `firestore.production.rules`. Binaan statik biasa kekal UAT. Untuk menguji binaan Production, tetapkan arahan binaan Netlify kepada `node scripts/configure-firebase.mjs` dan tetapkan `DMR_HR_DEPLOY_ENV=production` dan `DMR_HR_PRODUCTION_WEB_API_KEY` pada konteks yang menyasarkan projek Production. Jika Netlify mengesan konfigurasi web Firebase sebagai rahsia, sahkan sekatan API bagi kunci web dan gunakan pengecualian khusus untuk nilai konfigurasi tersebut. Simpan pengimbasan rahsia lain.

Akaun Production perlu mengesahkan emel dan mempunyai keahlian aktif dengan peranan `owner`, `hr` atau `employee` di bawah syarikat sendiri. Fahami kelulusan keahlian di Firebase sebagai pemberian akses kepada data HR. Untuk ujian berhos, gunakan akaun simulasi dan data rekaan dalam syarikat `sherwanis-simulasi`. Slip dalam dashboard ini kekal slip simulasi.


### Super Admin DMR HR

`/platform-admin.html` menggunakan Firebase Production. Selepas akaun pemilik mengesahkan emel, pentadbir Firebase boleh mewujudkan `platformAdmins/{firebaseAuthUid}` dengan `active: true` untuk UID yang diluluskan. Akaun majikan biasa kekal menggunakan dashboard syarikat. Panel platform boleh membaca direktori syarikat tanpa akses terus kepada rekod HR pekerja.

Pelan menyimpan harga dalam sen, kitaran bil, status dan ciri. Langganan menyimpan salinan harga dan ciri pada waktu pakej dipilih. Selepas langganan ditetapkan, status, tarikh tamat dan ciri mengawal tindakan tulis modul HR di Firestore. Rekod terdahulu kekal boleh dibaca oleh peranan yang berkenaan, dan pekerja boleh menamatkan syif yang telah dibuka. Bayaran direkod secara manual mengikut rujukan unik bagi setiap syarikat. Rekod bayaran hanya boleh ditambah melalui panel dan tidak mengaktifkan langganan secara automatik.

Untuk menguji kawalan platform dalam emulator, jalankan `firebase emulators:exec --config firebase.production.json --only auth,firestore --project dmr360-hr-production 'node scripts/check-platform-rules.mjs'`. Uji menggunakan Sherwanis · Data simulasi sebelum memberi akses pada data pelanggan sebenar.


## Fasa produk

- UAT HR. Sediakan onboarding syarikat dan import pekerja CSV dengan pratonton, akses mengikut syarikat, peranan HR/Finance/pengurus/pekerja, dokumen pekerja, cuti, tuntutan dan kehadiran mengikut lokasi atau syif.
- UAT Payroll. Tambah snapshot data sumber, peraturan gaji berkuat kuasa mengikut tempoh, semakan ralat, kelulusan oleh pengguna berasingan, kunci kitaran, audit, slip pekerja serta eksport bank dan berkanun. Uji pengiraan dan fail eksport menggunakan senario rasmi sebelum digunakan untuk payroll sebenar.
- Integrasi. Padankan jurnal dengan DMR360 Accounting. Tambah pengeksportan jurnal, padanan bayaran dengan penyata dan laporan kumpulan mengikut akses entiti.
- Langganan. Semak harga Asas RM49/10 pekerja, Payroll RM99/15 pekerja, Bisnes RM199/30 pekerja sebulan dan Kumpulan melalui sebut harga. Pemadanan ciri dan had perlu dikuatkuasakan di pelayan sebelum langganan dibuka.

## Rujukan pasaran awam

- [MySyarikat di Google Play](https://play.google.com/store/apps/details?id=com.mysyarikat.app1)
- [MySyarikat Helpdesk: geofencing](https://help.mysyarikat.com/en/article/version-30-how-to-setupdate-radius-location-in-the-attendance-location-section-update-attendance-location-5g70h1/)
- [MySyarikat Helpdesk: payroll](https://help.mysyarikat.com/en/article/version-30-how-to-rungenerate-payroll-in-the-mysyarikat-system-qb2z4s/)
- [MySyarikat Helpdesk: fail bank](https://help.mysyarikat.com/en/article/versi-30-bank-file-pada-payroll-payroll-bank-file-dalam-sistem-mysyarikat-h9l5xf/)

## Liputan modul UAT dan kerja berbaki

Rujukan inventori ialah [kategori Helpdesk MySyarikat](https://help.mysyarikat.com/en/). DMR menggunakan antara muka sendiri dan aliran Pengurus/HR, Finance dan pekerja. UAT menggunakan data rekaan dalam memori pelayar.

| Keluarga modul | Tersedia di UAT | Kerja berbaki |
| --- | --- | --- |
| Pekerja, organisasi, perjalanan dan surat | Direktori, cawangan/jabatan, tugasan perjalanan, draf dan penerbitan surat | Profil penuh, import, carta hierarki, templat dan dokumen |
| Kehadiran, jadual dan laporan masa | Masuk/keluar, pasangan sesi dan jadual syif semasa | GPS, radius lokasi, swafoto, lewat/awal, pembetulan, hari rehat dan rehat syif |
| Cuti, keluar pejabat, lebih masa dan tuntutan | Tarikh cuti, semakan bertindih, kelulusan, dua semakan tuntutan dan snapshot payroll | Polisi serta baki cuti, had masa keluar, kadar lebih masa, lampiran dan peraturan potong gaji |
| Payroll, baucar dan pendahuluan | Draf dan kelulusan mengikut peranan simulasi, slip contoh, baucar dan keputusan pendahuluan | Caruman dan PCB, fail bank, pembayaran, EA/E, penutupan bulanan berulang serta jurnal DMR360 Accounting |
| Takwim, hebahan dan prestasi | Acara, takwim cuti, penerbitan hebahan, sasaran dan hasil penilaian | Kalendar cuti umum, pemberitahuan, penilaian berjadual dan aplikasi mudah alih |
| Tetapan, syarikat dan langganan | Pemilih syarikat/peranan demo dan halaman pakej | Firebase Authentication, peranan pelayan, data awan, pemisahan multi-syarikat yang diuji, rujukan, langganan dan penguatkuasaan kuota |

Di UAT, Finance menyemak tuntutan yang sudah disokong oleh Pengurus atau HR. Tuntutan dan lebih masa yang diluluskan direkodkan dalam snapshot draf payroll mengikut bulan dan syarikat. Jejak audit hanya untuk UAT. Akses sebenar perlu dikuatkuasakan di backend.
