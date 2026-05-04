const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
// --- MEMPERBESAR PIPA DATA UNTUK FOTO BASE64 ---
// Kita naikkan batasnya menjadi 50 Megabyte agar foto resolusi tinggi bisa masuk
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const SECRET_KEY = "kunci_rahasia_siakad_super_aman";

// --- KONFIGURASI DATABASE ---
// --- KONFIGURASI DATABASE (VERSI POOL YANG BENAR) ---
const db = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: '',
  database: 'siakad_sekolah',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true,
  multipleStatements: true
});

// Tes Koneksi Pool
db.getConnection((err, connection) => {
  if (err) {
    console.error('❌ Gagal terhubung ke MySQL:', err.message);
  } else {
    console.log('✅ Berhasil terhubung ke database MySQL (Sistem Pool Aktif)');
    connection.release(); // Sangat penting: Lepaskan kembali koneksi ke kolam
  }
});

// --- MIDDLEWARE SATPAM JWT ---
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
// 1. API AUTENTIKASI (LOGIN HIBRIDA)
// ==========================================
app.post('/api/login', (req, res) => {
  const { identifier, password } = req.body;

  const sql = "SELECT * FROM users WHERE (username = ? OR nisn = ? OR nip = ?) AND password = ? LIMIT 1";

  db.query(sql, [identifier, identifier, identifier, password], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });

    if (result.length > 0) {
      const row = result[0];

      // --- LENGKAPI MAPPING DI SINI ---
      const user = {
        id: row.id,
        name: row.NAME, // Sesuai kolom database kamu yang CAPSLOCK
        username: row.username,
        role: row.role,
        foto: row.foto,
        id_kelas: row.id_kelas,
        nisn: row.nisn,
        alamat: row.alamat,
        // Tambahkan ini agar tidak reset saat login ulang:
        no_wa: row.no_wa,
        jenis_kelamin: row.jenis_kelamin,
        tanggal_lahir: row.tanggal_lahir
      };

      console.log("LOGIN BERHASIL UNTUK:", user.name);

      const token = jwt.sign({ id: user.id, role: user.role }, SECRET_KEY, { expiresIn: '8h' });
      res.json({ message: "Login Berhasil", token, user });
    } else {
      res.status(401).json({ message: "Username/NISN/NIP atau Password salah!" });
    }
  });
});
// RUTE UNTUK MENGHAPUS PENGGUNA BERDASARKAN ID
app.delete('/api/users/:id', async (req, res) => {
  const { id } = req.params;

  const query = "DELETE FROM users WHERE id = ?";

  db.query(query, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ message: "Gagal menghapus data dari database." });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Data tidak ditemukan." });
    }

    res.status(200).json({ message: "Data berhasil dihapus selamanya." });
  });
});

// API UNTUK DASHBOARD (ANGKA STATISTIK)
app.get('/api/dashboard/stats', verifyToken, (req, res) => {
  // Query terpisah untuk tiap role
  const qAdmin = "SELECT COUNT(*) as total FROM users WHERE role = 'admin'";
  const qKepsek = "SELECT COUNT(*) as total FROM users WHERE role = 'kepsek'";
  const qGuru = "SELECT COUNT(*) as total FROM users WHERE role = 'guru'";
  const qSiswa = "SELECT COUNT(*) as total FROM users WHERE role = 'siswa'";

  // Menjalankan 4 query sekaligus
  db.query(`${qAdmin}; ${qKepsek}; ${qGuru}; ${qSiswa}`, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });

    res.json({
      admin: results[0][0].total,
      kepsek: results[1][0].total,
      guru: results[2][0].total,
      siswa: results[3][0].total
    });
  });
});

