const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');

// Import Konfigurasi Database & Seluruh Model Profil
const sequelize = require('./config/database');
const { User, Admin, Guru, Siswa, Kepsek, Kelas, MataPelajaran, PenugasanGuru, Nilai } = require('./models');

const app = express();
app.use(cors());

// Memperbesar batas JSON
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const SECRET_KEY = "kunci_rahasia_siakad_super_aman";

// ==========================================
// SINKRONISASI DATABASE & AUTO-SEEDING
// ==========================================
// Beri jeda 3 detik agar database siap menerima koneksi (mencegah ECONNREFUSED)
setTimeout(() => {
  sequelize.sync({ alter: true })
    .then(async () => {
      console.log('✅ Database tersinkronisasi sempurna dengan Sequelize ORM.');
      const adminExist = await User.findOne({ where: { username: 'admin' } });

      if (!adminExist) {
        const newAdmin = await User.create({
          username: 'admin',
          password: 'password123',
          role: 'admin'
        });

        await Admin.create({
          userId: newAdmin.id,
          name: 'Super Admin'
        });

        console.log('🌱 AUTO-SEED: Akun Admin berhasil dibuat.');
        console.log('➡️ Login: admin | Pass: password123');
      }
    })
    .catch(err => console.error('❌ Gagal sinkronisasi database:', err));
}, 3000);

// ==========================================
// MIDDLEWARE SATPAM JWT
// ==========================================
const verifyToken = (req, res, next) => {
  const bearerHeader = req.headers['authorization'];
  if (typeof bearerHeader !== 'undefined') {
    const token = bearerHeader.split(' ')[1];
    jwt.verify(token, SECRET_KEY, (err, decoded) => {
      if (err) return res.status(403).json({ message: "Sesi habis. Silakan login kembali." });
      req.user = decoded;
      next();
    });
  } else {
    res.status(403).json({ message: "Akses ditolak! Token tidak ditemukan." });
  }
};


