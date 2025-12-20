import React, { useState, useEffect } from 'react';
import { auth, db, googleProvider, signInWithGoogle, getRedirectResult, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, doc, updateDoc, deleteDoc, getDocs, setDoc } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Default schemes - will be replaced by user's custom schemes from Firebase
const DEFAULT_SCHEMES = [
  { name: 'MIS 5yr', duration: 5, unit: 'years' },
  { name: 'KVP 9.7 month', duration: 9.7, unit: 'months' },
  { name: 'NSC 5yr', duration: 5, unit: 'years' },
  { name: 'RD 5yr', duration: 5, unit: 'years' },
  { name: 'TD 1yr', duration: 1, unit: 'years' },
  { name: 'TD 2yr', duration: 2, unit: 'years' },
  { name: 'TD 3yr', duration: 3, unit: 'years' },
  { name: 'TD 5yr', duration: 5, unit: 'years' }
];

// Color palette for schemes (cycles through colors)
const SCHEME_COLOR_PALETTE = [
  { light: 'bg-red-100 text-red-700 border-red-200', dark: 'bg-red-900/30 text-red-300 border-red-700' },
  { light: 'bg-amber-100 text-amber-700 border-amber-200', dark: 'bg-amber-900/30 text-amber-300 border-amber-700' },
  { light: 'bg-indigo-100 text-indigo-700 border-indigo-200', dark: 'bg-indigo-900/30 text-indigo-300 border-indigo-700' },
  { light: 'bg-teal-100 text-teal-700 border-teal-200', dark: 'bg-teal-900/30 text-teal-300 border-teal-700' },
  { light: 'bg-emerald-100 text-emerald-700 border-emerald-200', dark: 'bg-emerald-900/30 text-emerald-300 border-emerald-700' },
  { light: 'bg-blue-100 text-blue-700 border-blue-200', dark: 'bg-blue-900/30 text-blue-300 border-blue-700' },
  { light: 'bg-purple-100 text-purple-700 border-purple-200', dark: 'bg-purple-900/30 text-purple-300 border-purple-700' },
  { light: 'bg-pink-100 text-pink-700 border-pink-200', dark: 'bg-pink-900/30 text-pink-300 border-pink-700' }
];

const getSchemeColor = (schemeName, schemes, darkMode) => {
  const index = schemes.findIndex(s => s.name === schemeName);
  if (index === -1) {
    return darkMode ? 'bg-slate-800 text-slate-100 border-slate-600' : 'bg-slate-100 text-slate-700 border-slate-200';
  }
  const colorIndex = index % SCHEME_COLOR_PALETTE.length;
  return darkMode ? SCHEME_COLOR_PALETTE[colorIndex].dark : SCHEME_COLOR_PALETTE[colorIndex].light;
};