// ==========================================
// 2. API MASTER DATA (ADMIN, KEPSEK, GURU)
// ==========================================
app.get('/api/users', verifyToken, (req, res) => {
  // Izinkan 'guru' juga untuk mengakses daftar user (siswa)
  const allowedRoles = ['admin', 'kepsek', 'guru'];
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ message: "Akses Ditolak!" });
  }

  const sql = `
    SELECT u.id, u.NAME AS name, u.username, u.role, u.nisn, u.nip, 
           u.id_kelas, k.nama_kelas, 
           u.mata_pelajaran, u.jenis_kelamin, u.tanggal_lahir, u.alamat, u.no_wa, u.email, u.status_siswa 
    FROM users u
    LEFT JOIN kelas k ON u.id_kelas = k.id
    ORDER BY u.role ASC, u.name ASC
  `;

  db.query(sql, (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(result);
  });
});

// B. Tambah User Baru
app.post('/api/users', verifyToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });

  // Perhatikan: kita sekarang menerima id_kelas, bukan kelas string
  const { name, username, password, role, nisn, nip, id_kelas, mata_pelajaran, jenis_kelamin } = req.body;

  const valKelasId = (role === 'siswa' && id_kelas) ? id_kelas : null;
  const valNisn = role === 'siswa' ? nisn : null;
  const valNip = role === 'guru' ? nip : null;
  const valMapel = role === 'guru' ? mata_pelajaran : null;
  const valUsername = role !== 'siswa' && role !== 'guru' ? username : null;

  // Query insert sekarang memasukkan data ke kolom id_kelas
  const sql = "INSERT INTO users (name, username, password, role, nisn, nip, id_kelas, mata_pelajaran, jenis_kelamin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";

  db.query(sql, [name, valUsername, password, role, valNisn, valNip, valKelasId, valMapel, jenis_kelamin], (err, result) => {
    if (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ message: "Gagal! Data Unik (Username/NISN/NIP) sudah terdaftar." });
      return res.status(500).json({ error: err.message });
    }
    res.json({ message: "Pengguna berhasil didaftarkan!" });
  });
});

// C. Update User / Profil / Pindah Kelas
app.put('/api/users/:id', verifyToken, (req, res) => {
  const idTarget = req.params.id;
  const userLoggedIn = req.user; // Data dari token (id, role)

  // IZIN: Admin boleh ubah siapa saja, User biasa HANYA boleh ubah dirinya sendiri
  if (userLoggedIn.role !== 'admin' && userLoggedIn.id !== parseInt(idTarget)) {
    return res.status(403).json({ message: "Akses Ditolak! Anda tidak punya izin mengubah data ini." });
  }

  const { name, username, password, role, nisn, nip, id_kelas, mata_pelajaran, jenis_kelamin, status_siswa, no_wa, alamat } = req.body;

  let sql = "";
  let params = [];

  // ---------------------------------------------------------
  // LOGIKA 1: JIKA ADMIN YANG MENGUBAH (Manajemen Data)
  // ---------------------------------------------------------
  if (userLoggedIn.role === 'admin') {
    // Logika khusus Siswa: Username disamakan dengan NISN
    const finalUsername = (role === 'siswa') ? nisn : username;

    if (password && password.trim() !== "") {
      sql = `UPDATE users SET name=?, username=?, password=?, role=?, nisn=?, nip=?, 
             id_kelas=?, mata_pelajaran=?, jenis_kelamin=?, status_siswa=?, no_wa=?, alamat=? WHERE id=?`;
      params = [name, finalUsername, password, role, nisn, nip, id_kelas || null, mata_pelajaran, jenis_kelamin, status_siswa, no_wa, alamat, idTarget];
    } else {
      sql = `UPDATE users SET name=?, username=?, role=?, nisn=?, nip=?, 
             id_kelas=?, mata_pelajaran=?, jenis_kelamin=?, status_siswa=?, no_wa=?, alamat=? WHERE id=?`;
      params = [name, finalUsername, role, nisn, nip, id_kelas || null, mata_pelajaran, jenis_kelamin, status_siswa, no_wa, alamat, idTarget];
    }
  } 
  // ---------------------------------------------------------
  // LOGIKA 2: JIKA USER BIASA (Kepsek/Guru/Siswa) UBAH PROFIL SENDIRI
  // ---------------------------------------------------------
  else {
    // User biasa hanya boleh ubah Nama, WA, Alamat, dan Password
    if (password && password.trim() !== "") {
      sql = "UPDATE users SET name=?, no_wa=?, alamat=?, password=? WHERE id=?";
      params = [name, no_wa, alamat, password, idTarget];
    } else {
      sql = "UPDATE users SET name=?, no_wa=?, alamat=? WHERE id=?";
      params = [name, no_wa, alamat, idTarget];
    }
  }

  db.query(sql, params, (err, result) => {
    if (err) {
      console.error("Update Error:", err.message);
      return res.status(500).json({ error: err.message });
    }
    res.json({ message: "Data berhasil diperbarui!" });
  });
});