// ==========================================
// 1. API AUTENTIKASI & DASHBOARD
// ==========================================
app.post('/api/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;

    const user = await User.findOne({
      include: [
        { model: Admin }, { model: Guru }, { model: Siswa }, { model: Kepsek }
      ],
      where: {
        password: password,
        [Op.or]: [
          { username: identifier },
          { '$Siswa.nisn$': identifier },
          { '$Guru.nip$': identifier },
          { '$Kepsek.nip$': identifier }
        ]
      }
    });

    if (user) {
      const userData = user.toJSON();
      let profil = {};
      if (userData.role === 'admin' && userData.Admin) profil = userData.Admin;
      if (userData.role === 'guru' && userData.Guru) profil = userData.Guru;
      if (userData.role === 'siswa' && userData.Siswa) profil = userData.Siswa;
      if (userData.role === 'kepsek' && userData.Kepsek) profil = userData.Kepsek;

      const finalUser = {
        id: userData.id, 
        username: userData.username,
        role: userData.role,
        ...profil
      };

      const token = jwt.sign({ id: finalUser.id, role: finalUser.role }, SECRET_KEY, { expiresIn: '8h' });
      res.json({ message: "Login Berhasil", token, user: finalUser });
    } else {
      res.status(401).json({ message: "Username/NISN/NIP atau Password salah!" });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dashboard/stats', verifyToken, async (req, res) => {
  try {
    const [admin, kepsek, guru, siswa] = await Promise.all([
      User.count({ where: { role: 'admin' } }),
      User.count({ where: { role: 'kepsek' } }),
      User.count({ where: { role: 'guru' } }),
      User.count({ where: { role: 'siswa' } })
    ]);
    res.json({ admin, kepsek, guru, siswa });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// ==========================================
// 2. API MASTER DATA PENGGUNA (CRUD)
// ==========================================
app.get('/api/users', verifyToken, async (req, res) => {
  const allowedRoles = ['admin', 'kepsek', 'guru'];
  if (!allowedRoles.includes(req.user.role)) return res.status(403).json({ message: "Akses Ditolak!" });

  try {
    const users = await User.findAll({
      include: [
        { model: Admin },
        { model: Kepsek },
        { model: Guru },
        { 
          model: Siswa, 
          // Mengambil nama kelas lewat relasi yang ada di models/index.js
          include: [{ model: Kelas, as: 'Kelas', attributes: ['nama_kelas'] }] 
        }
      ],
      order: [['role', 'ASC']]
    });

    const formattedUsers = users.map(u => {
      const userData = u.get({ plain: true }); 
      let profilRaw = {};

      if (userData.role === 'admin') profilRaw = userData.Admin || {};
      if (userData.role === 'guru') profilRaw = userData.Guru || {};
      if (userData.role === 'kepsek') profilRaw = userData.Kepsek || {};
      if (userData.role === 'siswa') profilRaw = userData.Siswa || {};

      // PEMBERSIHAN ID (Penyembuh error "Data tidak ditemukan" saat menghapus)
      const profilBersih = { ...profilRaw };
      const idProfilAsli = profilBersih.id;
      delete profilBersih.id; 

      return {
        ...profilBersih,
        id: userData.id, // Mutlak menggunakan ID tabel User
        id_profil_internal: idProfilAsli,
        username: userData.username,
        role: userData.role,
        nama_kelas: (userData.role === 'siswa' && profilRaw.Kelas) ? profilRaw.Kelas.nama_kelas : null
      };
    });

    res.json(formattedUsers);
  } catch (error) {
    console.error("❌ ERROR API USERS:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });
  const t = await sequelize.transaction();

  try {
    // 🔥 PERBAIKAN: Menambahkan 'jenis_kelamin' dan 'no_wa' ke dalam destructuring req.body
    const { name, username, password, role, nisn, nip, id_kelas, mata_pelajaran, jenis_kelamin, no_wa } = req.body;
    const finalUsername = (role === 'siswa') ? nisn : username;

    const newUser = await User.create({ username: finalUsername, password, role }, { transaction: t });

    // 🔥 PERBAIKAN: Memasukkan variabel yang tepat ke dalam perintah .create()
    if (role === 'admin') await Admin.create({ userId: newUser.id, name }, { transaction: t });
    else if (role === 'kepsek') await Kepsek.create({ userId: newUser.id, name, nip, jenis_kelamin, no_wa }, { transaction: t });
    else if (role === 'guru') await Guru.create({ userId: newUser.id, name, nip, spesialisasi: mata_pelajaran, jenis_kelamin, no_wa }, { transaction: t });
    else if (role === 'siswa') await Siswa.create({ userId: newUser.id, name, nisn, jenis_kelamin, id_kelas: id_kelas || null }, { transaction: t });

    await t.commit();
    res.json({ message: "Pengguna berhasil didaftarkan!" });
  } catch (error) {
    await t.rollback();
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ message: "Data Unik (Username/NISN/NIP) sudah terdaftar." });
    }
    res.status(500).json({ error: error.message });
  }
});

// Mengedit Data Siswa (Termasuk Kenaikan/Pindah Kelas & Password)
app.put('/api/users/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });
  const t = await sequelize.transaction();

  try {
    const userId = req.params.id;
    const { name, nisn, jenis_kelamin, id_kelas, status_siswa, password } = req.body;

    const userTarget = await User.findByPk(userId);
    if (!userTarget) throw new Error("User tidak ditemukan.");

    if (password) await User.update({ password }, { where: { id: userId }, transaction: t });

    if (userTarget.role === 'siswa') {
      await Siswa.update(
        { name, nisn, jenis_kelamin, id_kelas: id_kelas || null, status_siswa },
        { where: { userId: userId }, transaction: t }
      );
    }

    await t.commit();
    res.json({ message: "Data berhasil diperbarui!" });
  } catch (error) {
    await t.rollback();
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/users/:id', verifyToken, async (req, res) => {
  try {
    const deleted = await User.destroy({ where: { id: req.params.id } });
    if (!deleted) return res.status(404).json({ message: "Data tidak ditemukan." });
    res.status(200).json({ message: "Data berhasil dihapus selamanya." });
  } catch (error) {
    res.status(500).json({ message: "Gagal menghapus data dari database.", detail: error.message });
  }
});

app.put('/api/admin/guru/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });
  const t = await sequelize.transaction();
  try {
    const { name, nip, jenis_kelamin, no_wa, password } = req.body;
    const userId = req.params.id;

    if (password) await User.update({ password }, { where: { id: userId }, transaction: t });
    await Guru.update({ name, nip, jenis_kelamin, no_wa }, { where: { userId: userId }, transaction: t });

    await t.commit();
    res.json({ message: "Data guru berhasil diperbarui!" });
  } catch (error) {
    await t.rollback();
    res.status(500).json({ error: error.message });
  }
});


// ==========================================
// 3. API KELAS & PENUGASAN
// ==========================================
app.get('/api/kelas', verifyToken, async (req, res) => {
  try {
    const kelasData = await Kelas.findAll({
      include: [
        { model: Guru, as: 'WaliKelas', attributes: ['name', 'nip'] },
        // PENYEMBUH ERROR 500: Pemanggilan menggunakan as: 'DaftarSiswa' 
        { 
          model: Siswa, 
          as: 'DaftarSiswa' 
        }, 
        {
          model: PenugasanGuru, as: 'Penugasan',
          include: [
            { model: Guru, as: 'Guru', attributes: ['name'] },
            { model: MataPelajaran, as: 'MataPelajaran', attributes: ['nama_mapel'] }
          ]
        }
      ]
    });
    res.json(kelasData);
  } catch (error) {
    console.error("❌ ERROR API KELAS:", error);
    res.status(500).json({ error: "Gagal mengambil data kelas." });
  }
});

app.post('/api/kelas', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Hanya Admin." });
  try {
    const { nama_kelas } = req.body;
    const existingKelas = await Kelas.findOne({ where: { nama_kelas } });
    if (existingKelas) return res.status(400).json({ message: "Nama kelas sudah terdaftar." });

    const newKelas = await Kelas.create({ nama_kelas });
    res.json({ message: "Kelas berhasil dibuat!", data: newKelas });
  } catch (error) {
    res.status(500).json({ message: "Terjadi kesalahan pada server saat membuat kelas." });
  }
});