function App() {
  const [user, setUser] = useState(null);
  const [records, setRecords] = useState([]);
  const [schemes, setSchemes] = useState(DEFAULT_SCHEMES); // Dynamic schemes from Firebase
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("active"); 
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });
  const [editingRecord, setEditingRecord] = useState(null);
  const [viewMode, setViewMode] = useState('all');
  const [groupedBy, setGroupedBy] = useState(null);
  const [schemeFilter, setSchemeFilter] = useState('all');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [showSettings, setShowSettings] = useState(false);
  const [editingScheme, setEditingScheme] = useState(null);
  const [newScheme, setNewScheme] = useState({ name: '', duration: '', unit: 'years' });

  // Form State
  const [form, setForm] = useState({
    schemeName: "",
    depositorName: "", // Changed from partyName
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
  const [calc, setCalc] = useState({ p: "", r: "", t: "", result: 0, mode: 'simple' });
  const [receiptItem, setReceiptItem] = useState(null);

  // --- AUTH & SYNC ---
  useEffect(() => {
    // Handle OAuth redirect result (for production builds)
    getRedirectResult(auth).then((result) => {
      if (result) {
        console.log('Login successful via redirect:', result.user.email);
      }
    }).catch((error) => {
      if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
        console.error('Redirect auth error:', error);
      }
    });

    const unsub = onAuthStateChanged(auth, (user) => {
      setUser(user);
      if (user) {
        console.log('User logged in:', user.email);
      } else {
        console.log('User logged out');
      }
    });
    return () => unsub();
  }, []);

  // Load user's custom schemes from Firebase
  useEffect(() => {
    if (!user) {
      setSchemes(DEFAULT_SCHEMES);
      return;
    }
    
    const loadSchemes = async () => {
      try {
        const schemesRef = collection(db, "users", user.uid, "schemes");
        const snapshot = await getDocs(schemesRef);
        
        if (snapshot.empty) {
          // First time user - initialize with default schemes
          const defaultSchemesRef = doc(db, "users", user.uid, "schemes", "default");
          await setDoc(defaultSchemesRef, { schemes: DEFAULT_SCHEMES, createdAt: serverTimestamp() });
          setSchemes(DEFAULT_SCHEMES);
        } else {
          // Load user's custom schemes
          const schemesData = snapshot.docs[0].data();
          if (schemesData.schemes && Array.isArray(schemesData.schemes)) {
            setSchemes(schemesData.schemes);
          } else {
            setSchemes(DEFAULT_SCHEMES);
          }
        }
      } catch (error) {
        console.error('Error loading schemes:', error);
        setSchemes(DEFAULT_SCHEMES);
      }
    };
    
    loadSchemes();
  }, [user]);

  // Sync schemes changes to Firebase
  const saveSchemesToFirebase = async (updatedSchemes) => {
    if (!user) return;
    try {
      const schemesRef = doc(db, "users", user.uid, "schemes", "default");
      await setDoc(schemesRef, { 
        schemes: updatedSchemes, 
        updatedAt: serverTimestamp() 
      }, { merge: true });
      setSchemes(updatedSchemes);
      alert('Schemes saved successfully!');
    } catch (error) {
      console.error('Error saving schemes:', error);
      alert('Error saving schemes: ' + error.message);
    }
  };

  // Per-user data isolation: users/{uid}/records
  useEffect(() => {
    if (!user) {
      setRecords([]);
      return;
    }
    
    const userRecordsRef = collection(db, "users", user.uid, "records");
    const q = query(userRecordsRef, orderBy("createdAt", "desc"));
    
    const unsub = onSnapshot(
      q,
      (snap) => {
        const recordsData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRecords(recordsData);
        console.log(`Loaded ${recordsData.length} records for user ${user.email}`);
      },
      (error) => {
        console.error('Firestore error:', error);
        alert('Error loading data. Please refresh the page.');
      }
    );
    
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

  // Auto-calculate maturity date when scheme is selected (using dynamic schemes)
  const handleSchemeChange = (schemeName) => {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];
    
    let maturityDateStr = '';
    const selectedScheme = schemes.find(s => s.name === schemeName);
    
    if (selectedScheme) {
      const maturityDate = new Date(today);
      
      if (selectedScheme.unit === 'months') {
        // Handle months
        maturityDate.setMonth(maturityDate.getMonth() + Math.round(selectedScheme.duration));
      } else {
        // Handle years
        maturityDate.setFullYear(maturityDate.getFullYear() + Math.floor(selectedScheme.duration));
        const extraMonths = (selectedScheme.duration % 1) * 12;
        if (extraMonths > 0) {
          maturityDate.setMonth(maturityDate.getMonth() + Math.round(extraMonths));
        }
      }
      
      maturityDateStr = maturityDate.toISOString().split('T')[0];
    }
    
    setForm({
      ...form,
      schemeName,
      issueDate: todayStr,
      maturityDate: maturityDateStr
    });
  };

  // Input validation
  const validateForm = () => {
    const errors = {};
    
    if (form.mobile && form.mobile.replace(/\D/g, '').length !== 10) {
      errors.mobile = 'Mobile number must be exactly 10 digits';
    }
    
    if (form.aadhaarNumber && form.aadhaarNumber.replace(/\D/g, '').length !== 12) {
      errors.aadhaarNumber = 'Aadhaar number must be exactly 12 digits';
    }
    
    if (form.panNumber && form.panNumber.length !== 10) {
      errors.panNumber = 'PAN number must be exactly 10 characters';
    }
    
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Format phone number (digits only, max 10)
  const handleMobileChange = (value) => {
    const digits = value.replace(/\D/g, '').slice(0, 10);
    setForm({ ...form, mobile: digits });
    if (formErrors.mobile) {
      setFormErrors({ ...formErrors, mobile: null });
    }
  };

  // Format Aadhaar (digits only, max 12)
  const handleAadhaarChange = (value) => {
    const digits = value.replace(/\D/g, '').slice(0, 12);
    setForm({ ...form, aadhaarNumber: digits });
    if (formErrors.aadhaarNumber) {
      setFormErrors({ ...formErrors, aadhaarNumber: null });
    }
  };

  // Format PAN (alphanumeric, uppercase, max 10)
  const handlePANChange = (value) => {
    const cleaned = value.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 10);
    setForm({ ...form, panNumber: cleaned });
    if (formErrors.panNumber) {
      setFormErrors({ ...formErrors, panNumber: null });
    }
  };

  // --- ACTIONS ---
  const handleSave = async (e) => {
    e.preventDefault();
    
    if (!form.depositorName || !form.schemeName) {
      alert('Please fill Depositor Name and Scheme Name');
      return;
    }
    
    if (!validateForm()) {
      alert('Please fix validation errors before saving');
      return;
    }
    
    setLoading(true);
    try {
      const userRecordsRef = collection(db, "users", user.uid, "records");
      
      const recordData = {
        schemeName: form.schemeName, // Explicitly store scheme name
        depositorName: form.depositorName, // Changed from partyName
        mobile: form.mobile,
        address: form.address,
        panNumber: form.panNumber,
        aadhaarNumber: form.aadhaarNumber,
        amount: form.amount,
        issueDate: form.issueDate,
        maturityDate: form.maturityDate,
        notes: form.notes,
        uid: user.uid,
        userEmail: user.email,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        // Comprehensive search key
        searchKey: `${form.depositorName} ${form.mobile} ${form.aadhaarNumber} ${form.panNumber} ${form.address} ${form.notes} ${form.schemeName}`.toLowerCase()
      };

      if (editingRecord) {
        await updateDoc(doc(db, "users", user.uid, "records", editingRecord.id), {
          ...recordData,
          updatedAt: serverTimestamp()
        });
        setEditingRecord(null);
      } else {
        await addDoc(userRecordsRef, recordData);
      }

      // Reset form
      setForm({
        schemeName: "",
        depositorName: "",
        mobile: "",
        address: "",
        panNumber: "",
        aadhaarNumber: "",
        amount: "",
        issueDate: "",
        maturityDate: "",
        notes: ""
      });
      setFormErrors({});
      
      alert(editingRecord ? 'Record updated successfully!' : 'Record saved successfully!');
    } catch (e) {
      console.error('Save error:', e);
      alert('Error saving record: ' + e.message);
    }
    setLoading(false);
  };

  const handleEdit = (record) => {
    setEditingRecord(record);
    setForm({
      schemeName: record.schemeName || "",
      depositorName: record.depositorName || record.partyName || "", // Support old data
      mobile: record.mobile || "",
      address: record.address || "",
      panNumber: record.panNumber || "",
      aadhaarNumber: record.aadhaarNumber || "",
      amount: record.amount || "",
      issueDate: record.issueDate || "",
      maturityDate: record.maturityDate || "",
      notes: record.notes || ""
    });
    setFormErrors({});
    document.querySelector('.form-sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDelete = async (record) => {
    if (window.confirm(`Delete record for ${record.depositorName || record.partyName}? This action cannot be undone.`)) {
      try {
        await deleteDoc(doc(db, "users", user.uid, "records", record.id));
        alert('Record deleted successfully!');
      } catch (e) {
        console.error('Delete error:', e);
        alert('Error deleting record: ' + e.message);
      }
    }
  };

  const cancelEdit = () => {
    setEditingRecord(null);
    setForm({
      schemeName: "",
      depositorName: "",
      mobile: "",
      address: "",
      panNumber: "",
      aadhaarNumber: "",
      amount: "",
      issueDate: "",
      maturityDate: "",
      notes: ""
    });
    setFormErrors({});
  };

  const toggleStatus = async (item) => {
    if (window.confirm("Move to " + (item.status === 'settled' ? "Active?" : "History?"))) {
      try {
        await updateDoc(doc(db, "users", user.uid, "records", item.id), {
          status: item.status === 'settled' ? 'active' : 'settled',
          updatedAt: serverTimestamp()
        });
      } catch (e) {
        console.error('Status update error:', e);
        alert('Error updating status: ' + e.message);
      }
    }
  };

  // --- SCHEME MANAGEMENT ---
  const handleAddScheme = () => {
    if (!newScheme.name || !newScheme.duration) {
      alert('Please fill scheme name and duration');
      return;
    }
    const updatedSchemes = [...schemes, { ...newScheme, duration: Number(newScheme.duration) }];
    saveSchemesToFirebase(updatedSchemes);
    setNewScheme({ name: '', duration: '', unit: 'years' });
  };

  const handleEditScheme = (index) => {
    setEditingScheme({ index, ...schemes[index] });
    setNewScheme({ ...schemes[index], duration: String(schemes[index].duration) });
  };

  const handleUpdateScheme = () => {
    if (!newScheme.name || !newScheme.duration) {
      alert('Please fill scheme name and duration');
      return;
    }
    const updatedSchemes = [...schemes];
    updatedSchemes[editingScheme.index] = { ...newScheme, duration: Number(newScheme.duration) };
    saveSchemesToFirebase(updatedSchemes);
    setEditingScheme(null);
    setNewScheme({ name: '', duration: '', unit: 'years' });
  };

  const handleDeleteScheme = (index) => {
    if (window.confirm('Delete this scheme? Existing records will keep this scheme name.')) {
      const updatedSchemes = schemes.filter((_, i) => i !== index);
      saveSchemesToFirebase(updatedSchemes);
    }
  };

  // --- ENHANCED CALCULATOR ---
  const calculateSimpleInterest = () => {
    const principal = Number(calc.p) || 0;
    const rate = Number(calc.r) || 0;
    const time = Number(calc.t) || 0;
    const interest = (principal * rate * time) / 100;
    setCalc({ ...calc, result: principal + interest });
  };

  const calculateCompoundInterest = () => {
    const principal = Number(calc.p) || 0;
    const rate = Number(calc.r) || 0;
    const time = Number(calc.t) || 0;
    const amount = principal * Math.pow(1 + rate / 100, time);
    setCalc({ ...calc, result: amount });
  };

  const calculateEMI = () => {
    const principal = Number(calc.p) || 0;
    const rate = Number(calc.r) || 0;
    const time = Number(calc.t) || 0;
    const monthlyRate = rate / 12 / 100;
    const emi = (principal * monthlyRate * Math.pow(1 + monthlyRate, time)) / (Math.pow(1 + monthlyRate, time) - 1);
    setCalc({ ...calc, result: emi });
  };

  const handleCalculate = () => {
    if (calc.mode === 'simple') {
      calculateSimpleInterest();
    } else if (calc.mode === 'compound') {
      calculateCompoundInterest();
    } else if (calc.mode === 'emi') {
      calculateEMI();
    }
  };

  // --- MATURITY ALERTS ---
  const normalizeDate = (d) => {
    if (!d) return null;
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
    filtered = records;
  }

  // Enhanced search - search across all fields
  if (searchTerm) {
    const searchLower = searchTerm.toLowerCase().trim();
    filtered = filtered.filter(r => {
      const depositorName = r.depositorName || r.partyName || ''; // Support old data
      const partyMatch = depositorName.toLowerCase().includes(searchLower);
      const mobileMatch = r.mobile?.includes(searchTerm);
      const aadhaarMatch = r.aadhaarNumber?.includes(searchTerm);
      const panMatch = r.panNumber?.toLowerCase().includes(searchLower);
      const addressMatch = r.address?.toLowerCase().includes(searchLower);
      const schemeMatch = r.schemeName?.toLowerCase().includes(searchLower);
      const notesMatch = r.notes?.toLowerCase().includes(searchLower);
      const searchKeyMatch = r.searchKey?.includes(searchLower);
      
      return partyMatch || mobileMatch || aadhaarMatch || panMatch || 
             addressMatch || schemeMatch || notesMatch || searchKeyMatch;
    });
  }

  // Apply scheme filter (using dynamic schemes)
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

  // Grouped view data
  let groupedData = null;
  if (viewMode === 'grouped' && groupedBy) {
    groupedData = groupByUser(groupedBy);
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase().trim();
      Object.keys(groupedData).forEach(key => {
        const groupMatches = groupedData[key].some(r => {
          const depositorName = r.depositorName || r.partyName || '';
          const partyMatch = depositorName.toLowerCase().includes(searchLower);
          const mobileMatch = r.mobile?.includes(searchTerm);
          const aadhaarMatch = r.aadhaarNumber?.includes(searchTerm);
          const searchKeyMatch = r.searchKey?.includes(searchLower);
          return partyMatch || mobileMatch || aadhaarMatch || searchKeyMatch;
        });
        if (!groupMatches) {
          delete groupedData[key];
        }
      });
    }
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

    const headers = ['Scheme', 'Depositor Name', 'Mobile', 'Aadhaar', 'PAN', 'Address', 'Amount', 'Issue Date', 'Maturity Date', 'Status', 'Notes'];
    const rows = dataToExport.map((row) => [
      `"${String(row.schemeName ?? '').replace(/"/g, '""')}"`,
      `"${String((row.depositorName || row.partyName) ?? '').replace(/"/g, '""')}"`,
      `"${String(row.mobile ?? '').replace(/"/g, '""')}"`,
      `"${String(row.aadhaarNumber ?? '').replace(/"/g, '""')}"`,
      `"${String(row.panNumber ?? '').replace(/"/g, '""')}"`,
      `"${String(row.address ?? '').replace(/"/g, '""')}"`,
      row.amount ?? '',
      row.issueDate ?? '',
      row.maturityDate ?? '',
      (row.status || 'active').toUpperCase(),
      `"${String(row.notes ?? '').replace(/"/g, '""')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Banking_Records_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportToPDF = () => {
    const dataToExport = viewMode === 'grouped' && groupedData
      ? Object.values(groupedData).flat()
      : filtered;

    if (!dataToExport || dataToExport.length === 0) {
      alert('No records to export');
      return;
    }

    try {
    const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text("Smart Banking System - Records Report", 14, 10);
      doc.setFontSize(10);
      doc.text(`Generated on: ${new Date().toLocaleDateString()}`, 14, 18);
      doc.text(`Total Records: ${dataToExport.length}`, 14, 24);
      
      const tableData = dataToExport.map((row, index) => [
        index + 1,
        row.schemeName || '-',
        row.depositorName || row.partyName || '-',
        row.mobile || '-',
        `Rs. ${Number(row.amount || 0).toLocaleString()}`,
        row.issueDate || '-',
        row.maturityDate || '-',
        (row.status || 'active').toUpperCase()
    ]);

    autoTable(doc, {
        head: [['#', 'Scheme', 'Depositor Name', 'Mobile', 'Amount', 'Issue Date', 'Maturity', 'Status']],
      body: tableData,
        startY: 30,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [59, 130, 246] },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { top: 30 }
      });

      doc.save(`Banking_Records_${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (error) {
      console.error('PDF export error:', error);
      alert('Error generating PDF: ' + error.message);
    }
  };

  // --- LOGIN SCREEN ---
  if (!user) return (
    <div className={`h-screen flex items-center justify-center ${darkMode ? 'bg-slate-900' : 'bg-[#0F172A]'} text-white`}>
      <div className={`text-center space-y-6 p-10 ${darkMode ? 'bg-slate-800' : 'bg-slate-800'} rounded-2xl border border-slate-700 shadow-2xl`}>
        <h1 className="text-4xl font-bold">Smart Banking <span className="text-blue-500">System</span></h1>
        <p className="text-slate-400">Secure • Reliable • Lifetime Data Storage</p>
        <button 
          onClick={async () => {
            try {
              await signInWithGoogle();
              // If redirect was used, getRedirectResult will handle it in useEffect
            } catch (error) {
              console.error('Login error:', error);
              // Don't show alert for redirect (it's expected)
              if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
                alert('Login failed: ' + error.message);
              }
            }
          }} 
          className="px-8 py-3 bg-white text-slate-900 font-bold rounded-xl hover:scale-105 transition"
        >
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
          <span className="text-xs font-normal opacity-70">({user.email})</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowSettings(true)}
            className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200'}`}
            title="Settings - Manage Schemes"
          >
            ⚙️ Settings
          </button>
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
          <button 
            onClick={async () => {
              try {
                await signOut(auth);
                alert('Logged out successfully!');
              } catch (error) {
                console.error('Logout error:', error);
                alert('Logout failed: ' + error.message);
              }
            }} 
            className={`text-xs font-bold transition ${darkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
          >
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
                onChange={e => handleSchemeChange(e.target.value)}
              >
                <option value="">Select Scheme</option>
                {schemes.map(scheme => (
                  <option key={scheme.name} value={scheme.name}>
                    {scheme.name} ({scheme.duration} {scheme.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Depositor Name *</label>
              <input
                required
                placeholder="Enter depositor name"
                className={`input-excel ${inputClass} ${formErrors.depositorName ? 'border-red-500' : ''}`}
                value={form.depositorName}
                onChange={e => setForm({...form, depositorName: e.target.value})}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Mobile (10 digits)</label>
                <input
                  type="tel"
                  placeholder="10 digits"
                  className={`input-excel font-mono ${inputClass} ${formErrors.mobile ? 'border-red-500' : ''}`}
                  value={form.mobile}
                  onChange={e => handleMobileChange(e.target.value)}
                  maxLength={10}
                />
                {formErrors.mobile && <p className="text-[10px] text-red-500 mt-1">{formErrors.mobile}</p>}
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase mb-1 block">Aadhaar (12 digits)</label>
                <input
                  type="text"
                  placeholder="12 digits"
                  className={`input-excel font-mono ${inputClass} ${formErrors.aadhaarNumber ? 'border-red-500' : ''}`}
                  value={form.aadhaarNumber}
                  onChange={e => handleAadhaarChange(e.target.value)}
                  maxLength={12}
                />
                {formErrors.aadhaarNumber && <p className="text-[10px] text-red-500 mt-1">{formErrors.aadhaarNumber}</p>}
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">PAN Number (10 chars)</label>
              <input
                type="text"
                placeholder="ABCDE1234F"
                className={`input-excel font-mono uppercase ${inputClass} ${formErrors.panNumber ? 'border-red-500' : ''}`}
                value={form.panNumber}
                onChange={e => handlePANChange(e.target.value)}
                maxLength={10}
              />
              {formErrors.panNumber && <p className="text-[10px] text-red-500 mt-1">{formErrors.panNumber}</p>}
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase mb-1 block">Address</label>
              <textarea
                placeholder="Depositor Address"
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
                min="0"
                step="0.01"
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
                className={`flex-1 py-2.5 ${darkMode ? 'bg-blue-700 hover:bg-blue-600' : 'bg-slate-900 hover:bg-slate-800'} text-white text-sm font-bold rounded-lg shadow-lg transition disabled:opacity-50`}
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
                <select
                  className={`input-excel text-xs ${inputClass}`}
                  value={schemeFilter}
                  onChange={e => setSchemeFilter(e.target.value)}
                >
                  <option value="all">All Schemes</option>
                  {schemes.map(scheme => (
                    <option key={scheme.name} value={scheme.name}>{scheme.name}</option>
                  ))}
                </select>
                <input
                  className={`input-excel w-32 text-xs ${inputClass}`}
                  placeholder="Min Amount"
                  type="number"
                  value={minAmount}
                  onChange={e => setMinAmount(e.target.value)}
                />
                <input
                  className={`input-excel w-32 text-xs ${inputClass}`}
                  placeholder="Max Amount"
                  type="number"
                  value={maxAmount}
                  onChange={e => setMaxAmount(e.target.value)}
                />
                <input
                  className={`input-excel w-64 ${inputClass}`}
                  placeholder="Search by name, mobile, Aadhaar..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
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
              {(viewMode !== 'all' || schemeFilter !== 'all' || minAmount || maxAmount || searchTerm) && (
                <button
                  onClick={() => {
                    setViewMode('all');
                    setGroupedBy(null);
                    setSchemeFilter('all');
                    setMinAmount('');
                    setMaxAmount('');
                    setSearchTerm('');
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded transition ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200'}`}
                >
                  ✕ Clear All Filters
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
                            {groupRecords[0].depositorName || groupRecords[0].partyName} • {groupRecords.length} investment{groupRecords.length === 1 ? '' : 's'} • Total: Rs. {groupTotal.toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-2">
                        {groupRecords.map((r) => {
                          const schemeColor = getSchemeColor(r.schemeName, schemes, darkMode);
                          return (
                            <div key={r.id} className={`p-3 rounded border ${darkMode ? 'bg-slate-900/50 border-slate-700' : 'bg-slate-50 border-slate-200'} flex items-center justify-between`}>
                              <div className="flex-1">
                                <div className="flex items-center gap-2">
                                  <span className={`inline-flex items-center px-2 py-1 text-[11px] font-bold rounded-full border ${schemeColor}`}>
                                    {r.schemeName || 'N/A'}
                                  </span>
                                  <span className="font-semibold">{r.depositorName || r.partyName}</span>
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
                          );
                        })}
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
                    <th className="px-5 py-3">Depositor</th>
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
                      const schemeColor = getSchemeColor(r.schemeName, schemes, darkMode);
                      return (
                        <tr key={r.id} className={`${darkMode ? 'hover:bg-slate-800/50' : 'hover:bg-blue-50/30'} group border-b ${darkMode ? 'border-slate-700' : 'border-slate-100'}`}>
                          <td className="px-5 py-3">
                            <span className={`inline-flex items-center px-2 py-1 text-[11px] font-bold rounded-full border ${schemeColor}`}>
                              {r.schemeName || '-'}
                            </span>
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-bold">{r.depositorName || r.partyName}</div>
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

      {/* SETTINGS MODAL - SCHEME MANAGEMENT */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className={`${cardClass} p-6 rounded-xl shadow-2xl w-[600px] max-h-[80vh] overflow-y-auto border`}>
            <div className="flex justify-between mb-4">
              <h3 className="font-bold text-lg">⚙️ Scheme Settings</h3>
              <button onClick={() => { setShowSettings(false); setEditingScheme(null); setNewScheme({ name: '', duration: '', unit: 'years' }); }} className="text-red-500 font-bold hover:text-red-600">✕</button>
            </div>
            
            <div className="space-y-4">
              <div className="border-b pb-3">
                <h4 className="font-bold mb-2">{editingScheme !== null ? 'Edit Scheme' : 'Add New Scheme'}</h4>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Scheme Name"
                    className={`input-excel ${inputClass}`}
                    value={newScheme.name}
                    onChange={e => setNewScheme({...newScheme, name: e.target.value})}
                  />
                  <input
                    type="number"
                    placeholder="Duration"
                    step="0.1"
                    className={`input-excel ${inputClass}`}
                    value={newScheme.duration}
                    onChange={e => setNewScheme({...newScheme, duration: e.target.value})}
                  />
                  <select
                    className={`input-excel ${inputClass}`}
                    value={newScheme.unit}
                    onChange={e => setNewScheme({...newScheme, unit: e.target.value})}
                  >
                    <option value="years">Years</option>
                    <option value="months">Months</option>
                  </select>
                </div>
                <div className="flex gap-2 mt-2">
                  {editingScheme !== null ? (
                    <>
                      <button
                        onClick={handleUpdateScheme}
                        className={`flex-1 py-2 ${darkMode ? 'bg-blue-700 hover:bg-blue-600' : 'bg-blue-600 hover:bg-blue-700'} text-white font-bold rounded transition`}
                      >
                        Update Scheme
                      </button>
                      <button
                        onClick={() => { setEditingScheme(null); setNewScheme({ name: '', duration: '', unit: 'years' }); }}
                        className={`py-2 px-4 ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-200 hover:bg-slate-300'} font-bold rounded transition`}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={handleAddScheme}
                      className={`flex-1 py-2 ${darkMode ? 'bg-green-700 hover:bg-green-600' : 'bg-green-600 hover:bg-green-700'} text-white font-bold rounded transition`}
                    >
                      Add Scheme
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h4 className="font-bold mb-2">Current Schemes</h4>
                <div className="space-y-2">
                  {schemes.map((scheme, index) => (
                    <div key={index} className={`p-3 rounded border ${darkMode ? 'bg-slate-900/50 border-slate-700' : 'bg-slate-50 border-slate-200'} flex items-center justify-between`}>
                      <div>
                        <span className={`inline-flex items-center px-2 py-1 text-xs font-bold rounded-full border ${getSchemeColor(scheme.name, schemes, darkMode)}`}>
                          {scheme.name}
                        </span>
                        <span className="ml-2 text-xs opacity-70">
                          {scheme.duration} {scheme.unit}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => handleEditScheme(index)} className="text-blue-500 hover:text-blue-600" title="Edit">✏️</button>
                        <button onClick={() => handleDeleteScheme(index)} className="text-red-500 hover:text-red-600" title="Delete">🗑️</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ENHANCED CALCULATOR MODAL */}
      {showCalculator && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className={`${cardClass} p-5 rounded-xl shadow-2xl w-80 border`}>
            <div className="flex justify-between mb-4">
              <h3 className="font-bold">Financial Calculator</h3>
              <button onClick={() => setShowCalculator(false)} className="text-red-500 font-bold hover:text-red-600">✕</button>
            </div>
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  onClick={() => setCalc({...calc, mode: 'simple'})}
                  className={`flex-1 py-2 text-xs font-bold rounded ${calc.mode === 'simple' ? (darkMode ? 'bg-blue-700' : 'bg-blue-600') : (darkMode ? 'bg-slate-700' : 'bg-slate-200')} text-white`}
                >
                  Simple Interest
                </button>
                <button
                  onClick={() => setCalc({...calc, mode: 'compound'})}
                  className={`flex-1 py-2 text-xs font-bold rounded ${calc.mode === 'compound' ? (darkMode ? 'bg-blue-700' : 'bg-blue-600') : (darkMode ? 'bg-slate-700' : 'bg-slate-200')} text-white`}
                >
                  Compound
                </button>
                <button
                  onClick={() => setCalc({...calc, mode: 'emi'})}
                  className={`flex-1 py-2 text-xs font-bold rounded ${calc.mode === 'emi' ? (darkMode ? 'bg-blue-700' : 'bg-blue-600') : (darkMode ? 'bg-slate-700' : 'bg-slate-200')} text-white`}
                >
                  EMI
                </button>
              </div>
              <input
                type="number"
                placeholder="Principal Amount"
                className={`input-excel ${inputClass}`}
                value={calc.p}
                onChange={e => setCalc({...calc, p: e.target.value, result: 0})}
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder={calc.mode === 'emi' ? "Rate % (Annual)" : "Rate %"}
                  className={`input-excel ${inputClass}`}
                  value={calc.r}
                  onChange={e => setCalc({...calc, r: e.target.value, result: 0})}
                />
                <input
                  type="number"
                  placeholder={calc.mode === 'emi' ? "Months" : "Years"}
                  className={`input-excel ${inputClass}`}
                  value={calc.t}
                  onChange={e => setCalc({...calc, t: e.target.value, result: 0})}
                />
              </div>
              <button
                onClick={handleCalculate}
                className={`w-full py-2 ${darkMode ? 'bg-blue-700 hover:bg-blue-600' : 'bg-blue-600 hover:bg-blue-700'} text-white font-bold rounded transition`}
              >
                {calc.mode === 'emi' ? 'Monthly EMI' : calc.mode === 'compound' ? 'Maturity Amount' : 'Total Amount'}: ₹{calc.result.toLocaleString('en-IN', {maximumFractionDigits: 2})}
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
              <p>Received from <strong>{receiptItem.depositorName || receiptItem.partyName}</strong> (Ph: {receiptItem.mobile}),</p>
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