// ==========================================
// API KHUSUS KELOLA ADMIN (IT SYSTEM)
// ==========================================

// 1. Ambil semua data Admin
app.get('/api/admins', verifyToken, (req, res) => {
  // Hanya Admin yang bisa melihat daftar Admin lainnya
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });

  const sql = "SELECT id, NAME, username, role, no_wa FROM users WHERE role = 'admin' ORDER BY id DESC";
  db.query(sql, (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(result);
  });
});

// 2. Tambah Admin Baru
app.post('/api/admins', verifyToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses Ditolak!" });

  const { name, username, password, no_wa } = req.body;
  const sql = "INSERT INTO users (NAME, username, password, role, no_wa) VALUES (?, ?, ?, 'admin', ?)";

  db.query(sql, [name, username, password, no_wa], (err, result) => {
    if (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ message: "Username sudah terdaftar!" });
      return res.status(500).json({ error: err.message });
    }
    res.json({ message: "Admin baru berhasil ditambahkan!" });
  });
});


// ==========================================
// 4. API AKADEMIK (SISWA & NILAI)
// ==========================================
app.get('/api/students', verifyToken, (req, res) => {
  // Hanya ambil siswa yang masih "Aktif" untuk dinilai
  const sqlSiswa = "SELECT id as idSiswa, name, kelas, nisn, status_siswa FROM users WHERE role = 'siswa' AND status_siswa = 'Aktif'";

  db.query(sqlSiswa, (err, students) => {
    if (err) return res.status(500).json({ error: err.message });

    const sqlNilai = "SELECT id, id_siswa, mata_pelajaran AS subject, skor AS score FROM nilai";
    db.query(sqlNilai, (err, grades) => {
      if (err) return res.status(500).json({ error: err.message });

      const studentsWithGrades = students.map(student => ({
        ...student,
        grades: grades.filter(g => g.id_siswa === student.idSiswa)
      }));
      res.json(studentsWithGrades);
    });
  });
});