app.put('/api/kelas/:id_kelas/penugasan', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Hanya Admin!" });
  const { id_kelas } = req.params;
  const { wali_kelas_id, penugasan_mapel } = req.body;
  const t = await sequelize.transaction();

  try {
    await Kelas.update({ id_wali_kelas: wali_kelas_id || null }, { where: { id: id_kelas }, transaction: t });
    await PenugasanGuru.destroy({ where: { id_kelas }, transaction: t });

    if (penugasan_mapel && penugasan_mapel.length > 0) {
      const dataToInsert = penugasan_mapel.map(p => ({ id_kelas, id_guru: p.id_guru, id_mapel: p.id_mapel }));
      await PenugasanGuru.bulkCreate(dataToInsert, { transaction: t });
    }

    await t.commit();
    res.json({ message: "Penugasan kelas berhasil diperbarui!" });
  } catch (error) {
    await t.rollback();
    res.status(500).json({ error: "Terjadi kesalahan saat menyimpan penugasan." });
  }
});


// ==========================================
// 4. API AKADEMIK & NILAI
// ==========================================
app.post('/api/nilai/bulk', verifyToken, async (req, res) => {
  if (req.user.role !== 'guru' && req.user.role !== 'admin') return res.status(403).json({ message: "Akses ditolak." });
  const { id_kelas, id_mapel, semester, data_nilai } = req.body;

  try {
    const dataUntukDisimpan = data_nilai.map(item => ({
      id_siswa: item.id_siswa, id_kelas, id_mapel, semester,
      nilai_harian: item.nilai_harian || 0,
      nilai_uts: item.nilai_uts || 0,
      nilai_uas: item.nilai_uas || 0
    }));

    await Nilai.bulkCreate(dataUntukDisimpan, { updateOnDuplicate: ['nilai_harian', 'nilai_uts', 'nilai_uas'] });
    res.json({ message: "Seluruh nilai berhasil disimpan permanen!" });
  } catch (error) {
    res.status(500).json({ error: "Gagal menyimpan data nilai secara massal." });
  }
});

