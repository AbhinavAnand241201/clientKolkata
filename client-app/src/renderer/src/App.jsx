import React, { useState, useEffect } from 'react';
import { auth, db, googleProvider, signInWithPopup, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, doc, updateDoc, deleteDoc } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const SCHEME_OPTIONS = [
  'MIS 5yr',
  'KVP 9.7 month',
  'NSC 5yr',
  'RD 5yr',
  'TD 1yr',
  'TD 2yr',
  'TD 3yr',
  'TD 5yr'
];

const SCHEME_COLORS = {
  'MIS 5yr': 'bg-red-100 text-red-700 border-red-200',
  'KVP 9.7 month': 'bg-amber-100 text-amber-700 border-amber-200',
  'NSC 5yr': 'bg-indigo-100 text-indigo-700 border-indigo-200',
  'RD 5yr': 'bg-teal-100 text-teal-700 border-teal-200',
  'TD 1yr': 'bg-emerald-100 text-emerald-700 border-emerald-200',
  'TD 2yr': 'bg-emerald-100 text-emerald-700 border-emerald-200',
  'TD 3yr': 'bg-emerald-100 text-emerald-700 border-emerald-200',
  'TD 5yr': 'bg-emerald-100 text-emerald-700 border-emerald-200'
};

function App() {
  const [user, setUser] = useState(null);
  const [records, setRecords] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("active"); 
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });
  const [editingRecord, setEditingRecord] = useState(null);
  const [viewMode, setViewMode] = useState('all'); // 'all', 'matured', 'maturity1month', 'grouped'
  const [groupedBy, setGroupedBy] = useState(null); // phone or aadhaar
  const [schemeFilter, setSchemeFilter] = useState('all');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  // Form State
  const [form, setForm] = useState({
    schemeName: "",
    partyName: "",
    mobile: "",
    address: "",
    panNumber: "",
    aadhaarNumber: "",
    amount: "",
    issueDate: "",
    maturityDate: "",
    notes: ""
  });

  // Tools
  const [showCalculator, setShowCalculator] = useState(false);
  const [calc, setCalc] = useState({ p: "", r: "", t: "", result: 0 });
  const [receiptItem, setReceiptItem] = useState(null);

  // --- AUTH & SYNC ---
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, setUser);
    return () => unsub();
  }, []);
  
  useEffect(() => {
    if (!user) return;
    // Single shared collection for the clerk: all client investments in one place
    const recordsRef = collection(db, "records");
    const q = query(recordsRef, orderBy("createdAt", "desc"));
    const unsub = onSnapshot(q, (snap) => {
      setRecords(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [user]);

  // Dark mode persistence
  useEffect(() => {
    localStorage.setItem('darkMode', JSON.stringify(darkMode));
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // --- ACTIONS ---
  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.partyName || !form.schemeName) {
      alert('Please fill Party Name and Scheme Name');
      return;
    }
    setLoading(true);
    try {
      const recordData = {
        ...form,
        clerkUid: user.uid,
        status: 'active',
        createdAt: serverTimestamp(),
        searchKey: `${form.partyName} ${form.mobile} ${form.aadhaarNumber} ${form.panNumber} ${form.notes}`.toLowerCase()
      };

      if (editingRecord) {
        await updateDoc(doc(db, "records", editingRecord.id), recordData);
        setEditingRecord(null);
      } else {
        await addDoc(collection(db, "records"), recordData);
      }

      setForm({
        schemeName: "",
        partyName: "",
        mobile: "",
        address: "",
        panNumber: "",
        aadhaarNumber: "",
        amount: "",
        issueDate: "",
        maturityDate: "",
        notes: ""
      });
    } catch (e) {
      alert(e.message);
    }
    setLoading(false);
  };

  const handleEdit = (record) => {
    setEditingRecord(record);
    setForm({
      schemeName: record.schemeName || "",
      partyName: record.partyName || "",
      mobile: record.mobile || "",
      address: record.address || "",
      panNumber: record.panNumber || "",
      aadhaarNumber: record.aadhaarNumber || "",
      amount: record.amount || "",
      issueDate: record.issueDate || "",
      maturityDate: record.maturityDate || "",
      notes: record.notes || ""
    });
    // Scroll to form
    document.querySelector('.form-sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDelete = async (record) => {
    if (window.confirm(`Delete record for ${record.partyName}?`)) {
      try {
        await deleteDoc(doc(db, "records", record.id));
      } catch (e) {
        alert(e.message);
      }
    }
  };

  const cancelEdit = () => {
    setEditingRecord(null);
    setForm({
      schemeName: "",
      partyName: "",
      mobile: "",
      address: "",
      panNumber: "",
      aadhaarNumber: "",
      amount: "",
      issueDate: "",
      maturityDate: "",
      notes: ""
    });
  };

  const toggleStatus = async (item) => {
    if (window.confirm("Move to " + (item.status === 'settled' ? "Active?" : "History?"))) {
      await updateDoc(doc(db, "records", item.id), {
        status: item.status === 'settled' ? 'active' : 'settled'
      });
    }
  };

  const calculateInterest = () => {
    const res = Number(calc.p) + (Number(calc.p) * Number(calc.r) * Number(calc.t)) / 100;
    setCalc({ ...calc, result: res });
  };

  // --- MATURITY ALERTS ---
  const normalizeDate = (d) => {
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return null;
    date.setHours(0, 0, 0, 0);
    return date;
  };

  const getMaturedRecords = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return records.filter(r => {
      if (!r.maturityDate) return false;
      const maturityDate = normalizeDate(r.maturityDate);
      if (!maturityDate) return false;
      return maturityDate < today && (r.status || 'active') === 'active';
    });
  };

  const getMaturityBetween = (startDays, endDays) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() + startDays);
    const end = new Date(today);
    end.setDate(end.getDate() + endDays);

    return records.filter(r => {
      if (!r.maturityDate) return false;
      const maturityDate = normalizeDate(r.maturityDate);
      if (!maturityDate) return false;
      return maturityDate >= start && maturityDate <= end && (r.status || 'active') === 'active';
    });
  };

  const getMaturityTomorrow = () => getMaturityBetween(1, 1);
  const getMaturityIn7Days = () => getMaturityBetween(1, 7);
  const getMaturityIn30Days = () => getMaturityBetween(1, 30);

  // --- GROUPING BY USER ---
  const groupByUser = (key) => {
    const groups = {};
    records.forEach(r => {
      const groupKey = r[key] || 'unknown';
      if (!groups[groupKey]) {
        groups[groupKey] = [];
      }
      groups[groupKey].push(r);
    });
    return groups;
  };

  // --- FILTERING & SEARCH ---
  let filtered = records.filter(r => (r.status || 'active') === tab);

  // Apply view mode filters
  if (viewMode === 'matured') {
    filtered = getMaturedRecords();
  } else if (viewMode === 'tomorrow') {
    filtered = getMaturityTomorrow();
  } else if (viewMode === 'week') {
    filtered = getMaturityIn7Days();
  } else if (viewMode === 'month') {
    filtered = getMaturityIn30Days();
  } else if (viewMode === 'grouped' && groupedBy) {
    // Grouped view - handled separately in render
    filtered = records;
  }

  // Apply search filter
  if (searchTerm) {
    const searchLower = searchTerm.toLowerCase();
    filtered = filtered.filter(r => {
      const searchKey = r.searchKey || "";
      return searchKey.includes(searchLower) ||
        r.mobile?.includes(searchTerm) ||
        r.aadhaarNumber?.includes(searchTerm) ||
        r.panNumber?.toLowerCase().includes(searchLower);
    });
  }

  // Apply scheme filter
  if (schemeFilter !== 'all') {
    filtered = filtered.filter(r => r.schemeName === schemeFilter);
  }

  // Apply amount range filter
  if (minAmount) {
    const min = Number(minAmount);
    if (!Number.isNaN(min)) {
      filtered = filtered.filter(r => Number(r.amount || 0) >= min);
    }
  }
  if (maxAmount) {
    const max = Number(maxAmount);
    if (!Number.isNaN(max)) {
      filtered = filtered.filter(r => Number(r.amount || 0) <= max);
    }
  }

  // If grouped view and search, group the filtered results
  let groupedData = null;
  if (viewMode === 'grouped' && groupedBy && searchTerm) {
    groupedData = groupByUser(groupedBy);
    // Filter groups that match search
    Object.keys(groupedData).forEach(key => {
      if (key === 'unknown' || !key.includes(searchTerm.toLowerCase())) {
        const groupMatches = groupedData[key].some(r => {
          const searchKey = r.searchKey || "";
          return searchKey.includes(searchTerm.toLowerCase());
        });
        if (!groupMatches) {
          delete groupedData[key];
        }
      }
    });
  } else if (viewMode === 'grouped' && groupedBy) {
    groupedData = groupByUser(groupedBy);
  }

  const totalAmount = filtered.reduce((sum, r) => {
    const amt = Number(r.amount || 0);
    return sum + (Number.isFinite(amt) ? amt : 0);
  }, 0);

  // --- EXPORT FUNCTIONS ---
  const exportToCSV = () => {
    const dataToExport = viewMode === 'grouped' && groupedData
      ? Object.values(groupedData).flat()
      : filtered;

    if (!dataToExport.length) {
      alert('No records to export');
      return;
    }

    const headers = ['Scheme', 'Party Name', 'Mobile', 'Aadhaar', 'PAN', 'Amount', 'Issue Date', 'Maturity Date', 'Status'];
    const rows = dataToExport.map((row) => [
      `"${String(row.schemeName ?? '').replace(/"/g, '""')}"`,
      `"${String(row.partyName ?? '').replace(/"/g, '""')}"`,
      `"${String(row.mobile ?? '').replace(/"/g, '""')}"`,
      `"${String(row.aadhaarNumber ?? '').replace(/"/g, '""')}"`,
      `"${String(row.panNumber ?? '').replace(/"/g, '""')}"`,
      row.amount ?? '',
      row.issueDate ?? '',
      row.maturityDate ?? '',
      (row.status || 'active').toUpperCase()
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Banking_Records_Export.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportToPDF = () => {
    const dataToExport = viewMode === 'grouped' && groupedData
      ? Object.values(groupedData).flat()
      : filtered;

    const doc = new jsPDF();
    doc.text("Smart Banking System - Records Report", 14, 10);

    const tableData = dataToExport.map(row => [
      row.schemeName || '-',
      row.partyName || '-',
      row.mobile || '-',
      `Rs. ${row.amount || '0'}`,
      row.issueDate || '-',
      row.maturityDate || '-',
      (row.status || 'active').toUpperCase()
    ]);

    autoTable(doc, {
      head: [['Scheme', 'Party Name', 'Mobile', 'Amount', 'Issue Date', 'Maturity', 'Status']],
      body: tableData,
      startY: 20,
    });

    doc.save('Banking_Records_Export.pdf');
  };

  // --- LOGIN SCREEN ---
  if (!user) return (
    <div className={`h-screen flex items-center justify-center ${darkMode ? 'bg-slate-900' : 'bg-[#0F172A]'} text-white`}>
      <div className={`text-center space-y-6 animate-fade-in p-10 ${darkMode ? 'bg-slate-800' : 'bg-slate-800'} rounded-2xl border border-slate-700 shadow-2xl`}>
        <h1 className="text-4xl font-bold">Smart Banking <span className="text-blue-500">System</span></h1>
        <button onClick={() => signInWithPopup(auth, googleProvider)} className="px-8 py-3 bg-white text-slate-900 font-bold rounded-xl hover:scale-105 transition">
          Sign In with Google
        </button>
      </div>
    </div>
  );

  const bgClass = darkMode ? 'bg-slate-900 text-slate-100' : 'bg-slate-50 text-slate-900';
  const cardClass = darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200';
  const inputClass = darkMode
    ? 'bg-slate-700 border-slate-600 text-slate-100 placeholder-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-500';

  // --- MAIN APP ---
  return (
    <div className={`h-screen flex flex-col ${bgClass} font-sans transition-colors duration-200`}>
      {/* HEADER */}
      <div className={`h-16 ${cardClass} border-b flex items-center justify-between px-6 shadow-lg z-20`}>
        <div className="flex items-center gap-3 font-bold text-xl">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-600 to-blue-800 rounded-lg flex items-center justify-center text-white text-sm font-extrabold shadow-lg">B</div>
          <span>Smart Banking System</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setDarkMode(!darkMode)}
            className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-slate-700 text-yellow-400 hover:bg-slate-600' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}`}
            title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {darkMode ? '☀️ Light' : '🌙 Dark'}
          </button>
          <button onClick={() => setShowCalculator(true)} className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200'}`}>
            🧮 Calculator
          </button>
          <button onClick={exportToCSV} className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-emerald-800 hover:bg-emerald-700' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}>
            📤 CSV
          </button>
          <button onClick={exportToPDF} className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-red-800 hover:bg-red-700' : 'bg-red-50 text-red-600 hover:bg-red-100'}`}>
            📄 PDF
          </button>
          <button onClick={() => signOut(auth)} className={`text-xs font-bold transition ${darkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'}`}>
            LOGOUT
          </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* LEFT: FORM SIDEBAR */}
        <div className={`w-[380px] ${cardClass} border-r flex flex-col z-10 overflow-y-auto shadow-xl form-sidebar`}>
          <div className={`p-4 ${darkMode ? 'bg-slate-900' : 'bg-slate-50'} border-b ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
            <h2 className="text-xs font-bold uppercase tracking-wider">
              {editingRecord ? '✏️ Edit Entry' : '➕ New Entry'}
            </h2>
          </div>
          <form onSubmit={handleSave} className="p-4 flex flex-col gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Scheme Name *</label>
              <select
                required
                className={`input-excel w-full ${inputClass}`}
                value={form.schemeName}
                onChange={e => setForm({...form, schemeName: e.target.value})}
              >
                <option value="">Select Scheme</option>
                {SCHEME_OPTIONS.map(scheme => (
                  <option key={scheme} value={scheme}>{scheme}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Party Name *</label>
              <input
                required
                placeholder="Enter party name"
                className={`input-excel ${inputClass}`}
                value={form.partyName}
                onChange={e => setForm({...form, partyName: e.target.value})}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Mobile</label>
                <input
                  type="tel"
                  placeholder="Mobile"
                  className={`input-excel font-mono ${inputClass}`}
                  value={form.mobile}
                  onChange={e => setForm({...form, mobile: e.target.value})}
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Aadhaar</label>
                <input
                  type="text"
                  placeholder="Aadhaar Number"
                  className={`input-excel font-mono ${inputClass}`}
                  value={form.aadhaarNumber}
                  onChange={e => setForm({...form, aadhaarNumber: e.target.value})}
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">PAN Number</label>
              <input
                type="text"
                placeholder="PAN Number"
                className={`input-excel font-mono uppercase ${inputClass}`}
                value={form.panNumber}
                onChange={e => setForm({...form, panNumber: e.target.value.toUpperCase()})}
                maxLength={10}
              />
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Address</label>
              <textarea
                placeholder="Party Address"
                rows="2"
                className={`input-excel ${inputClass}`}
                value={form.address}
                onChange={e => setForm({...form, address: e.target.value})}
              />
            </div>

            <div className={`p-3 ${darkMode ? 'bg-blue-900/30 border-blue-800' : 'bg-blue-50 border-blue-100'} rounded-lg border mt-1`}>
              <label className="text-[10px] font-bold uppercase block mb-1">Amount (₹) *</label>
              <input
                required
                type="number"
                placeholder="0.00"
                className={`w-full bg-transparent font-mono font-bold text-lg outline-none ${darkMode ? 'text-slate-100' : 'text-slate-700'}`}
                value={form.amount}
                onChange={e => setForm({...form, amount: e.target.value})}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Issue Date</label>
                <input
                  type="date"
                  className={`input-excel ${inputClass}`}
                  value={form.issueDate}
                  onChange={e => setForm({...form, issueDate: e.target.value})}
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Maturity Date</label>
                <input
                  type="date"
                  className={`input-excel ${inputClass}`}
                  value={form.maturityDate}
                  onChange={e => setForm({...form, maturityDate: e.target.value})}
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Notes</label>
              <textarea
                placeholder="Additional notes..."
                rows="2"
                className={`input-excel ${inputClass}`}
                value={form.notes}
                onChange={e => setForm({...form, notes: e.target.value})}
              />
            </div>

            <div className="flex gap-2 mt-2">
              {editingRecord && (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-200 hover:bg-slate-300'}`}
                >
                  Cancel
                </button>
              )}
              <button
                disabled={loading}
                className={`flex-1 py-2.5 ${darkMode ? 'bg-blue-700 hover:bg-blue-600' : 'bg-slate-900 hover:bg-slate-800'} text-white text-sm font-bold rounded-lg shadow-lg transition`}
              >
                {loading ? "Saving..." : editingRecord ? "Update Record" : "Save Record"}
              </button>
            </div>
          </form>
        </div>

        {/* RIGHT: DATA GRID */}
        <div className={`flex-1 flex flex-col ${darkMode ? 'bg-slate-900/50' : 'bg-slate-50/50'} overflow-hidden`}>
          <div className={`px-5 py-3 flex flex-col gap-3 ${cardClass} border-b ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`flex ${darkMode ? 'bg-slate-700' : 'bg-slate-100'} rounded p-1`}>
                  <button
                    onClick={() => { setTab('active'); setViewMode('all'); setGroupedBy(null); }}
                    className={`px-3 py-1 text-xs font-bold rounded transition ${tab === 'active' && viewMode === 'all' ? (darkMode ? 'bg-slate-600 shadow' : 'bg-white shadow') : ''}`}
                  >
                    Active
                  </button>
                  <button
                    onClick={() => { setTab('settled'); setViewMode('all'); setGroupedBy(null); }}
                    className={`px-3 py-1 text-xs font-bold rounded transition ${tab === 'settled' && viewMode === 'all' ? (darkMode ? 'bg-slate-600 shadow' : 'bg-white shadow') : ''}`}
                  >
                    History
                  </button>
                </div>
                <div className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {filtered.length} record{filtered.length === 1 ? '' : 's'} • Total Rs.{' '}
                  {totalAmount.toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  className={`input-excel w-56 ${inputClass}`}
                  placeholder="Search name, mobile, Aadhaar, PAN..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            {/* ADVANCED FILTERS */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className={`text-[10px] uppercase font-bold ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>Scheme</span>
                <select
                  className={`input-excel w-40 text-xs ${inputClass}`}
                  value={schemeFilter}
                  onChange={(e) => setSchemeFilter(e.target.value)}
                >
                  <option value="all">All</option>
                  {SCHEME_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] uppercase font-bold ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>Amount</span>
                <input
                  type="number"
                  className={`input-excel w-24 text-xs font-mono ${inputClass}`}
                  placeholder="Min"
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                />
                <span className={`text-xs ${darkMode ? 'text-slate-500' : 'text-slate-500'}`}>to</span>
                <input
                  type="number"
                  className={`input-excel w-24 text-xs font-mono ${inputClass}`}
                  placeholder="Max"
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                />
              </div>
              {(schemeFilter !== 'all' || minAmount || maxAmount || searchTerm) && (
                <button
                  type="button"
                  onClick={() => {
                    setSchemeFilter('all');
                    setMinAmount('');
                    setMaxAmount('');
                    setSearchTerm('');
                  }}
                  className={`px-3 py-1 text-[11px] font-bold rounded-full border ${darkMode ? 'bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'}`}
                >
                  Clear search filters
                </button>
              )}
            </div>

            {/* ALERT BUTTONS */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  setViewMode('matured');
                  setTab('active');
                  setGroupedBy(null);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'matured' ? (darkMode ? 'bg-red-700 text-white' : 'bg-red-100 text-red-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                🔴 Matured ({getMaturedRecords().length})
              </button>
              <button
                onClick={() => {
                  setViewMode('tomorrow');
                  setTab('active');
                  setGroupedBy(null);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'tomorrow' ? (darkMode ? 'bg-yellow-700 text-white' : 'bg-yellow-100 text-yellow-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                📅 Tomorrow ({getMaturityTomorrow().length})
              </button>
              <button
                onClick={() => {
                  setViewMode('week');
                  setTab('active');
                  setGroupedBy(null);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'week' ? (darkMode ? 'bg-orange-700 text-white' : 'bg-orange-100 text-orange-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                ⚠️ Next 7 Days ({getMaturityIn7Days().length})
              </button>
              <button
                onClick={() => {
                  setViewMode('month');
                  setTab('active');
                  setGroupedBy(null);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'month' ? (darkMode ? 'bg-lime-700 text-white' : 'bg-lime-100 text-lime-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                📆 Next 30 Days ({getMaturityIn30Days().length})
              </button>
              <button
                onClick={() => {
                  setViewMode('grouped');
                  setGroupedBy('mobile');
                  setSearchTerm('');
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'grouped' && groupedBy === 'mobile' ? (darkMode ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                👥 Group by Mobile
              </button>
              <button
                onClick={() => {
                  setViewMode('grouped');
                  setGroupedBy('aadhaarNumber');
                  setSearchTerm('');
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded transition ${viewMode === 'grouped' && groupedBy === 'aadhaarNumber' ? (darkMode ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-700') : (darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200')}`}
              >
                🆔 Group by Aadhaar
              </button>
              {(viewMode === 'matured' || viewMode === 'tomorrow' || viewMode === 'week' || viewMode === 'month' || viewMode === 'grouped') && (
                <button
                  onClick={() => {
                    setViewMode('all');
                    setGroupedBy(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200'}`}
                >
                  ✕ Clear Filters
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            {viewMode === 'grouped' && groupedData ? (
              // GROUPED VIEW
              <div className="p-4 space-y-6">
                {Object.entries(groupedData).map(([key, groupRecords]) => {
                  if (!groupRecords.length) return null;
                  const groupTotal = groupRecords.reduce((sum, r) => sum + Number(r.amount || 0), 0);
                  return (
                    <div key={key} className={`${cardClass} border rounded-lg p-4 shadow-lg`}>
                      <div className="flex items-center justify-between mb-3 pb-2 border-b">
                        <div>
                          <h3 className="font-bold text-lg">
                            {groupedBy === 'mobile' ? `📱 Mobile: ${key}` : `🆔 Aadhaar: ${key}`}
                          </h3>
                          <p className="text-xs opacity-70">
                            {groupRecords[0].partyName} • {groupRecords.length} investment{groupRecords.length === 1 ? '' : 's'} • Total: Rs. {groupTotal.toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-2">
                        {groupRecords.map((r) => (
                          <div key={r.id} className={`p-3 rounded border ${darkMode ? 'bg-slate-900/50 border-slate-700' : 'bg-slate-50 border-slate-200'} flex items-center justify-between`}>
                            <div className="flex-1">
                              <div className="flex items-center gap-2">
                                {(() => {
                                  const schemeClass = SCHEME_COLORS[r.schemeName] || (darkMode ? 'bg-slate-800 text-slate-100 border-slate-600' : 'bg-slate-100 text-slate-700 border-slate-200');
                                  return (
                                    <span className={`inline-flex items-center px-2 py-1 text-[11px] font-bold rounded-full border ${schemeClass}`}>
                                      {r.schemeName || 'N/A'}
                                    </span>
                                  );
                                })()}
                                <span className="font-semibold">{r.partyName}</span>
                              </div>
                              <div className="text-xs opacity-70">
                                Amount: Rs. {Number(r.amount || 0).toLocaleString()} • 
                                Maturity: {r.maturityDate || 'N/A'}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => handleEdit(r)} className="text-blue-500 hover:text-blue-600" title="Edit">✏️</button>
                              <button onClick={() => handleDelete(r)} className="text-red-500 hover:text-red-600" title="Delete">🗑️</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              // TABLE VIEW
            <table className="w-full text-left text-sm border-collapse">
                <thead className={`${darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-50 text-slate-500'} text-[10px] font-extrabold uppercase sticky top-0 z-10 shadow-sm`}>
                  <tr>
                    <th className="px-5 py-3">Scheme</th>
                    <th className="px-5 py-3">Party</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                    <th className="px-5 py-3">Dates</th>
                    <th className="px-5 py-3">ID Details</th>
                    <th className="px-5 py-3 text-center">Actions</th>
                  </tr>
              </thead>
                <tbody className={`${darkMode ? 'divide-slate-700' : 'divide-slate-100'}`}>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="px-5 py-8 text-center opacity-50">
                        No records found
                      </td>
                    </tr>
                  ) : (
                    filtered.map((r) => {
                      const isMatured = r.maturityDate && new Date(r.maturityDate) < new Date();
                      const schemeClass = SCHEME_COLORS[r.schemeName] || (darkMode ? 'bg-slate-800 text-slate-100 border-slate-600' : 'bg-slate-100 text-slate-700 border-slate-200');
                      return (
                        <tr key={r.id} className={`${darkMode ? 'hover:bg-slate-800/50' : 'hover:bg-blue-50/30'} group border-b ${darkMode ? 'border-slate-700' : 'border-slate-100'}`}>
                          <td className="px-5 py-3">
                            <span className={`inline-flex items-center px-2 py-1 text-[11px] font-bold rounded-full border ${schemeClass}`}>
                              {r.schemeName || '-'}
                            </span>
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-bold">{r.partyName}</div>
                            <div className={`text-xs font-mono ${darkMode ? 'text-slate-400' : 'text-slate-400'}`}>
                              {r.mobile}
                            </div>
                            {r.address && (
                              <div className={`text-xs ${darkMode ? 'text-slate-500' : 'text-slate-500'} mt-1`}>
                                {r.address.length > 30 ? r.address.substring(0, 30) + '...' : r.address}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-bold">
                            Rs. {Number(r.amount || 0).toLocaleString()}
                          </td>
                          <td className="px-5 py-3 text-xs">
                            <div>Issue: {r.issueDate || '-'}</div>
                            <div className={isMatured ? 'text-red-500 font-bold' : ''}>
                              Maturity: {r.maturityDate || '-'}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-xs">
                            {r.aadhaarNumber && (
                              <div className="font-mono">Aadhaar: {r.aadhaarNumber}</div>
                            )}
                            {r.panNumber && (
                              <div className="font-mono uppercase">PAN: {r.panNumber}</div>
                            )}
                          </td>
                    <td className="px-5 py-3 text-center opacity-40 group-hover:opacity-100 transition">
                            <div className="flex items-center justify-center gap-2">
                              <button onClick={() => handleEdit(r)} className="hover:text-blue-600" title="Edit">✏️</button>
                              <button onClick={() => handleDelete(r)} className="hover:text-red-600" title="Delete">🗑️</button>
                              <button onClick={() => setReceiptItem(r)} className="hover:text-blue-600" title="Print">🖨️</button>
                              <button onClick={() => toggleStatus(r)} className="hover:text-green-600" title="Toggle Status">✓</button>
                            </div>
                    </td>
                  </tr>
                      );
                    })
                  )}
              </tbody>
            </table>
            )}
          </div>
        </div>
      </div>

      {/* MODALS */}
      {showCalculator && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className={`${cardClass} p-5 rounded-xl shadow-2xl w-72 border`}>
            <div className="flex justify-between mb-4">
              <h3 className="font-bold">Calculator</h3>
              <button onClick={() => setShowCalculator(false)} className="text-red-500 font-bold hover:text-red-600">✕</button>
            </div>
            <div className="space-y-2">
              <input
                type="number"
                placeholder="Principal"
                className={`input-excel ${inputClass}`}
                value={calc.p}
                onChange={e => setCalc({...calc, p: e.target.value})}
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Rate %"
                  className={`input-excel ${inputClass}`}
                  value={calc.r}
                  onChange={e => setCalc({...calc, r: e.target.value})}
                />
                <input
                  type="number"
                  placeholder="Time (years)"
                  className={`input-excel ${inputClass}`}
                  value={calc.t}
                  onChange={e => setCalc({...calc, t: e.target.value})}
                />
              </div>
              <button
                onClick={calculateInterest}
                className={`w-full py-2 ${darkMode ? 'bg-blue-700 hover:bg-blue-600' : 'bg-blue-600 hover:bg-blue-700'} text-white font-bold rounded transition`}
              >
                Result: ₹{calc.result.toLocaleString()}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {receiptItem && (
        <div className={`fixed inset-0 ${darkMode ? 'bg-slate-900' : 'bg-white'} z-[100] flex flex-col p-10`}>
          <div className="no-print absolute top-5 right-5 flex gap-2">
            <button onClick={() => window.print()} className="bg-blue-600 text-white px-4 py-2 rounded font-bold hover:bg-blue-700">
              PRINT
            </button>
            <button onClick={() => setReceiptItem(null)} className="bg-red-500 text-white px-4 py-2 rounded font-bold hover:bg-red-600">
              CLOSE
            </button>
          </div>
          <div className="border-4 border-slate-800 p-10 h-full max-w-3xl mx-auto w-full flex flex-col">
            <h1 className="text-4xl font-serif font-bold text-center border-b-2 border-slate-800 pb-5 mb-10">
              PAYMENT RECEIPT
            </h1>
             <div className="flex-1 font-serif text-xl space-y-6">
               <p>Received from <strong>{receiptItem.partyName}</strong> (Ph: {receiptItem.mobile}),</p>
              <p>Scheme: <strong>{receiptItem.schemeName || 'N/A'}</strong></p>
              <p>The sum of <span className="bg-slate-100 px-3 py-1 font-bold">Rs. {Number(receiptItem.amount || 0).toLocaleString()}</span></p>
              <p className="text-base text-slate-500">Issue Date: {receiptItem.issueDate || 'N/A'}</p>
              <p className="text-base text-slate-500">Maturity Date: {receiptItem.maturityDate || 'N/A'}</p>
              {receiptItem.aadhaarNumber && (
                <p className="text-base text-slate-500">Aadhaar: {receiptItem.aadhaarNumber}</p>
              )}
              {receiptItem.panNumber && (
                <p className="text-base text-slate-500">PAN: {receiptItem.panNumber}</p>
              )}
            </div>
            <div className="flex justify-between mt-10 border-t border-slate-400 pt-5">
              <p>Authorized Signatory</p>
              <p>Customer Signature</p>
             </div>
          </div>
        </div>
      )}

      <style>{`
        .input-excel {
          width: 100%;
          border: 1px solid;
          border-radius: 0.5rem;
          padding: 0.375rem 0.5rem;
          font-size: 0.875rem;
          outline: none;
          transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
        }

        .input-excel:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.25);
        }

        @media print {
          .no-print {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}

export default App;