// API Tambah Nilai (Guru)
app.post('/api/nilai', verifyToken, (req, res) => {
  if (req.user.role !== 'guru') return res.status(403).json({ message: "Hanya guru yang bisa input nilai!" });

  const { id_siswa, subject, score } = req.body;
  const sql = "INSERT INTO nilai (id_siswa, mata_pelajaran, skor) VALUES (?, ?, ?)";
  db.query(sql, [id_siswa, subject, score], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: result.insertId, id_siswa, subject, score });
  });
});
// ==========================================
// API UPDATE PROFIL (Untuk Admin, Guru, Siswa)
// ==========================================
app.put('/api/users/profile/:id', verifyToken, (req, res) => {
  const { id } = req.params;

  if (req.user.id !== parseInt(id)) {
    return res.status(403).json({ message: "Akses Ditolak!" });
  }

  const {
    name, username, no_wa, jenis_kelamin, tanggal_lahir,
    nuptk, nip, pendidikan, spesialisasi, alamat, kontak_darurat,
    password, foto
  } = req.body;

  // =========================================================
  // JURUS PAMUNGKAS: Paksa jadi NULL agar MySQL menghapusnya
  // =========================================================
  let finalFoto = foto;
  if (foto === "" || foto === null || foto === "null" || foto === undefined) {
    finalFoto = null;
  }

  let query = "";
  let params = [];

  if (password && password.trim() !== "") {
    query = `UPDATE users SET 
                 name=?, username=?, no_wa=?, jenis_kelamin=?, tanggal_lahir=?, 
                 nuptk=?, nip=?, pendidikan=?, spesialisasi=?, alamat=?, kontak_darurat=?, 
                 foto=?, password=? 
                 WHERE id=?`;
    params = [
      name, username, no_wa, jenis_kelamin, tanggal_lahir,
      nuptk || null, nip || null, pendidikan || null, spesialisasi || null, alamat || null, kontak_darurat || null,
      finalFoto, password, id
    ];
  } else {
    query = `UPDATE users SET 
                 name=?, username=?, no_wa=?, jenis_kelamin=?, tanggal_lahir=?, 
                 nuptk=?, nip=?, pendidikan=?, spesialisasi=?, alamat=?, kontak_darurat=?, 
                 foto=? 
                 WHERE id=?`;
    params = [
      name, username, no_wa, jenis_kelamin, tanggal_lahir,
      nuptk || null, nip || null, pendidikan || null, spesialisasi || null, alamat || null, kontak_darurat || null,
      finalFoto, id
    ];
  }

  db.query(query, params, (err, result) => {
    if (err) {
      console.error("Database Error:", err); // Ini akan mencatat error di terminal jika MySQL gagal
      if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ message: "Username sudah dipakai." });
      return res.status(500).json({ error: err.message });
    }
    res.json({ message: "Profil berhasil diperbarui!" });
  });
});
// ==========================================
// 2. RUTE KENAIKAN KELAS & KELULUSAN SISWA
// ==========================================
app.put('/api/users/status-akademik/:id', (req, res) => {
  const { id } = req.params;
  const { action } = req.body; // Isi action adalah 'lulus' atau 'naik_kelas'

  let query = "";

  if (action === 'lulus') {
    // Ubah status menjadi 'Lulus'
    query = "UPDATE users SET status_siswa = 'Lulus' WHERE id = ? AND role = 'siswa'";
  } else if (action === 'naik_kelas') {
    // Tambah angka kelas +1 (Maksimal kelas 6)
    query = "UPDATE users SET kelas = kelas + 1 WHERE id = ? AND role = 'siswa' AND kelas < 6";
  } else {
    return res.status(400).json({ message: "Perintah akademik tidak valid." });
  }

  db.query(query, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ message: "Gagal memproses status akademik." });
    }
    res.status(200).json({ message: "Status akademik siswa berhasil diperbarui!" });
  });
});

// ==========================================
// 5. API MANAJEMEN KELAS & PENUGASAN (GURU & ADMIN)
// ==========================================

// A. Mengambil Daftar Kelas & Penugasannya
app.get('/api/kelas', verifyToken, async (req, res) => {
  try {
    // Kita gunakan db.promise() agar bisa pakai async/await yang lebih bersih
    const dbPromise = db.promise();

    // 1. Ambil data kelas beserta nama Wali Kelas (jika ada)
    const [kelasList] = await dbPromise.query(`
      SELECT k.id, k.nama_kelas, k.id_wali_kelas, u.NAME AS wali_kelas_nama
      FROM kelas k
      LEFT JOIN users u ON k.id_wali_kelas = u.id
    `);

    // 2. Ambil seluruh data penugasan mapel
    const [penugasanList] = await dbPromise.query(`
      SELECT p.id_kelas, p.id_mapel, m.nama_mapel, p.id_guru, u.NAME AS guru
      FROM penugasan_guru p
      JOIN mata_pelajaran m ON p.id_mapel = m.id
      JOIN users u ON p.id_guru = u.id
    `);

    // 3. Gabungkan data penugasan ke dalam objek kelas masing-masing
    const formattedData = kelasList.map(kelas => ({
      ...kelas,
      penugasan: penugasanList.filter(p => p.id_kelas === kelas.id)
    }));

    res.json(formattedData);
  } catch (error) {
    console.error("Error GET /api/kelas:", error);
    res.status(500).json({ error: "Gagal mengambil data kelas." });
  }
});