// 🔥 PERBAIKAN: Menambahkan API Get Nilai Massal agar halaman Guru "Input Nilai" tidak error 404
app.get('/api/nilai/kelas/:id_kelas/mapel/:id_mapel', verifyToken, async (req, res) => {
  try {
      const { id_kelas, id_mapel } = req.params;
      const { semester } = req.query;

      const siswaDiKelas = await Siswa.findAll({ where: { id_kelas: id_kelas }, order: [['name', 'ASC']] });
      const daftarNilai = await Nilai.findAll({
          where: { id_kelas: id_kelas, id_mapel: id_mapel, semester: semester || 'Ganjil' }
      });

      const result = siswaDiKelas.map(s => {
          const n = daftarNilai.find(v => v.id_siswa === s.id);
          return {
              id_siswa: s.id, 
              nama_siswa: s.name,
              nisn: s.nisn,
              jenis_kelamin: s.jenis_kelamin,
              nilai_harian: n ? n.nilai_harian : 0,
              nilai_uts: n ? n.nilai_uts : 0,
              nilai_uas: n ? n.nilai_uas : 0
          };
      });

      res.json(result);
  } catch (error) {
      console.error("❌ Error Fetch Nilai:", error);
      res.status(500).json({ error: error.message });
  }
});

app.put('/api/admin/promosi-kelas', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses ditolak!" });
  const { siswaIds, targetKelasId } = req.body;

  if (!siswaIds || !siswaIds.length || !targetKelasId) {
    return res.status(400).json({ message: "Pilih minimal 1 siswa dan tentukan kelas tujuan." });
  }

  try {
    const [affectedRows] = await Siswa.update(
      { id_kelas: targetKelasId },
      { where: { userId: { [Op.in]: siswaIds } } }
    );
    res.json({ message: `Berhasil! ${affectedRows} profil siswa telah dipindahkan ke kelas baru.` });
  } catch (error) {
    res.status(500).json({ error: "Gagal memproses kenaikan kelas." });
  }
});

