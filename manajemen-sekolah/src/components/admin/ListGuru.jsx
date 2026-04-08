import React, { useState, useEffect } from 'react';
import { BookOpen, Plus, Edit, Trash2, X, Save, RefreshCw, UserCheck, Search, Briefcase } from 'lucide-react';
import axios from 'axios';

const KelolaGuru = () => {
    const [guruList, setGuruList] = useState([]);
    const [mapelList, setMapelList] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isEditMode, setIsEditMode] = useState(false);
    const [formData, setFormData] = useState({
        id: null,
        name: "",
        nip: "",
        username: "",
        password: "",
        mata_pelajaran: "", // Ini akan jadi Spesialisasi Utama
        no_wa: "",
        jenis_kelamin: "Laki-laki"
    });

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const token = localStorage.getItem('token');
            const headers = { Authorization: `Bearer ${token}` };

            const [resUsers, resMapel] = await Promise.all([
                axios.get('http://localhost:5000/api/users', { headers }),
                axios.get('http://localhost:5000/api/mapel', { headers })
            ]);

            setGuruList(resUsers.data.filter(u => u.role === 'guru'));
            setMapelList(resMapel.data);
        } catch (error) {
            console.error("Gagal menarik data:", error);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => { fetchData(); }, []);

    const openAddModal = () => {
        setIsEditMode(false);
        setFormData({ id: null, name: "", nip: "", username: "", password: "", mata_pelajaran: "", no_wa: "", jenis_kelamin: "Laki-laki" });
        setIsModalOpen(true);
    };

    const handleSimpan = async (e) => {
        e.preventDefault();
        try {
            const token = localStorage.getItem('token');
            const headers = { Authorization: `Bearer ${token}` };

            if (isEditMode) {
                // Untuk edit guru, kita gunakan endpoint profile atau buat endpoint khusus update user
                await axios.put(`http://localhost:5000/api/users/profile/${formData.id}`, formData, { headers });
            } else {
                const payload = { ...formData, role: 'guru' };
                await axios.post('http://localhost:5000/api/users', payload, { headers });
            }

            alert("Data guru berhasil disimpan!");
            setIsModalOpen(false);
            fetchData();
        } catch (error) {
            alert(error.response?.data?.message || "Terjadi kesalahan.");
        }
    };

    const filteredGuru = guruList.filter(g =>
        g.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.nip && g.nip.includes(searchTerm))
    );

    return (
        <div className="max-w-[90rem] mx-auto p-6 mt-4 animate-fade-in-up">

            <div className="mb-8 flex flex-col md:flex-row justify-between md:items-end gap-4">
                <div>
                    <h1 className="text-3xl font-extrabold text-gray-900">Manajemen Tenaga Pendidik</h1>
                    <p className="text-gray-500 mt-1">Kelola data guru dan mata pelajaran mereka.</p>
                </div>
                <button onClick={openAddModal} className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-900 transition shadow-md">
                    <Plus size={20} /> Tambah Guru
                </button>
            </div>

            <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="p-6 border-b border-gray-100 bg-gray-50/50">
                    <div className="relative w-full sm:w-96">
                        <Search size={18} className="absolute inset-y-0 left-4 top-3 text-gray-400" />
                        <input
                            type="text" placeholder="Cari nama atau NIP guru..."
                            className="w-full pl-11 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                            value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="bg-gray-50 text-gray-500 text-sm font-semibold uppercase tracking-wider border-b border-gray-100">
                                <th className="px-6 py-4">Nama Guru</th>
                                <th className="px-6 py-4">NIP</th>
                                <th className="px-6 py-4">Mata Pelajaran</th>
                                <th className="px-6 py-4">Kontak (WA)</th>
                                <th className="px-6 py-4 text-center">Aksi</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {isLoading ? (
                                <tr><td colSpan="5" className="text-center py-10">Memuat data...</td></tr>
                            ) : filteredGuru.map((guru) => (
                                <tr key={guru.id} className="hover:bg-blue-50/30 transition">
                                    <td className="px-6 py-4">
                                        <p className="font-bold text-gray-900">{guru.name}</p>
                                        <p className="text-xs text-gray-500">{guru.username || 'user-guru'}</p>
                                    </td>
                                    <td className="px-6 py-4 font-mono text-sm">{guru.nip || '-'}</td>
                                    <td className="px-6 py-4">
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-sm font-bold border border-emerald-100">
                                            <BookOpen size={14} /> {guru.mata_pelajaran || 'Umum'}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-gray-600 text-sm">{guru.no_wa || '-'}</td>
                                    <td className="px-6 py-4 text-center">
                                        <button className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg mr-2"><Edit size={18} /></button>
                                        <button className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><Trash2 size={18} /></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* MODAL TAMBAH GURU */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-sm">
                    <div className="bg-white rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl">
                        <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                            <h3 className="text-xl font-extrabold text-gray-900">Formulir Data Guru</h3>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-red-500"><X size={24} /></button>
                        </div>
                        <form onSubmit={handleSimpan} className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">Nama Lengkap</label>
                                    <input type="text" required className="w-full px-4 py-2 border rounded-xl"
                                        value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">NIP</label>
                                    <input type="text" required className="w-full px-4 py-2 border rounded-xl"
                                        value={formData.nip} onChange={(e) => setFormData({ ...formData, nip: e.target.value })} />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">No. WhatsApp</label>
                                    <input type="text" className="w-full px-4 py-2 border rounded-xl"
                                        value={formData.no_wa} onChange={(e) => setFormData({ ...formData, no_wa: e.target.value })} />
                                </div>

                                {/* DROPDOWN MAPEL SPESIALISASI */}
                                <div>
                                    <label className="block text-sm font-bold text-blue-700 mb-2 flex items-center gap-2">
                                        <Briefcase size={16} /> Mata Pelajaran
                                    </label>
                                    <select
                                        className="w-full px-4 py-2.5 border border-blue-200 bg-blue-50 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                                        value={formData.mata_pelajaran}
                                        onChange={(e) => setFormData({ ...formData, mata_pelajaran: e.target.value })}
                                    >
                                        <option value="">-- Pilih Mata Pelajaran --</option>
                                        {mapelList.map(m => (
                                            <option key={m.id} value={m.nama_mapel}>{m.nama_mapel}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {!isEditMode && (
                                <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100">
                                    <p className="text-xs font-bold text-gray-400 uppercase mb-3">Kredensial Login</p>
                                    <div className="grid grid-cols-2 gap-4">
                                        <input type="text" placeholder="Username (Opsional)" className="px-4 py-2 border rounded-xl"
                                            value={formData.username} onChange={(e) => setFormData({ ...formData, username: e.target.value })} />
                                        <input type="password" required placeholder="Password Baru" className="px-4 py-2 border rounded-xl"
                                            value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} />
                                    </div>
                                </div>
                            )}

                            <div className="pt-4 flex justify-end gap-3">
                                <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-gray-500 font-bold">Batal</button>
                                <button type="submit" className="px-8 py-2.5 bg-blue-600 text-white rounded-xl font-bold shadow-lg hover:bg-blue-700 transition">
                                    Simpan Guru
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default KelolaGuru;