// B. Memperbarui Penugasan Kelas (Hanya Admin)
app.put('/api/kelas/:id_kelas/penugasan', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: "Hanya Admin yang dapat mengubah penugasan!" });
  }

  const { id_kelas } = req.params;
  const { wali_kelas_id, penugasan_mapel } = req.body;

  const dbPromise = db.promise();
  const connection = await dbPromise.getConnection();

  try {
    // Mulai Transaksi: Jika salah satu query gagal, semua dibatalkan (Rollback)
    await connection.beginTransaction();

    // Langkah 1: Update Wali Kelas (Bisa null jika admin mengosongkannya)
    const finalWaliId = (wali_kelas_id === "" || !wali_kelas_id) ? null : wali_kelas_id;
    await connection.query(
      `UPDATE kelas SET id_wali_kelas = ? WHERE id = ?`,
      [finalWaliId, id_kelas]
    );

    // Langkah 2: Hapus semua penugasan mapel lama untuk kelas ini
    await connection.query(
      `DELETE FROM penugasan_guru WHERE id_kelas = ?`,
      [id_kelas]
    );

    // Langkah 3: Masukkan penugasan mapel yang baru (Jika ada isinya)
    if (penugasan_mapel && penugasan_mapel.length > 0) {
      // Format array untuk Bulk Insert di MySQL: [[id_kelas, id_guru, id_mapel], [...]]
      const values = penugasan_mapel.map(p => [id_kelas, p.id_guru, p.id_mapel]);
      await connection.query(
        `INSERT INTO penugasan_guru (id_kelas, id_guru, id_mapel) VALUES ?`,
        [values]
      );
    }

    // Jika semua langkah sukses, simpan permanen (Commit)
    await connection.commit();
    res.json({ message: "Penugasan kelas berhasil diperbarui!" });

  } catch (error) {
    // Batalkan semua perubahan jika terjadi error
    await connection.rollback();
    console.error("Error PUT Penugasan:", error);
    res.status(500).json({ error: "Terjadi kesalahan saat menyimpan penugasan." });
  } finally {
    // Wajib: Lepaskan koneksi kembali ke Pool
    connection.release();
  }
});

// C. (Opsional/Pendukung) Ambil Daftar Mata Pelajaran
app.get('/api/mapel', verifyToken, (req, res) => {
  db.query("SELECT * FROM mata_pelajaran ORDER BY nama_mapel ASC", (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(result);
  });
});

// C. Tambah Kelas Baru (Hanya Admin)
app.post('/api/kelas', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: "Hanya Admin yang dapat menambah kelas!" });
  }

  const { nama_kelas } = req.body;

  if (!nama_kelas || nama_kelas.trim() === "") {
    return res.status(400).json({ message: "Nama kelas tidak boleh kosong." });
  }

  try {
    const dbPromise = db.promise();
    // Insert kelas baru, id_wali_kelas otomatis NULL secara default di database
    await dbPromise.query(
      `INSERT INTO kelas (nama_kelas) VALUES (?)`,
      [nama_kelas]
    );
    res.json({ message: "Kelas baru berhasil ditambahkan!" });
  } catch (error) {
    console.error("Error POST /api/kelas:", error);
    res.status(500).json({ error: "Gagal menambah kelas baru." });
  }
});


// ==========================================
// 6. API MANAJEMEN MATA PELAJARAN (ADMIN)
// ==========================================

// A. Tambah Mata Pelajaran Baru
app.post('/api/mapel', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses ditolak." });

  const { nama_mapel } = req.body;
  if (!nama_mapel || nama_mapel.trim() === "") {
    return res.status(400).json({ message: "Nama pelajaran tidak boleh kosong." });
  }

  try {
    const dbPromise = db.promise();
    await dbPromise.query(`INSERT INTO mata_pelajaran (nama_mapel) VALUES (?)`, [nama_mapel]);
    res.json({ message: "Mata pelajaran berhasil ditambahkan!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Gagal menyimpan mata pelajaran." });
  }
});

