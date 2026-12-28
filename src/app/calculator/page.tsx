'use client';

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Trash2,
  Printer,
  DollarSign,
  PieChart,
  CheckCircle2,
  PackagePlus,
  Wrench,
  Clock,
  Download,
  RotateCcw,
  Users,
  TrendingDown,
  Calculator,
  Calendar
} from 'lucide-react';
import { CalculatorItem, CalculatorService, UplPositionItem } from '@/lib/types';
import BatchDepreciationImporter from '@/components/BatchDepreciationImporter';
import { toast } from '@/components/ToastProvider';

const CALCULATOR_STORAGE_KEY = 'irh_calculator_state_v1';

const DEFAULT_UPL_POSITIONS: UplPositionItem[] = [
  { id: 'u1', position: 'G7/2', hours: 3.5, hourlyRate: 50 },
  { id: 'u2', position: 'NOC/5', hours: 3, hourlyRate: 80 }
];

const DEFAULT_ITEMS: CalculatorItem[] = [
  {
    id: '1',
    category: 'IT - Laptops',
    description: 'Laptop / PC',
    price: 1318,
    quantity: 3
  }
];

export default function CalculatorPage() {
  const [activeTab, setActiveTab] = useState<'lpl' | 'depreciation'>('lpl');

  const [uplPositions, setUplPositions] = useState<UplPositionItem[]>(DEFAULT_UPL_POSITIONS);
  const [items, setItems] = useState<CalculatorItem[]>(DEFAULT_ITEMS);
  const [services, setServices] = useState<CalculatorService[]>([]);
  const [allocationMode, setAllocationMode] = useState<'equal' | 'proportional'>('equal');

  // Depreciation & Net Book Value (NBV) state (default matches UNDP example: $1,300, 8 yrs, 48 months)
  const [depPurchaseCost, setDepPurchaseCost] = useState<string>('1300');
  const [depResidualValue, setDepResidualValue] = useState<string>('0');
  const [depUsefulLifeYears, setDepUsefulLifeYears] = useState<string>('8');
  const [depMonthsUsed, setDepMonthsUsed] = useState<string>('48');
  const [depPurchaseDate, setDepPurchaseDate] = useState<string>('');

  const [storageLoaded, setStorageLoaded] = useState(false);

  // Restore saved calculator state from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CALCULATOR_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.activeTab === 'lpl' || saved.activeTab === 'depreciation') {
          setActiveTab(saved.activeTab);
        }
        if (Array.isArray(saved.uplPositions)) setUplPositions(saved.uplPositions);
        if (Array.isArray(saved.items)) setItems(saved.items);
        if (Array.isArray(saved.services)) setServices(saved.services);
        if (saved.allocationMode === 'equal' || saved.allocationMode === 'proportional') {
          setAllocationMode(saved.allocationMode);
        }
        if (typeof saved.depPurchaseCost === 'string') setDepPurchaseCost(saved.depPurchaseCost);
        if (typeof saved.depResidualValue === 'string') setDepResidualValue(saved.depResidualValue);
        if (typeof saved.depUsefulLifeYears === 'string') setDepUsefulLifeYears(saved.depUsefulLifeYears);
        if (typeof saved.depMonthsUsed === 'string') setDepMonthsUsed(saved.depMonthsUsed);
        if (typeof saved.depPurchaseDate === 'string') setDepPurchaseDate(saved.depPurchaseDate);
      }
    } catch {
      // Ignore corrupt storage
    } finally {
      setStorageLoaded(true);
    }
  }, []);

  // Auto-save calculator state for both tabs on every change
  useEffect(() => {
    if (!storageLoaded) return;
    try {
      localStorage.setItem(
        CALCULATOR_STORAGE_KEY,
        JSON.stringify({
          activeTab,
          uplPositions,
          items,
          services,
          allocationMode,
          depPurchaseCost,
          depResidualValue,
          depUsefulLifeYears,
          depMonthsUsed,
          depPurchaseDate
        })
      );
    } catch {
      // Ignore quota/storage errors
    }
  }, [
    storageLoaded,
    activeTab,
    uplPositions,
    items,
    services,
    allocationMode,
    depPurchaseCost,
    depResidualValue,
    depUsefulLifeYears,
    depMonthsUsed,
    depPurchaseDate
  ]);

  // Form states
  const [newPosition, setNewPosition] = useState({
    position: '',
    hours: '1',
    hourlyRate: '50'
  });

  const [newItem, setNewItem] = useState({
    category: 'IT - Laptops',
    description: '',
    price: '',
    quantity: '1'
  });

  const [newService, setNewService] = useState({
    description: '',
    price: ''
  });

  const categories = [
    'IT - Laptops',
    'IT - Desktop PC',
    'IT - Monitors',
    'IT - Mobile devices (Tablets)',
    'IT - Mobile phone',
    'IT - Printers',
    'IT - Servers',
    'IT - Videoconference',
    'IT - Network Equipment',
    'IT - UPS',
    'Furniture',
    'Other'
  ];

  const handleAddPosition = (e: React.FormEvent) => {
    e.preventDefault();
    const h = parseFloat(newPosition.hours);
    const r = parseFloat(newPosition.hourlyRate);
    if (!newPosition.position.trim() || isNaN(h) || h < 0 || isNaN(r) || r < 0) {
      return;
    }
    setUplPositions(prev => [
      ...prev,
      {
        id: Date.now().toString(),
        position: newPosition.position.trim(),
        hours: h,
        hourlyRate: r
      }
    ]);
    setNewPosition({ position: '', hours: '1', hourlyRate: '50' });
  };

  const updatePositionField = (id: string, field: 'position' | 'hours' | 'hourlyRate', value: string) => {
    setUplPositions(prev =>
      prev.map(p => {
        if (p.id !== id) return p;
        if (field === 'position') return { ...p, position: value };
        const num = parseFloat(value);
        return { ...p, [field]: Number.isFinite(num) && num >= 0 ? num : 0 };
      })
    );
  };

  const removePosition = (id: string) => {
    setUplPositions(prev => prev.filter(p => p.id !== id));
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseFloat(newItem.price);
    const q = parseInt(newItem.quantity, 10);
    if (!newItem.description.trim() || isNaN(p) || p <= 0 || isNaN(q) || q <= 0) {
      return;
    }

    setItems(prev => [
      ...prev,
      {
        id: Date.now().toString(),
        category: newItem.category,
        description: newItem.description.trim(),
        price: p,
        quantity: q
      }
    ]);

    setNewItem({
      category: 'IT - Laptops',
      description: '',
      price: '',
      quantity: '1'
    });
  };

  const updateItemField = (id: string, field: 'description' | 'price' | 'quantity', value: string) => {
    setItems(prev =>
      prev.map(item => {
        if (item.id !== id) return item;
        if (field === 'description') return { ...item, description: value };
        if (field === 'quantity') {
          const q = parseInt(value, 10);
          return { ...item, quantity: Number.isFinite(q) && q > 0 ? q : 1 };
        }
        const num = parseFloat(value);
        return { ...item, price: Number.isFinite(num) && num >= 0 ? num : 0 };
      })
    );
  };

  const removeItem = (id: string) => {
    setItems(prev => prev.filter(i => i.id !== id));
  };

  const handleAddService = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseFloat(newService.price);
    if (!newService.description.trim() || isNaN(p) || p <= 0) {
      return;
    }

    setServices(prev => [
      ...prev,
      {
        id: Date.now().toString(),
        description: newService.description.trim(),
        price: p
      }
    ]);

    setNewService({ description: '', price: '' });
  };

  const removeService = (id: string) => {
    setServices(prev => prev.filter(s => s.id !== id));
  };

  const handleResetDefaults = () => {
    if (activeTab === 'depreciation') {
      setDepPurchaseCost('1300');
      setDepResidualValue('0');
      setDepUsefulLifeYears('8');
      setDepMonthsUsed('48');
      setDepPurchaseDate('');
      toast.info('Depreciation calculator reset to defaults.');
      return;
    }
    setUplPositions(DEFAULT_UPL_POSITIONS);
    setItems(DEFAULT_ITEMS);
    setServices([]);
    setAllocationMode('equal');
    toast.info('LPL / UPL calculator reset to defaults.');
  };

  const handlePurchaseDateChange = (dateStr: string) => {
    setDepPurchaseDate(dateStr);
    if (!dateStr) return;
    const purchase = new Date(dateStr);
    if (Number.isNaN(purchase.getTime())) return;
    const now = new Date();
    const diffMonths = Math.max(
      0,
      (now.getFullYear() - purchase.getFullYear()) * 12 + (now.getMonth() - purchase.getMonth())
    );
    setDepMonthsUsed(String(diffMonths));
  };

  // Depreciation & NBV Calculations (UNDP Straight-Line)
  const parsedPurchaseCost = Math.max(0, parseFloat(depPurchaseCost) || 0);
  const parsedResidualValue = Math.max(0, parseFloat(depResidualValue) || 0);
  const parsedUsefulLifeYears = Math.max(0, parseFloat(depUsefulLifeYears) || 0);
  const parsedMonthsUsed = Math.max(0, parseFloat(depMonthsUsed) || 0);

  const depTotalMonths = parsedUsefulLifeYears * 12;
  const depDepreciableBase = Math.max(0, parsedPurchaseCost - parsedResidualValue);
  const depMonthly = depTotalMonths > 0 ? depDepreciableBase / depTotalMonths : 0;
  const depAnnual = depMonthly * 12;
  const depAccumulated =
    depTotalMonths > 0
      ? Math.min(depDepreciableBase, depMonthly * parsedMonthsUsed)
      : 0;
  const depNbv = Math.max(parsedResidualValue, parsedPurchaseCost - depAccumulated);
  const depRemainingMonths = Math.max(0, depTotalMonths - parsedMonthsUsed);
  const depPctUsed =
    depDepreciableBase > 0 ? Math.min(100, (depAccumulated / depDepreciableBase) * 100) : 0;
  const isFullyDepreciated = depTotalMonths > 0 && parsedMonthsUsed >= depTotalMonths;

  // Core Excel UPL / LPL Calculations (LPL/UPL kept strictly separate from Additional Fixed Fees)
  const totalUplHours = uplPositions.reduce((acc, p) => acc + p.hours, 0);
  const totalLaborUpl = uplPositions.reduce((acc, p) => acc + p.hours * p.hourlyRate, 0);
  const servicesSubtotal = services.reduce((acc, s) => acc + s.price, 0);

  const totalCount = items.reduce((acc, item) => acc + item.quantity, 0);
  const equipmentSubtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const grandTotal = equipmentSubtotal + totalLaborUpl + servicesSubtotal;

  const uplPerItemOverall = totalCount > 0 ? totalLaborUpl / totalCount : 0;
  const finalPricePerItemOverall = totalCount > 0 ? grandTotal / totalCount : 0;

  // Allocate any total charge (LPL or an individual fee) to a given equipment line item
  const getAllocatedLineTotal = (totalCharge: number, item: CalculatorItem) => {
    if (totalCount <= 0 || totalCharge === 0) return 0;
    if (allocationMode === 'equal' || equipmentSubtotal <= 0) {
      return (totalCharge / totalCount) * item.quantity;
    }
    const lineShare = (item.price * item.quantity) / equipmentSubtotal;
    return totalCharge * lineShare;
  };

  const formatMoney = (val: number) =>
    `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleExportCSV = () => {
    const lines: string[] = [
      'Position,Hours Spent,Price per hour,Total UPL / LPL',
      ...uplPositions.map(
        p => `"${p.position.replace(/"/g, '""')}",${p.hours},${p.hourlyRate},${(p.hours * p.hourlyRate).toFixed(2)}`
      ),
      `Total UPL / LPL,${totalUplHours},,${totalLaborUpl.toFixed(2)}`,
      ''
    ];

    if (services.length > 0) {
      lines.push('Additional Fee,Total Amount,Per Item');
      services.forEach(s => {
        const perUnit = totalCount > 0 ? s.price / totalCount : 0;
        lines.push(`"${s.description.replace(/"/g, '""')}",${s.price.toFixed(2)},${perUnit.toFixed(2)}`);
      });
      lines.push('');
    }

    const feeHeaders = services.map(s => `"${s.description.replace(/"/g, '""')}"`).join(',');
    lines.push(
      `Item Description,Category,Unit Price,Count,Price (Total),Total LPL / UPL${feeHeaders ? ',' + feeHeaders : ''},Final Price (Total),Final Price (per item)`
    );
    items.forEach(item => {
      const lineBase = item.price * item.quantity;
      const lineLaborUpl = getAllocatedLineTotal(totalLaborUpl, item);
      const lineFeeValues = services.map(s => getAllocatedLineTotal(s.price, item));
      const lineFeesSum = lineFeeValues.reduce((a, b) => a + b, 0);
      const lineFinal = lineBase + lineLaborUpl + lineFeesSum;
      const finalUnit = item.quantity > 0 ? lineFinal / item.quantity : 0;
      const feeCols = lineFeeValues.map(v => v.toFixed(2)).join(',');
      lines.push(
        `"${item.description.replace(/"/g, '""')}","${item.category}",${item.price.toFixed(2)},${item.quantity},${lineBase.toFixed(2)},${lineLaborUpl.toFixed(2)}${feeCols ? ',' + feeCols : ''},${lineFinal.toFixed(2)},${finalUnit.toFixed(2)}`
      );
    });

    lines.push('');
    lines.push(`Equipment Price (total),${equipmentSubtotal.toFixed(2)}`);
    lines.push(`Total Count,${totalCount}`);
    lines.push(`LPL / UPL (total),${totalLaborUpl.toFixed(2)}`);
    services.forEach(s => {
      lines.push(`"${s.description.replace(/"/g, '""')} (total)",${s.price.toFixed(2)}`);
    });
    lines.push(`Final Price (total),${grandTotal.toFixed(2)}`);
    lines.push(`LPL / UPL (per item),${uplPerItemOverall.toFixed(2)}`);
    services.forEach(s => {
      const perUnit = totalCount > 0 ? s.price / totalCount : 0;
      lines.push(`"${s.description.replace(/"/g, '""')} (per item)",${perUnit.toFixed(2)}`);
    });
    lines.push(`Final Price (per item),${finalPricePerItemOverall.toFixed(2)}`);

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `UNDP_LPL_UPL_Calculation_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('LPL / UPL calculation exported to CSV.');
  };

  // Category distribution
  const categoryTotals: Record<string, number> = {};
  items.forEach(i => {
    const lineBase = i.price * i.quantity;
    const lineExtra = getAllocatedLineTotal(totalLaborUpl + servicesSubtotal, i);
    const total = lineBase + lineExtra;
    categoryTotals[i.category] = (categoryTotals[i.category] || 0) + total;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4">
      {/* Top Banner + Mode Switcher */}
      <div className="space-y-3 print:hidden">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {activeTab === 'lpl' ? 'LPL / UPL Calculator' : 'Depreciation & NBV'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('lpl')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                activeTab === 'lpl'
                  ? 'bg-[#006EB5] text-white border-[#006EB5] shadow-xs'
                  : 'bg-sky-50 text-[#006EB5] border-sky-200 hover:bg-sky-100'
              }`}
            >
              <Calculator className="w-4 h-4" />
              <span>LPL / UPL</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('depreciation')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                activeTab === 'depreciation'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <TrendingDown className="w-4 h-4" />
              <span>Depreciation &amp; NBV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold rounded-xl transition-colors"
              title="Reset calculator to default example"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
            {activeTab === 'lpl' && (
              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#006EB5] hover:bg-[#005590] text-white border border-[#006EB5] text-xs font-semibold rounded-xl shadow-xs transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-semibold rounded-xl transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>
      </div>

      {activeTab === 'depreciation' ? (
        <div className="space-y-4">
        <BatchDepreciationImporter
          defaultUsefulLifeYears={parsedUsefulLifeYears || 8}
          defaultResidualValue={parsedResidualValue}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Depreciation Inputs & Formula Steps */}
          <div className="lg:col-span-8 space-y-4">
            {/* Inputs Card (Table layout matching LPL / UPL Staff Labor) */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <TrendingDown className="w-4 h-4 text-[#006EB5]" />
                  <h2 className="text-sm font-bold text-slate-900">Single Asset Calculator</h2>
                </div>
                {finalPricePerItemOverall > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDepPurchaseCost(finalPricePerItemOverall.toFixed(2));
                      toast.info(`Purchase cost set to ${formatMoney(finalPricePerItemOverall)}.`);
                    }}
                    className="text-xs font-semibold text-[#006EB5] hover:bg-sky-100 bg-sky-50 px-2.5 py-1 rounded-xl border border-sky-200 transition-colors print:hidden"
                  >
                    Use LPL Final / Item ({formatMoney(finalPricePerItemOverall)})
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100">
                    <tr>
                      <th className="py-2 px-3">Parameter</th>
                      <th className="py-2 px-3">Quick Option / Note</th>
                      <th className="py-2 px-3 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        Purchase Cost ($)
                      </td>
                      <td className="py-2 px-3 text-slate-400">Original acquisition cost</td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={depPurchaseCost}
                          onChange={e => setDepPurchaseCost(e.target.value)}
                          placeholder="1300"
                          className="w-28 text-right font-mono text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-1 focus:outline-none"
                        />
                      </td>
                    </tr>

                    <tr className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        Residual Value ($)
                      </td>
                      <td className="py-2 px-3">
                        <span className="text-[11px] font-semibold text-emerald-700">UNDP Policy: $0</span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={depResidualValue}
                          onChange={e => setDepResidualValue(e.target.value)}
                          placeholder="0"
                          className="w-28 text-right font-mono text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-1 focus:outline-none"
                        />
                      </td>
                    </tr>

                    <tr className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        Useful Life (Years)
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="inline-flex items-center gap-1 print:hidden">
                            {[4, 5, 8].map(yr => (
                              <button
                                key={yr}
                                type="button"
                                onClick={() => setDepUsefulLifeYears(String(yr))}
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border transition-colors ${
                                  Number(depUsefulLifeYears) === yr
                                    ? 'bg-[#006EB5] text-white border-[#006EB5]'
                                    : 'bg-sky-50 text-[#006EB5] border-sky-200 hover:bg-sky-100'
                                }`}
                              >
                                {yr}y
                              </button>
                            ))}
                          </div>
                          <span className="text-[11px] text-slate-400">({depTotalMonths} mo)</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={depUsefulLifeYears}
                          onChange={e => setDepUsefulLifeYears(e.target.value)}
                          placeholder="8"
                          className="w-28 text-right font-mono text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-1 focus:outline-none"
                        />
                      </td>
                    </tr>

                    <tr className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        Months Used
                      </td>
                      <td className="py-2 px-3">
                        <div className="inline-flex items-center gap-1.5 print:hidden">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <input
                            type="date"
                            value={depPurchaseDate}
                            onChange={e => handlePurchaseDateChange(e.target.value)}
                            title="Pick purchase date to auto-calculate months used"
                            className="font-mono text-[11px] font-medium py-0.5 px-2 rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-slate-700 focus:outline-none focus:border-[#006EB5]"
                          />
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={depMonthsUsed}
                          onChange={e => {
                            setDepMonthsUsed(e.target.value);
                            if (depPurchaseDate) setDepPurchaseDate('');
                          }}
                          placeholder="48"
                          className="w-28 text-right font-mono text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-1 focus:outline-none"
                        />
                      </td>
                    </tr>
                  </tbody>
                  <tfoot className="bg-sky-50/60 border-t border-slate-200">
                    <tr>
                      <td className="py-2 px-3 font-bold text-slate-900 text-[11px] uppercase tracking-wider">
                        Net Book Value (NBV)
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                        Monthly: <strong className="text-[#006EB5]">{formatMoney(depMonthly)} / mo</strong>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold text-emerald-700 text-xs">
                        {formatMoney(depNbv)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Step-by-Step Formula Breakdown Card */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Formula Calculation
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {/* Step 1 */}
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#006EB5]">
                    1. Monthly Depreciation
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {parsedResidualValue === 0
                      ? 'Cost / (Life × 12)'
                      : '(Cost − Residual) / (Life × 12)'}
                  </p>
                  <div className="text-xs font-mono font-semibold text-slate-900">
                    {formatMoney(depDepreciableBase)} / {depTotalMonths} ≈{' '}
                    <span className="text-[#006EB5] font-bold">{formatMoney(depMonthly)}/mo</span>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="p-3 rounded-lg bg-sky-50/60 border border-sky-200/80 space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#006EB5]">
                    2. Net Book Value (NBV)
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono">
                    Cost − (Monthly × Months Used)
                  </p>
                  <div className="text-xs font-mono font-semibold text-slate-900">
                    {formatMoney(parsedPurchaseCost)} − {formatMoney(depAccumulated)} ={' '}
                    <span className="text-emerald-700 font-extrabold text-sm">{formatMoney(depNbv)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: NBV Summary & Lifecycle Progress */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-1.5">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span>NBV Summary</span>
                </h3>
                {isFullyDepreciated && (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    Fully Depreciated
                  </span>
                )}
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Purchase Cost:</span>
                  <span className="font-mono font-semibold text-slate-900">{formatMoney(parsedPurchaseCost)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Residual Value:</span>
                  <span className="font-mono font-semibold text-slate-900">{formatMoney(parsedResidualValue)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Monthly Depreciation:</span>
                  <span className="font-mono font-semibold text-[#006EB5]">{formatMoney(depMonthly)} / mo</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Annual Depreciation:</span>
                  <span className="font-mono font-semibold text-slate-900">{formatMoney(depAnnual)} / yr</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Accumulated ({parsedMonthsUsed} mo):</span>
                  <span className="font-mono font-semibold text-rose-600">−{formatMoney(depAccumulated)}</span>
                </div>

                <div className="pt-2.5 mt-1 border-t border-slate-200 flex justify-between items-baseline">
                  <span className="text-xs font-bold text-slate-900">Net Book Value (NBV):</span>
                  <span className="text-xl font-extrabold text-emerald-600 font-mono">
                    {formatMoney(depNbv)}
                  </span>
                </div>
              </div>

              {/* Lifecycle Visual Bar */}
              <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5">
                <div className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Depreciated: {depPctUsed.toFixed(1)}%</span>
                  <span>Remaining: {(100 - depPctUsed).toFixed(1)}%</span>
                </div>
                <div className="w-full bg-emerald-100 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isFullyDepreciated ? 'bg-rose-500' : 'bg-[#006EB5]'
                    }`}
                    style={{ width: `${depPctUsed}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Remaining life:{' '}
                  <strong className="text-slate-800">
                    {depRemainingMonths} mo
                  </strong>{' '}
                  ({(depRemainingMonths / 12).toFixed(1)} yrs)
                </p>
              </div>
            </div>
          </div>
        </div>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: LPL/UPL Staff Labor + Equipment + Optional Fees */}
        <div className="lg:col-span-8 space-y-4">
          {/* 1. LPL / UPL Position & Hours Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Users className="w-4 h-4 text-[#006EB5]" />
                <h2 className="text-sm font-bold text-slate-900">LPL / UPL Staff Labor</h2>
              </div>
              <span className="text-xs font-semibold text-slate-500 inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#006EB5]" />
                <span>{totalUplHours.toFixed(1).replace(/\.0$/, '')} hrs</span>
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-3">Position</th>
                    <th className="py-2 px-3 text-right">Hours</th>
                    <th className="py-2 px-3 text-right">Rate ($/hr)</th>
                    <th className="py-2 px-3 text-right">Total</th>
                    <th className="py-2 px-2 text-center w-9 print:hidden" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {uplPositions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-xs text-slate-400">
                        No staff positions added. Add a position (e.g. G7/2, NOC/5) below.
                      </td>
                    </tr>
                  ) : (
                    uplPositions.map(pos => {
                      const rowTotal = pos.hours * pos.hourlyRate;
                      return (
                        <tr key={pos.id} className="hover:bg-slate-50/60">
                          <td className="py-1.5 px-3">
                            <input
                              type="text"
                              value={pos.position}
                              onChange={e => updatePositionField(pos.id, 'position', e.target.value)}
                              className="w-full max-w-[160px] text-xs font-semibold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-1.5 py-0.5 focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.25"
                              value={pos.hours}
                              onChange={e => updatePositionField(pos.id, 'hours', e.target.value)}
                              className="w-20 text-right font-mono text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-0.5 focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={pos.hourlyRate}
                              onChange={e => updatePositionField(pos.id, 'hourlyRate', e.target.value)}
                              className="w-20 text-right font-mono text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-0.5 focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {formatMoney(rowTotal)}
                          </td>
                          <td className="py-1.5 px-2 text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => removePosition(pos.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors"
                              title="Remove position"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-sky-50/60 border-t border-slate-200">
                  <tr>
                    <td className="py-2 px-3 font-bold text-slate-900 text-[11px] uppercase tracking-wider">
                      Total LPL / UPL
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 text-xs">
                      {totalUplHours.toLocaleString('en-US', { maximumFractionDigits: 2 })} hrs
                    </td>
                    <td className="py-2 px-3 text-right text-xs text-slate-400">—</td>
                    <td className="py-2 px-3 text-right font-mono font-extrabold text-[#006EB5] text-xs">
                      {formatMoney(totalLaborUpl)}
                    </td>
                    <td className="print:hidden" />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Add Position Form */}
            <form
              onSubmit={handleAddPosition}
              className="px-3 py-2 bg-slate-50/70 border-t border-slate-100 print:hidden flex flex-col sm:flex-row gap-2 items-center"
            >
              <input
                type="text"
                placeholder="Position (e.g. G7/2, NOC/5)"
                value={newPosition.position}
                onChange={e => setNewPosition({ ...newPosition, position: e.target.value })}
                className="w-full sm:flex-1 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <input
                type="number"
                placeholder="Hours"
                min="0"
                step="0.25"
                value={newPosition.hours}
                onChange={e => setNewPosition({ ...newPosition, hours: e.target.value })}
                className="w-full sm:w-20 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <input
                type="number"
                placeholder="$/hr"
                min="0"
                step="1"
                value={newPosition.hourlyRate}
                onChange={e => setNewPosition({ ...newPosition, hourlyRate: e.target.value })}
                className="w-full sm:w-20 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <button
                type="submit"
                className="w-full sm:w-auto px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-lg flex items-center justify-center space-x-1 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          {/* 2. Equipment Line Items & Per-Item LPL/UPL Allocation */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <PackagePlus className="w-4 h-4 text-[#006EB5]" />
                <h2 className="text-sm font-bold text-slate-900">Equipment &amp; Final Price</h2>
              </div>

              <div className="flex items-center gap-2">
                {items.length > 1 && (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium print:hidden">
                    <button
                      type="button"
                      onClick={() => setAllocationMode('equal')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        allocationMode === 'equal'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Equal / Unit
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllocationMode('proportional')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        allocationMode === 'proportional'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      By Cost %
                    </button>
                  </div>
                )}
                <span className="text-xs font-semibold text-slate-500">
                  {totalCount} unit{totalCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-3">Item</th>
                    <th className="py-2 px-2.5 text-right">Unit ($)</th>
                    <th className="py-2 px-2 text-center">Qty</th>
                    <th className="py-2 px-2.5 text-right">Subtotal</th>
                    <th className="py-2 px-2.5 text-right">LPL / UPL</th>
                    {services.map(svc => (
                      <th key={svc.id} className="py-2 px-2.5 text-right whitespace-nowrap">
                        {svc.description}
                      </th>
                    ))}
                    <th className="py-2 px-2.5 text-right">Final Total</th>
                    <th className="py-2 px-2.5 text-right">Final / Unit</th>
                    <th className="py-2 px-2 text-center w-9 print:hidden" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={8 + services.length} className="py-5 text-center text-xs text-slate-400">
                        No equipment items added yet. Use the row below to add hardware.
                      </td>
                    </tr>
                  ) : (
                    items.map(item => {
                      const lineBaseTotal = item.price * item.quantity;
                      const lineLaborUpl = getAllocatedLineTotal(totalLaborUpl, item);
                      const lineServiceTotals = services.map(svc => ({
                        id: svc.id,
                        amount: getAllocatedLineTotal(svc.price, item)
                      }));
                      const lineServicesSum = lineServiceTotals.reduce((acc, s) => acc + s.amount, 0);
                      const lineFinalTotal = lineBaseTotal + lineLaborUpl + lineServicesSum;
                      const finalPerUnit = item.quantity > 0 ? lineFinalTotal / item.quantity : 0;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/60">
                          <td className="py-1.5 px-3">
                            <input
                              type="text"
                              value={item.description}
                              onChange={e => updateItemField(item.id, 'description', e.target.value)}
                              className="w-full min-w-[110px] text-xs font-semibold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-1.5 py-0.5 focus:outline-none"
                            />
                            <div className="px-1.5 text-[10px] text-slate-400 leading-tight">
                              {item.category}
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.price}
                              onChange={e => updateItemField(item.id, 'price', e.target.value)}
                              className="w-20 text-right font-mono text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-2 py-0.5 focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={item.quantity}
                              onChange={e => updateItemField(item.id, 'quantity', e.target.value)}
                              className="w-14 text-center font-mono text-xs font-bold text-slate-900 bg-slate-50 border border-slate-200 focus:border-[#006EB5] focus:bg-white rounded-md px-1.5 py-0.5 focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-xs text-slate-700 whitespace-nowrap">
                            {formatMoney(lineBaseTotal)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-xs text-indigo-700 font-semibold whitespace-nowrap">
                            +{formatMoney(lineLaborUpl)}
                          </td>
                          {lineServiceTotals.map(s => (
                            <td
                              key={s.id}
                              className="py-1.5 px-2.5 text-right font-mono text-xs text-purple-700 font-semibold whitespace-nowrap"
                            >
                              +{formatMoney(s.amount)}
                            </td>
                          ))}
                          <td className="py-1.5 px-2.5 text-right font-mono text-xs font-bold text-slate-900 whitespace-nowrap">
                            {formatMoney(lineFinalTotal)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-xs font-bold text-[#006EB5] whitespace-nowrap">
                            {formatMoney(finalPerUnit)}
                          </td>
                          <td className="py-1.5 px-2 text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors"
                              title="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {items.length > 0 && (
                  <tfoot className="bg-sky-50/60 border-t border-slate-200">
                    <tr>
                      <td className="py-2 px-3 font-bold text-slate-900 text-[11px] uppercase tracking-wider">
                        Totals
                      </td>
                      <td className="py-2 px-2.5 text-right text-xs text-slate-400">—</td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-slate-900 text-xs">
                        {totalCount}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 text-xs whitespace-nowrap">
                        {formatMoney(equipmentSubtotal)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-bold text-indigo-700 text-xs whitespace-nowrap">
                        +{formatMoney(totalLaborUpl)}
                      </td>
                      {services.map(svc => (
                        <td
                          key={svc.id}
                          className="py-2 px-2.5 text-right font-mono font-bold text-purple-700 text-xs whitespace-nowrap"
                        >
                          +{formatMoney(svc.price)}
                        </td>
                      ))}
                      <td className="py-2 px-2.5 text-right font-mono font-extrabold text-slate-900 text-xs whitespace-nowrap">
                        {formatMoney(grandTotal)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-extrabold text-[#006EB5] text-xs whitespace-nowrap">
                        {formatMoney(finalPricePerItemOverall)}
                      </td>
                      <td className="print:hidden" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* Compact Single-Row Add Equipment Form */}
            <form
              onSubmit={handleAddItem}
              className="px-3 py-2 bg-slate-50/70 border-t border-slate-100 print:hidden flex flex-col sm:flex-row gap-2 items-center"
            >
              <input
                type="text"
                placeholder="Add item (e.g. Dell Pro 14)"
                value={newItem.description}
                onChange={e => setNewItem({ ...newItem, description: e.target.value })}
                className="w-full sm:flex-1 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <select
                value={newItem.category}
                onChange={e => setNewItem({ ...newItem, category: e.target.value })}
                className="w-full sm:w-36 text-xs font-medium py-1.5 px-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              >
                {categories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                placeholder="Unit ($)"
                min="0.01"
                step="0.01"
                value={newItem.price}
                onChange={e => setNewItem({ ...newItem, price: e.target.value })}
                className="w-full sm:w-24 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <input
                type="number"
                placeholder="Qty"
                min="1"
                value={newItem.quantity}
                onChange={e => setNewItem({ ...newItem, quantity: e.target.value })}
                className="w-full sm:w-16 text-xs font-medium py-1.5 px-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <button
                type="submit"
                className="w-full sm:w-auto px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-lg flex items-center justify-center space-x-1 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          {/* 3. Optional Additional Fixed Fees */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Wrench className="w-4 h-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">Additional Fixed Fees</h2>
                <span className="text-[11px] text-slate-400">(Optional)</span>
              </div>
              {services.length > 0 && (
                <span className="text-xs font-semibold text-indigo-600">
                  {services.length} fee{services.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {services.length > 0 && (
              <div className="divide-y divide-slate-100">
                {services.map(svc => (
                  <div key={svc.id} className="px-4 py-2 flex items-center justify-between hover:bg-slate-50/60">
                    <p className="text-xs font-medium text-slate-900">{svc.description}</p>
                    <div className="flex items-center space-x-2.5">
                      <span className="font-mono text-xs font-bold text-slate-900">{formatMoney(svc.price)}</span>
                      <button
                        type="button"
                        onClick={() => removeService(svc.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors print:hidden"
                        title="Remove fee"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={handleAddService}
              className="px-3 py-2 bg-slate-50/70 border-t border-slate-100 print:hidden flex flex-col sm:flex-row gap-2 items-center"
            >
              <input
                type="text"
                placeholder="Extra fee (e.g. Shipping, Customs, Handling)"
                value={newService.description}
                onChange={e => setNewService({ ...newService, description: e.target.value })}
                className="w-full sm:flex-1 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <input
                type="number"
                placeholder="Amount ($)"
                min="0.01"
                step="0.01"
                value={newService.price}
                onChange={e => setNewService({ ...newService, price: e.target.value })}
                className="w-full sm:w-28 text-xs font-medium py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#006EB5]"
              />
              <button
                type="submit"
                className="w-full sm:w-auto px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center justify-center space-x-1 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Compact LPL / UPL Summary Breakdown */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center space-x-1.5">
              <DollarSign className="w-4 h-4 text-emerald-600" />
              <span>Calculation Summary</span>
            </h3>

            <div className="space-y-1.5 text-xs">
              {items.length === 1 && (
                <div className="flex justify-between text-slate-600">
                  <span>Unit Price:</span>
                  <span className="font-mono font-semibold text-slate-900">{formatMoney(items[0].price)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Total Units:</span>
                <span className="font-mono font-semibold text-slate-900">{totalCount}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Equipment Subtotal:</span>
                <span className="font-mono font-semibold text-slate-900">{formatMoney(equipmentSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>LPL / UPL Total:</span>
                <span className="font-mono font-semibold text-indigo-700">{formatMoney(totalLaborUpl)}</span>
              </div>
              {services.map(svc => (
                <div key={svc.id} className="flex justify-between text-slate-600">
                  <span className="truncate pr-2">{svc.description}:</span>
                  <span className="font-mono font-semibold text-purple-700 shrink-0">{formatMoney(svc.price)}</span>
                </div>
              ))}

              <div className="pt-2.5 mt-1 border-t border-slate-200 flex justify-between items-baseline">
                <span className="text-xs font-bold text-slate-900">Final Price (Total):</span>
                <span className="text-xl font-extrabold text-[#006EB5] font-mono">
                  {formatMoney(grandTotal)}
                </span>
              </div>
            </div>

            {/* Per-Item Highlight Box */}
            <div className="mt-3 p-3 rounded-lg bg-sky-50/70 border border-sky-200/80 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#006EB5]">
                Per-Item Breakdown
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-600">LPL / UPL / item:</span>
                <span className="font-mono font-bold text-indigo-700">
                  {formatMoney(uplPerItemOverall)}
                </span>
              </div>
              {services.map(svc => (
                <div key={svc.id} className="flex justify-between items-center text-xs">
                  <span className="text-slate-600 truncate pr-2">{svc.description} / item:</span>
                  <span className="font-mono font-bold text-purple-700 shrink-0">
                    {formatMoney(totalCount > 0 ? svc.price / totalCount : 0)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between items-center text-xs pt-1.5 border-t border-sky-200/60">
                <span className="font-semibold text-slate-900">
                  Final / item{items.length > 1 ? ' (avg)' : ''}:
                </span>
                <span className="font-mono text-base font-extrabold text-slate-900">
                  {formatMoney(finalPricePerItemOverall)}
                </span>
              </div>
            </div>
          </div>

          {/* Category Expenditure Distribution */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center space-x-1.5">
              <PieChart className="w-4 h-4 text-purple-600" />
              <span>Cost Share</span>
            </h3>

            {grandTotal === 0 ? (
              <p className="text-xs text-slate-400">Add equipment or labor positions to view breakdown.</p>
            ) : (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-medium text-slate-700">
                    <span>Equipment Base</span>
                    <span className="font-mono">
                      {((equipmentSubtotal / grandTotal) * 100).toFixed(1)}% ({formatMoney(equipmentSubtotal)})
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-[#006EB5] h-full rounded-full transition-all duration-300"
                      style={{ width: `${(equipmentSubtotal / grandTotal) * 100}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-medium text-slate-700">
                    <span>LPL / UPL</span>
                    <span className="font-mono">
                      {((totalLaborUpl / grandTotal) * 100).toFixed(1)}% ({formatMoney(totalLaborUpl)})
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-indigo-500 h-full rounded-full transition-all duration-300"
                      style={{ width: `${(totalLaborUpl / grandTotal) * 100}%` }}
                    />
                  </div>
                </div>

                {services.map(svc => {
                  const pct = (svc.price / grandTotal) * 100;
                  return (
                    <div key={svc.id} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-medium text-slate-700">
                        <span className="truncate pr-2">{svc.description}</span>
                        <span className="font-mono shrink-0">
                          {pct.toFixed(1)}% ({formatMoney(svc.price)})
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-purple-500 h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}

                {Object.keys(categoryTotals).length > 1 && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      By Category (incl. LPL)
                    </div>
                    {Object.entries(categoryTotals).map(([cat, total]) => {
                      const pct = (total / grandTotal) * 100;
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex justify-between text-[11px] font-medium text-slate-700">
                            <span>{cat}</span>
                            <span className="font-mono">
                              {pct.toFixed(1)}% ({formatMoney(total)})
                            </span>
                          </div>
                          <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-purple-500 h-full rounded-full transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
