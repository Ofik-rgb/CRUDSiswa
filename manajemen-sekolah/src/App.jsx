import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import useStore from './store/useStore';
import Login from './components/Login';

// --- Import Komponen Admin ---
import NavbarAdmin from './components/admin/NavbarAdmin';
import DashboardAdmin from './components/admin/DashboardAdmin';
import ListSiswa from './components/admin/ListSiswa';
import ListGuru from './components/admin/ListGuru';
import ProfilAdmin from './components/admin/ProfilAdmin';
import KelolaAdmin from './components/admin/KelolaAdmin';
import KelolaKelas from './components/admin/KelolaKelas';
import KelolaMapel from './components/admin/KelolaMapel';
import InputNilai from './components/guru/InputNilai';

// --- Import Komponen Guru ---
import TeacherDashboard from './components/guru/Dashboard'; // Sesuaikan dengan nama file Anda
import NavbarGuru from './components/guru/NavbarGuru';
import ProfilGuru from './components/guru/ProfilGuru';
import DataSiswa from './components/guru/DataSiswa';

function App() {
  const authUser = useStore((state) => state.authUser);

  // Jika belum login, selalu arahkan ke komponen Login
  if (!authUser) return <Login />;

  return (
    <Router>
      <div className="min-h-screen bg-gray-50">

        {/* Tampilkan Navbar dinamis sesuai role yang login */}
        {authUser.role === 'admin' && <NavbarAdmin />}
        {/* Nantinya Navbar Guru ditambahkan di sini: */}
        {authUser.role === 'guru' && <NavbarGuru />}

        <main>
          <Routes>

            {/* =======================
                RUTE KHUSUS ADMIN 
            ======================= */}
            {authUser.role === 'admin' && (
              <>
                {/* Akses path "/" langsung ke Dashboard Admin */}
                <Route path="/" element={<DashboardAdmin />} />
                <Route path="/admin/siswa" element={<ListSiswa />} />
                <Route path="/admin/guru" element={<ListGuru />} />
                <Route path="/admin/profil" element={<ProfilAdmin />} />
                <Route path="/admin/kelola-admin" element={<KelolaAdmin />} />
                <Route path="/admin/kelas" element={<KelolaKelas />} />
                <Route path="/admin/mapel" element={<KelolaMapel />} />
              </>
            )}

            {/* =======================
                 RUTE KHUSUS GURU 
                ======================= */}
            {authUser.role === 'guru' && (
              <>
                <Route path="/" element={<Navigate to="/guru/dashboard" replace />} />
                <Route path="/guru/dashboard" element={<TeacherDashboard />} />
                <Route path="/guru/profil" element={<ProfilGuru />} />
                {/* PERBAIKAN DI SINI: Tambahkan /:id_kelas agar parameter tertangkap */}
                <Route path="/guru/siswa/:id_kelas" element={<DataSiswa />} />
                <Route path="/guru/input-nilai/:id_kelas" element={<InputNilai />} />
              </>
            )}

            {/* =======================
                FALLBACK ROUTE 
            ======================= */}
            {/* Jika role tidak dikenali atau mengetik URL ngawur, kembalikan ke Root (/) */}
            <Route path="*" element={<Navigate to="/" replace />} />

          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;