// B. Update Nama Mata Pelajaran
app.put('/api/mapel/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses ditolak." });

  const { id } = req.params;
  const { nama_mapel } = req.body;

  try {
    const dbPromise = db.promise();
    await dbPromise.query(`UPDATE mata_pelajaran SET nama_mapel = ? WHERE id = ?`, [nama_mapel, id]);
    res.json({ message: "Nama pelajaran berhasil diperbarui!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Gagal memperbarui mata pelajaran." });
  }
});

// C. Hapus Mata Pelajaran
app.delete('/api/mapel/:id', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Akses ditolak." });

  const { id } = req.params;

  try {
    const dbPromise = db.promise();
    // Berkat "ON DELETE CASCADE" di struktur SQL awal kita, 
    // jadwal penugasan guru yang menggunakan mapel ini akan otomatis terhapus dengan aman.
    await dbPromise.query(`DELETE FROM mata_pelajaran WHERE id = ?`, [id]);
    res.json({ message: "Mata pelajaran berhasil dihapus." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Gagal menghapus mata pelajaran." });
  }
});



// ==========================================
// 7. API INPUT NILAI (KHUSUS GURU)
// ==========================================

// A. Mengambil Daftar Siswa beserta Nilainya (Untuk Tabel Spreadsheet)
app.get('/api/nilai/kelas/:id_kelas/mapel/:id_mapel', verifyToken, async (req, res) => {
  if (req.user.role !== 'guru' && req.user.role !== 'admin') {
    return res.status(403).json({ message: "Akses ditolak." });
  }

  const { id_kelas, id_mapel } = req.params;
  const semester = req.query.semester || 'Ganjil'; // Default Ganjil jika tidak dikirim

  try {
    const dbPromise = db.promise();

    // Query ini menggabungkan data siswa di kelas tersebut DENGAN nilai mereka (jika sudah ada)
    // COALESCE digunakan agar jika nilainya kosong (NULL), dikembalikan sebagai angka 0
    const query = `
      SELECT u.id AS id_siswa, u.NAME AS nama_siswa, u.nisn, u.jenis_kelamin,
             COALESCE(n.nilai_harian, 0) AS nilai_harian,
             COALESCE(n.nilai_uts, 0) AS nilai_uts,
             COALESCE(n.nilai_uas, 0) AS nilai_uas
      FROM users u
      LEFT JOIN nilai n 
        ON u.id = n.id_siswa AND n.id_mapel = ? AND n.semester = ?
      WHERE u.id_kelas = ? AND u.role = 'siswa'
      ORDER BY u.NAME ASC
    `;

    const [siswaList] = await dbPromise.query(query, [id_mapel, semester, id_kelas]);
    res.json(siswaList);

  } catch (error) {
    console.error("Error GET Nilai:", error);
    res.status(500).json({ error: "Gagal mengambil data siswa dan nilai." });
  }
});

// B. Menyimpan Nilai Secara Massal (Bulk Save / Spreadsheet Style)
app.post('/api/nilai/bulk', verifyToken, async (req, res) => {
  if (req.user.role !== 'guru' && req.user.role !== 'admin') {
    return res.status(403).json({ message: "Akses ditolak." });
  }

  const { id_kelas, id_mapel, semester, data_nilai } = req.body;
  /* Bentuk data_nilai dari React nantinya seperti ini:
    [
      { id_siswa: 1, nilai_harian: 80, nilai_uts: 85, nilai_uas: 90 },
      { id_siswa: 2, nilai_harian: 75, nilai_uts: 80, nilai_uas: 85 }
    ]
  */

  if (!data_nilai || data_nilai.length === 0) {
    return res.status(400).json({ message: "Tidak ada data nilai yang dikirim." });
  }

  try {
    const dbPromise = db.promise();

    // 1. Format data array of object menjadi array multidimensi untuk MySQL Bulk Insert
    const values = data_nilai.map(item => [
      item.id_siswa,
      id_kelas,
      id_mapel,
      semester,
      item.nilai_harian || 0,
      item.nilai_uts || 0,
      item.nilai_uas || 0
    ]);

    // 2. Tembakkan Query Super Cepat: INSERT ON DUPLICATE KEY UPDATE
    const query = `
      INSERT INTO nilai 
      (id_siswa, id_kelas, id_mapel, semester, nilai_harian, nilai_uts, nilai_uas)
      VALUES ?
      ON DUPLICATE KEY UPDATE
      nilai_harian = VALUES(nilai_harian),
      nilai_uts = VALUES(nilai_uts),
      nilai_uas = VALUES(nilai_uas)
    `;

    await dbPromise.query(query, [values]);

    res.json({ message: "Seluruh nilai berhasil disimpan permanen!" });

  } catch (error) {
    console.error("Error POST Bulk Nilai:", error);
    res.status(500).json({ error: "Gagal menyimpan data nilai secara massal." });
  }
});

// API untuk mengambil daftar kelas yang diajar oleh guru tertentu
app.get('/api/guru/my-classes', verifyToken, async (req, res) => {
  const id_guru = req.user.id;

  try {
    const dbPromise = db.promise();
    // DISTINCT digunakan agar kelas yang sama tidak muncul double jika guru mengajar 2 mapel disana
    const query = `
      SELECT DISTINCT k.id AS id_kelas, k.nama_kelas
      FROM penugasan_guru p
      JOIN kelas k ON p.id_kelas = k.id
      WHERE p.id_guru = ?
    `;

    const [rows] = await dbPromise.query(query, [id_guru]);
    res.json(rows);
  } catch (error) {
    console.error("Error My Classes:", error);
    res.status(500).json({ error: "Gagal mengambil daftar kelas pengajaran." });
  }
});

// API untuk mengambil daftar kelas yang diajar oleh guru tertentu
app.get('/api/guru/my-classes', verifyToken, async (req, res) => {
  const id_guru = req.user.id;

  try {
    const dbPromise = db.promise();
    // Kita ambil nama kelas dengan JOIN ke tabel kelas
    const query = `
      SELECT DISTINCT k.id AS id_kelas, k.nama_kelas
      FROM penugasan_guru p
      JOIN kelas k ON p.id_kelas = k.id
      WHERE p.id_guru = ?
    `;

    const [rows] = await dbPromise.query(query, [id_guru]);
    res.json(rows);
  } catch (error) {
    console.error("Error My Classes:", error);
    res.status(500).json({ error: "Gagal mengambil daftar kelas pengajaran." });
  }
})

// ==========================================
// API KARTU HASIL STUDI (KHS) KHUSUS SISWA
// Letakkan ini DI ATAS app.listen!
// ==========================================
app.get('/api/nilai/me', verifyToken, (req, res) => {
  // Pastikan yang mengakses adalah siswa
  if (req.user.role !== 'siswa') {
    return res.status(403).json({ message: "Akses khusus Siswa!" });
  }

  const idSiswa = req.user.id;

  // Pastikan nama kolom 'semester', 'nilai_harian', 'nilai_uts', 'nilai_uas' sesuai database Anda
  const query = `
        SELECT 
            m.nama_mapel, 
            m.kkm, 
            n.semester,
            n.nilai_harian, 
            n.nilai_uts, 
            n.nilai_uas
        FROM nilai n
        JOIN mata_pelajaran m ON n.id_mapel = m.id
        WHERE n.id_siswa = ?
    `;

  db.query(query, [idSiswa], (err, results) => {
    if (err) {
      console.error("Database Error (KHS):", err);
      return res.status(500).json({ error: "Gagal mengambil data nilai." });
    }
    res.json(results);
  });
});


// ==========================================
// API KENAIKAN KELAS (ADMIN)
// ==========================================
app.put('/api/admin/promosi-kelas', verifyToken, (req, res) => {
  // Pastikan hanya admin yang bisa melakukan ini
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: "Akses ditolak! Hanya Admin." });
  }

  const { siswaIds, targetKelasId } = req.body;

  // Validasi input
  if (!siswaIds || siswaIds.length === 0 || !targetKelasId) {
    return res.status(400).json({ message: "Pilih minimal 1 siswa dan tentukan kelas tujuan." });
  }

  // Query untuk update id_kelas secara massal (IN clause)
  const query = "UPDATE users SET id_kelas = ? WHERE id IN (?) AND role = 'siswa'";

  db.query(query, [targetKelasId, siswaIds], (err, result) => {
    if (err) {
      console.error("Error Promosi Kelas:", err);
      return res.status(500).json({ error: "Gagal memproses kenaikan kelas." });
    }
    res.json({
      message: `Berhasil! ${result.affectedRows} siswa telah dipindahkan ke kelas baru.`
    });
  });
});