// --- 1. API REKAP KELAS (Untuk tabel Kenaikan Kelas) ---
app.get('/api/admin/rekap-kelas/:id_kelas', verifyToken, async (req, res) => {
  try {
    const id_kelas = req.params.id_kelas;
    
    // Cari semua siswa di kelas ini beserta nilai dan KKM mapelnya
    const siswaData = await Siswa.findAll({
      where: { id_kelas: id_kelas },
      include: [{
        model: Nilai, as: 'DaftarNilai',
        include: [{ model: MataPelajaran, as: 'MataPelajaran' }]
      }]
    });

    // Hitung rata-rata dan mapel merah (nilai di bawah KKM)
    const rekap = siswaData.map(s => {
      const siswa = s.toJSON();
      let totalNilai = 0;
      let mapelMerah = 0;
      const totalMapel = siswa.DaftarNilai ? siswa.DaftarNilai.length : 0;

      if (totalMapel > 0) {
        siswa.DaftarNilai.forEach(n => {
          // Rumus NA: 20% Harian + 30% UTS + 50% UAS
          const na = Math.round((n.nilai_harian * 0.2) + (n.nilai_uts * 0.3) + (n.nilai_uas * 0.5));
          totalNilai += na;
          
          const kkm = n.MataPelajaran?.kkm || 75;
          if (na < kkm) mapelMerah++;
        });
      }

      return {
        id: siswa.userId, // PENTING: Harus userId agar fitur naik kelas berfungsi
        name: siswa.name,
        nisn: siswa.nisn,
        rata_rata: totalMapel > 0 ? (totalNilai / totalMapel).toFixed(1) : 0,
        total_mapel: totalMapel,
        mapel_merah: mapelMerah
      };
    });

    res.json(rekap);
  } catch (error) {
    console.error("❌ Error Rekap:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- 2. API TRANSKRIP NILAI (Untuk Modal Mata) ---
app.get('/api/admin/nilai-siswa/:id', verifyToken, async (req, res) => {
  try {
    const userId = req.params.id; // Ini adalah ID User utama

    // 1. Cari dulu profil siswanya berdasarkan userId
    const profilSiswa = await Siswa.findOne({ where: { userId: userId } });
    if (!profilSiswa) return res.json([]);

    // 2. Ambil nilainya
    const nilaiData = await Nilai.findAll({
      where: { id_siswa: profilSiswa.id },
      include: [{ model: MataPelajaran, as: 'MataPelajaran' }]
    });

    const formatNilai = nilaiData.map(n => {
      const data = n.toJSON();
      return {
        nama_mapel: data.MataPelajaran?.nama_mapel || 'Unknown',
        kkm: data.MataPelajaran?.kkm || 75,
        semester: data.semester,
        nilai_harian: data.nilai_harian,
        nilai_uts: data.nilai_uts,
        nilai_uas: data.nilai_uas
      };
    });

    res.json(formatNilai);
  } catch (error) {
    console.error("❌ Error Nilai Siswa:", error);
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 5. API MATA PELAJARAN
// ==========================================
app.get('/api/mapel', verifyToken, async (req, res) => {
  try { res.json(await MataPelajaran.findAll()); } catch (error) { res.status(500).json({ error: "Gagal." }); }
});

app.post('/api/mapel', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Ditolak!" });
  try {
    const newMapel = await MataPelajaran.create({ nama_mapel: req.body.nama_mapel, kkm: req.body.kkm || 75 });
    res.json({ message: "Ditambahkan!", data: newMapel });
  } catch (error) { res.status(500).json({ message: "Gagal menambahkan." }); }
});

app.put('/api/mapel/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Ditolak!" });
  try {
    await MataPelajaran.update({ nama_mapel: req.body.nama_mapel }, { where: { id: req.params.id } });
    res.json({ message: "Diperbarui!" });
  } catch (error) { res.status(500).json({ message: "Gagal memperbarui." }); }
});

app.delete('/api/mapel/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Ditolak!" });
  try {
    await MataPelajaran.destroy({ where: { id: req.params.id } });
    res.json({ message: "Dihapus." });
  } catch (error) { res.status(500).json({ message: "Gagal menghapus." }); }
});

// ==========================================
// API KHUSUS GURU (Untuk Navbar & Dashboard)
// ==========================================
app.get('/api/guru/my-classes', verifyToken, async (req, res) => {
  try {
    console.log("🔍 Memeriksa kelas untuk User ID:", req.user.id);

    const profilGuru = await Guru.findOne({ where: { userId: req.user.id } });
    
    if (!profilGuru) {
      console.log("❌ Profil guru tidak ditemukan untuk User ID ini.");
      return res.json([]);
    }

    console.log("✅ Profil Guru ditemukan. Nama:", profilGuru.name, "| ID Profil:", profilGuru.id);

    // Cari Kelas Wali
    const kelasWali = await Kelas.findAll({ where: { id_wali_kelas: profilGuru.id } });
    console.log("📊 Jumlah Kelas Wali ditemukan:", kelasWali.length);

    // Cari Penugasan Mapel
    const penugasan = await PenugasanGuru.findAll({
      where: { id_guru: profilGuru.id },
      include: [{ model: Kelas }]
    });
    console.log("📊 Jumlah Penugasan Mapel ditemukan:", penugasan.length);

    const mapKelas = new Map();
    kelasWali.forEach(k => mapKelas.set(k.id, { id_kelas: k.id, nama_kelas: k.nama_kelas }));
    penugasan.forEach(p => {
      if (p.Kelas) mapKelas.set(p.id_kelas, { id_kelas: p.Kelas.id, nama_kelas: p.Kelas.nama_kelas });
    });

    const hasilAkhir = Array.from(mapKelas.values());
    console.log("📦 Data yang dikirim ke Frontend:", hasilAkhir);

    res.json(hasilAkhir);
  } catch (error) {
    console.error("❌ ERROR API My Classes:", error);
    res.status(500).json({ error: error.message });
  }
});

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server SIAKAD ORM siap di http://localhost:${PORT}`);
});

module.exports = app;