// ==========================================
// 1. API REKAP AKADEMIK KELAS (DI-UPDATE DENGAN RATA-RATA)
// ==========================================
app.get('/api/admin/rekap-kelas/:id_kelas', verifyToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Hanya Admin" });

  const idKelas = req.params.id_kelas;

  db.query("SELECT id, name, username as nisn FROM users WHERE id_kelas = ? AND role = 'siswa'", [idKelas], (err, students) => {
    if (err) return res.status(500).json(err);
    if (students.length === 0) return res.json([]);

    const queryNilai = `
            SELECT n.id_siswa, m.kkm, n.nilai_harian, n.nilai_uts, n.nilai_uas 
            FROM nilai n 
            JOIN mata_pelajaran m ON n.id_mapel = m.id 
            JOIN users u ON n.id_siswa = u.id 
            WHERE u.id_kelas = ?
        `;

    db.query(queryNilai, [idKelas], (err, grades) => {
      if (err) return res.status(500).json(err);

      const result = students.map(siswa => {
        const nilaiSiswa = grades.filter(g => g.id_siswa === siswa.id);
        let mapelMerah = 0;
        let totalNilai = 0; // Tambahan untuk Rata-rata

        nilaiSiswa.forEach(g => {
          const na = Math.round(((g.nilai_harian || 0) * 0.2) + ((g.nilai_uts || 0) * 0.3) + ((g.nilai_uas || 0) * 0.5));
          if (na < (g.kkm || 75)) mapelMerah++;
          totalNilai += na;
        });

        // Hitung Rata-rata
        const rataRata = nilaiSiswa.length > 0 ? (totalNilai / nilaiSiswa.length).toFixed(1) : 0;

        return {
          ...siswa,
          total_mapel: nilaiSiswa.length,
          mapel_merah: mapelMerah,
          rata_rata: parseFloat(rataRata) // Masukkan ke data
        };
      });

      res.json(result);
    });
  });
});

// ==========================================
// 2. API BARU: AMBIL TRANSKRIP NILAI 1 SISWA SPESIFIK
// ==========================================
app.get('/api/admin/nilai-siswa/:id_siswa', verifyToken, (req, res) => {
  // Izinkan Admin DAN Kepsek untuk melihat data ini
  if (req.user.role !== 'admin' && req.user.role !== 'kepsek') {
    return res.status(403).json({ message: "Akses ditolak! Hanya untuk Admin dan Pimpinan." });
  }

  const idSiswa = req.params.id_siswa;
  const query = `
        SELECT m.nama_mapel, m.kkm, n.semester, n.nilai_harian, n.nilai_uts, n.nilai_uas
        FROM nilai n
        JOIN mata_pelajaran m ON n.id_mapel = m.id
        WHERE n.id_siswa = ?
    `;

  db.query(query, [idSiswa], (err, results) => {
    if (err) return res.status(500).json({ error: "Gagal mengambil data." });
    res.json(results);
  });
});

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server SIAKAD siap di http://localhost:${PORT}`);
});