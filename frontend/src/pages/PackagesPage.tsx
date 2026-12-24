import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  Layers,
  List,
  PackagePlus,
  Pencil,
  Plane,
  Plus,
  Search,
  Trash2,
  Truck,
  UserCheck,
} from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../components/ui/Primitives';
import { ImageUploader } from '../components/forms/ImageUploader';
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  Customer,
  PackageItem,
  PackageStatus,
  TripSummary,
} from '../types';
import { findPreferredAccount, getTripLabel, pickDefaultTripId } from '../utils/accounts';
import { formatDate, formatMoney } from '../utils/format';

const STATUS_TRANSITIONS: PackageStatus[] = [
  'Collected in Dubai',
  'In transit',
  'Arrived in Ethiopia',
  'Ready for delivery',
  'Cancelled',
];

interface PackageProductDraft {
  item_name: string;
  pricing_method: 'per_kg' | 'fixed';
  weight_kg: string;
  price_per_kg: string;
  fixed_price: string;
  notes: string;
}

interface SenderSuggestion {
  id: string;
  username: string;
  full_name: string;
  email: string;
  phone_number?: string;
  role: string;
}

const createEmptyProductDraft = (): PackageProductDraft => ({
  item_name: '',
  pricing_method: 'per_kg',
  weight_kg: '1',
  price_per_kg: '1000',
  fixed_price: '0',
  notes: '',
});

export const PackagesPage: React.FC = () => {
  const { t, ts } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);

  const [filters, setFilters] = useState({
    trip_id: searchParams.get('trip_id') || '',
    status: '',
    q: searchParams.get('q') || '',
  });
  const [viewMode, setViewMode] = useState<'by_trip' | 'all'>('by_trip');
  const [collapsedTrips, setCollapsedTrips] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<PackageItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PackageItem | null>(null);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [deliverAdvanceETB, setDeliverAdvanceETB] = useState(0);
  const [detailPkg, setDetailPkg] = useState<PackageItem | null>(null);
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [senderQuery, setSenderQuery] = useState('');
  const [senderSuggestions, setSenderSuggestions] = useState<SenderSuggestion[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [linkedSenderLabel, setLinkedSenderLabel] = useState('');

  const [pkgForm, setPkgForm] = useState({
    trip_id: '',
    customer_id: '',
    sender_account_id: '',
    photos: [] as string[],
    items: [createEmptyProductDraft()],
    currency: 'ETB' as Currency,
    exchange_rate: '',
    collection_location_dubai: '',
    delivery_location_ethiopia: '',
    collection_date: new Date().toISOString().slice(0, 10),
    expected_delivery_date: '',
    notes: '',
    new_customer: {
      full_name: '',
      phone_number: '',
      alternative_phone_number: '',
      email: '',
      delivery_address: '',
      location: '',
      notes: '',
    },
  });

  const [deliverForm, setDeliverForm] = useState({
    delivery_date: new Date().toISOString().slice(0, 10),
    received_by: '',
    confirmation_note: '',
    amount_received: '0',
    currency: 'ETB' as Currency,
    exchange_rate: '',
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
  });

  const [editForm, setEditForm] = useState({
    trip_id: '',
    customer_id: '',
    package_code: '',
    item_name: '',
    description: '',
    photos: [] as string[],
    weight_kg: '1',
    pricing_method: 'per_kg' as 'per_kg' | 'fixed',
    price_per_kg: '0',
    fixed_price: '0',
    currency: 'ETB' as Currency,
    exchange_rate: '',
    collection_location_dubai: '',
    delivery_location_ethiopia: '',
    collection_date: '',
    expected_delivery_date: '',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (filters.trip_id) qs.set('trip_id', filters.trip_id);
      if (filters.status) qs.set('status', filters.status);
      if (filters.q) qs.set('q', filters.q);

      const [pRes, cRes, tRes, bRes, caRes] = await Promise.all([
        apiRequest<{ packages: PackageItem[] }>(`/packages?${qs.toString()}`),
        apiRequest<{ customers: Customer[] }>('/customers'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
      ]);
      setPackages(pRes.packages);
      setCustomers(cRes.customers);
      setTrips(tRes.trips);
      setBanks(bRes.bank_accounts);
      setCashes(caRes.cash_accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load packages'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filters.trip_id, filters.status, filters.q]);

  useEffect(() => {
    if (!createOpen) return;
    const q = senderQuery.trim();
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ senders: SenderSuggestion[] }>(
          `/packages/sender-suggestions?q=${encodeURIComponent(q)}`
        );
        if (!cancelled) setSenderSuggestions(res.senders || []);
      } catch {
        if (!cancelled) setSenderSuggestions([]);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [createOpen, senderQuery]);

  useEffect(() => {
    if (!loading && searchParams.get('new') === '1') {
      const qTrip = searchParams.get('trip_id') || '';
      setModalError('');
      setPkgForm((prev) => ({
        ...prev,
        trip_id: qTrip || prev.trip_id || pickDefaultTripId(trips),
        customer_id: prev.customer_id || customers[0]?.id || '',
      }));
      setCustomerMode(customers.length > 0 ? 'existing' : 'new');
      setCreateOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
      return;
    }
    const deliverParam = searchParams.get('deliver');
    if (!loading && deliverParam) {
      if (deliverParam === '1') {
        setFilters((prev) => ({ ...prev, status: 'Ready for delivery' }));
      } else {
        const target = packages.find((p) => p.id === deliverParam);
        if (target && target.status !== 'Delivered' && target.status !== 'Cancelled') {
          openDeliverModal([target.id]);
        }
      }
      searchParams.delete('deliver');
      setSearchParams(searchParams, { replace: true });
      return;
    }
    if (!loading && searchParams.get('active') === '1') {
      setFilters((prev) => ({ ...prev, status: 'Collected in Dubai' }));
      searchParams.delete('active');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const updateProductItem = (idx: number, patch: Partial<PackageProductDraft>) => {
    setPkgForm((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const addProductItem = () => {
    setPkgForm((prev) => ({
      ...prev,
      items: [...prev.items, createEmptyProductDraft()],
    }));
  };

  const removeProductItem = (idx: number) => {
    setPkgForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== idx) : prev.items,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const payload: Record<string, unknown> = {
        trip_id: pkgForm.trip_id,
        sender_account_id: pkgForm.sender_account_id,
        photos: pkgForm.photos,
        items: pkgForm.items,
        currency: pkgForm.currency,
        exchange_rate: pkgForm.exchange_rate,
        collection_location_dubai: pkgForm.collection_location_dubai,
        delivery_location_ethiopia: pkgForm.delivery_location_ethiopia,
        collection_date: pkgForm.collection_date,
        expected_delivery_date: pkgForm.expected_delivery_date,
        notes: pkgForm.notes,
      };
      if (customerMode === 'existing') {
        payload.customer_id = pkgForm.customer_id;
      } else {
        payload.new_customer = pkgForm.new_customer;
      }
      await apiRequest('/packages', { method: 'POST', body: JSON.stringify(payload) });
      setCreateOpen(false);
      setSenderQuery('');
      setLinkedSenderLabel('');
      setSuggestionsOpen(false);
      setPkgForm({
        ...pkgForm,
        sender_account_id: '',
        photos: [],
        items: [createEmptyProductDraft()],
        notes: '',
      });
      await loadData();
      window.dispatchEvent(new Event('shanta:packages-updated'));
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to create package'));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (pkgId: string, status: PackageStatus) => {
    try {
      await apiRequest(`/packages/${pkgId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update status'));
    }
  };

  const openEditModal = (pkg: PackageItem) => {
    setModalError('');
    setEditingPkg(pkg);
    setEditForm({
      trip_id: pkg.trip_id,
      customer_id: pkg.customer_id,
      package_code: pkg.package_code,
      item_name: pkg.item_name,
      description: pkg.description || '',
      photos: pkg.photos || [],
      weight_kg: String(pkg.weight_kg ?? '0'),
      pricing_method: pkg.pricing_method,
      price_per_kg: String(pkg.price_per_kg ?? '0'),
      fixed_price: String(pkg.fixed_price ?? '0'),
      currency: pkg.currency,
      exchange_rate: pkg.currency === 'ETB' ? '' : String(pkg.exchange_rate ?? ''),
      collection_location_dubai: pkg.collection_location_dubai || '',
      delivery_location_ethiopia: pkg.delivery_location_ethiopia || '',
      collection_date: pkg.collection_date ? pkg.collection_date.slice(0, 10) : new Date().toISOString().slice(0, 10),
      expected_delivery_date: pkg.expected_delivery_date ? pkg.expected_delivery_date.slice(0, 10) : '',
      notes: pkg.notes || '',
    });
  };

  const handleUpdatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPkg) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/packages/${editingPkg.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditingPkg(null);
      await loadData();
      window.dispatchEvent(new Event('shanta:packages-updated'));
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update package'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePackage = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/packages/${deleteTarget.id}`, { method: 'DELETE' });
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      setSelectedIds((prev) => prev.filter((id) => id !== deletedId));
      await loadData();
      window.dispatchEvent(new Event('shanta:packages-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete package'));
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedPackages = packages.filter((p) => selectedIds.includes(p.id));
  const selectedTotalETB = selectedPackages.reduce((acc, p) => acc + Number(p.agreed_total_etb), 0);

  const openDeliverModal = async (ids: string[]) => {
    const items = packages.filter((p) => ids.includes(p.id));
    if (items.length === 0) return;
    const customerIds = new Set(items.map((i) => i.customer_id));
    if (customerIds.size > 1) {
      setError(t('Batch delivery requires all selected packages to belong to the same customer.'));
      return;
    }
    setModalError('');
    setSelectedIds(ids);
    const total = items.reduce((acc, p) => acc + Number(p.agreed_total_etb), 0);
    let advance = 0;
    try {
      const stRes = await apiRequest<{ customer: Customer }>(`/customers/${items[0].customer_id}/statement`);
      advance = Number(stRes.customer.advance_deposit_etb || 0);
    } catch {
      advance = 0;
    }
    setDeliverAdvanceETB(advance);
    const remainingDue = Math.max(0, total - advance);
    const pref = findPreferredAccount('ETB', 'Cash', cashes, banks);
    setDeliverForm({
      ...deliverForm,
      currency: 'ETB',
      received_by: items[0].customer_name,
      amount_received: remainingDue.toFixed(2),
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.payment_method,
    });
    setDeliverOpen(true);
  };

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/packages/deliver', {
        method: 'POST',
        body: JSON.stringify({
          package_ids: selectedIds,
          ...deliverForm,
        }),
      });
      setDeliverOpen(false);
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Delivery failed'));
    } finally {
      setSaving(false);
    }
  };

  const selectRegisteredSender = (s: SenderSuggestion) => {
    const existingMatch = customers.find(
      (c) =>
        c.sender_account_id === s.id ||
        (s.email && c.email && c.email.toLowerCase() === s.email.toLowerCase()) ||
        (s.phone_number && c.phone_number && c.phone_number === s.phone_number)
    );
    if (existingMatch) {
      setCustomerMode('existing');
      setPkgForm((prev) => ({
        ...prev,
        customer_id: existingMatch.id,
        sender_account_id: s.id,
      }));
    } else {
      setCustomerMode('new');
      setPkgForm((prev) => ({
        ...prev,
        sender_account_id: s.id,
        new_customer: {
          ...prev.new_customer,
          full_name: s.full_name,
          phone_number: s.phone_number || '',
          email: s.email || '',
        },
      }));
    }
    setSenderQuery(s.full_name);
    setLinkedSenderLabel(`${s.full_name} (@${s.username})`);
    setSuggestionsOpen(false);
  };

  const selectSavedCustomer = (c: Customer) => {
    setCustomerMode('existing');
    setPkgForm((prev) => ({
      ...prev,
      customer_id: c.id,
      sender_account_id: c.sender_account_id || '',
    }));
    setSenderQuery(c.full_name);
    setLinkedSenderLabel(c.sender_account_id ? `${c.full_name} (${t('linked sender')})` : '');
    setSuggestionsOpen(false);
  };

  const matchingSavedCustomers = senderQuery.trim()
    ? customers.filter((c) => {
        const q = senderQuery.trim().toLowerCase();
        return (
          c.full_name.toLowerCase().includes(q) ||
          c.phone_number.toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        );
      })
    : [];

  const calcItemTotal = (item: PackageProductDraft) =>
    item.pricing_method === 'per_kg'
      ? Number(item.weight_kg || 0) * Number(item.price_per_kg || 0)
      : Number(item.fixed_price || 0);

  const combinedPreviewTotal = pkgForm.items.reduce((sum, item) => sum + calcItemTotal(item), 0);
  const totalWeightKg = pkgForm.items.reduce((sum, item) => sum + Number(item.weight_kg || 0), 0);

  const accountOptions = [
    ...cashes
      .filter((c) => c.currency === deliverForm.currency)
      .map((c) => ({ key: `cash:${c.id}`, label: `${c.name} (${c.currency})` })),
    ...(deliverForm.currency === 'ETB'
      ? banks.map((b) => ({ key: `bank:${b.id}`, label: `${b.account_name} (ETB)` }))
      : []),
  ];

  const tripGroups = useMemo(() => {
    const groupsMap = new Map<string, PackageItem[]>();
    for (const pkg of packages) {
      const key = pkg.trip_id || '__unassigned__';
      const existing = groupsMap.get(key);
      if (existing) {
        existing.push(pkg);
      } else {
        groupsMap.set(key, [pkg]);
      }
    }

    const statusRank = (status?: string) => {
      if (status === 'Ongoing') return 0;
      if (status === 'Planning') return 1;
      if (status === 'Completed') return 2;
      return 3;
    };

    const groups = Array.from(groupsMap.entries()).map(([key, items]) => {
      const matchedTrip = key !== '__unassigned__' ? trips.find((tr) => tr.trip.id === key)?.trip : undefined;
      const tripCode = matchedTrip?.trip_code || items[0]?.trip_code || '';
      const tripName = matchedTrip?.name || items[0]?.trip_name || '';
      const totalWeightKg = items.reduce((sum, item) => sum + Number(item.weight_kg || 0), 0);
      const totalRevenueETB = items.reduce((sum, item) => sum + Number(item.agreed_total_etb || 0), 0);
      const deliveredCount = items.filter((item) => item.status === 'Delivered').length;

      return {
        key,
        trip: matchedTrip,
        tripCode,
        tripName,
        departureDate: matchedTrip?.departure_date || '',
        status: matchedTrip?.status,
        items,
        totalWeightKg,
        totalRevenueETB,
        deliveredCount,
      };
    });

    groups.sort((a, b) => {
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      if (a.departureDate && b.departureDate && a.departureDate !== b.departureDate) {
        return b.departureDate.localeCompare(a.departureDate);
      }
      return (a.tripCode || a.key).localeCompare(b.tripCode || b.key);
    });

    return groups;
  }, [packages, trips]);

  const toggleTripCollapse = (tripKey: string) => {
    setCollapsedTrips((prev) => ({ ...prev, [tripKey]: !prev[tripKey] }));
  };

  const renderPackagesTable = (items: PackageItem[], hideTripLabel = false) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
          <tr>
            <th className="px-3 py-3"><CheckSquare className="h-4 w-4 text-dash-muted" /></th>
            <th className="px-4 py-3">{t('Package')}</th>
            <th className="px-4 py-3">{t('Customer')}</th>
            <th className="px-4 py-3">{t('Pricing')}</th>
            <th className="px-4 py-3">{t('Photos')}</th>
            <th className="px-4 py-3">{t('Status')}</th>
            <th className="px-4 py-3 text-right">{t('Actions')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-dash-divider">
          {items.map((p) => {
            const canDeliver = p.status !== 'Delivered' && p.status !== 'Cancelled';
            return (
              <tr key={p.id} className="h-14 transition dash-row-hover">
                <td className="px-3 py-3">
                  {canDeliver && (
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(p.id)}
                      onChange={() => toggleSelect(p.id)}
                      className="h-4 w-4 rounded border-dash-border text-dash-primaryText"
                    />
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="text-xs font-semibold text-dash-primaryText">
                    {hideTripLabel
                      ? p.package_code
                      : `${p.package_code} · ${t(getTripLabel(trips, p.trip_id))}`}
                  </div>
                  <div className="font-semibold text-dash-text">{p.item_name}</div>
                  <div className="text-xs text-dash-muted">
                    {formatDate(p.collection_date)} · {p.weight_kg} kg
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Link to={`/customers?id=${p.customer_id}`} className="font-medium text-dash-primaryText hover:underline">
                    {p.customer_name}
                  </Link>
                  <div className="text-xs text-dash-muted">{p.customer_phone}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-dash-text">{formatMoney(p.agreed_total_etb)}</div>
                  <div className="text-xs text-dash-muted">
                    {p.pricing_method === 'per_kg'
                      ? `${p.weight_kg} kg × ${formatMoney(p.price_per_kg, p.currency)}`
                      : `${t('Fixed')} (${formatMoney(p.fixed_price, p.currency)})`}
                  </div>
                </td>
                <td className="px-4 py-3">
                  {p.photos?.length > 0 ? (
                    <div className="flex gap-1">
                      {p.photos.slice(0, 3).map((src, i) => (
                        <a key={i} href={resolveAssetUrl(src)} target="_blank" rel="noreferrer">
                          <img src={resolveAssetUrl(src)} alt={p.item_name} className="h-9 w-9 rounded-lg border object-cover" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-dash-muted">{t('None')}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={p.status} />
                  {p.approval_status === 'pending_approval' && (
                    <span className="ml-1.5 inline-flex rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-dash-warning">
                      {t('Awaiting Receipt')}
                    </span>
                  )}
                  {p.approval_status === 'approved' && (
                    <span className="ml-1.5 inline-flex rounded-full bg-[#05C168]/15 px-2 py-0.5 text-[10px] font-bold text-dash-success">
                      {t('Receipt Confirmed')}
                    </span>
                  )}
                  {p.approval_status === 'rejected' && (
                    <div className="mt-1 rounded-lg border border-[#FF5A65]/30 bg-[#FF5A65]/15 px-2 py-1 text-[11px] font-medium text-dash-danger">
                      {t('Receipt disputed by sender')}{p.rejection_reason ? `: ${p.rejection_reason}` : ''}
                    </div>
                  )}
                  {canDeliver && (
                    <select
                      value={p.status}
                      onChange={(e) => handleStatusChange(p.id, e.target.value as PackageStatus)}
                      className="mt-1.5 block rounded-lg border border-dash-border px-2 py-1 text-xs"
                    >
                      {STATUS_TRANSITIONS.map((st) => (
                        <option key={st} value={st}>{ts(st)}</option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                  <Button size="sm" variant="ghost" onClick={() => setDetailPkg(p)} title={t('View')}>
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openEditModal(p)} title={t('Edit Package')}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeleteTarget(p)}
                    title={t('Delete Package')}
                    className="text-dash-danger hover:text-dash-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                  {canDeliver ? (
                    <Button size="sm" onClick={() => openDeliverModal([p.id])}>
                      {t('Deliver')}
                    </Button>
                  ) : (
                    <span className="ml-1 text-xs text-dash-muted">
                      {p.delivery_info ? `${t('Delivered')} ${formatDate(p.delivery_info.delivery_date)}` : '—'}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Package Collection & Delivery')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Collect customer packages in Dubai, upload photos, and deliver individually or in batches')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedIds.length > 0 && (
            <Button variant="gold" onClick={() => openDeliverModal(selectedIds)}>
              <Truck className="h-4 w-4" /> {t('Deliver Selected ({count})', { count: selectedIds.length })}
            </Button>
          )}
          <Button
            onClick={() => {
              setModalError('');
              setPkgForm((prev) => ({
                ...prev,
                trip_id: prev.trip_id || pickDefaultTripId(trips),
                customer_id: prev.customer_id || customers[0]?.id || '',
              }));
              setCustomerMode(customers.length > 0 ? 'existing' : 'new');
              setCreateOpen(true);
            }}
          >
            <PackagePlus className="h-4 w-4" /> {t('New Package')}
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <input
              placeholder={t('Search package ID, customer, phone, item...')}
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
            <select
              value={filters.trip_id}
              onChange={(e) => setFilters({ ...filters, trip_id: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('All Trips')}</option>
              {trips.map((tItem) => (
                <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code} — {tItem.trip.name}</option>
              ))}
            </select>
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('All Statuses')}</option>
              {[...STATUS_TRANSITIONS, 'Delivered'].map((st) => (
                <option key={st} value={st}>{ts(st)}</option>
              ))}
            </select>
          </div>
          <div
            role="group"
            aria-label={t('View')}
            className="inline-flex shrink-0 items-center gap-1 self-start rounded-xl border border-dash-border bg-dash-surface p-1 text-xs font-semibold lg:self-auto"
          >
            <button
              type="button"
              onClick={() => setViewMode('by_trip')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-all duration-150 ${
                viewMode === 'by_trip'
                  ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/45'
                  : 'text-dash-muted hover:text-dash-text'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              {t('By Trip')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-all duration-150 ${
                viewMode === 'all'
                  ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/45'
                  : 'text-dash-muted hover:text-dash-text'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              {t('All Packages')}
            </button>
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingState label={t('Loading packages...')} />
      ) : packages.length === 0 ? (
        <EmptyState
          title={t('No packages recorded')}
          description={t('Add packages collected in Dubai and assign them to existing or new customers.')}
          action={<Button onClick={() => setCreateOpen(true)}>{t('Collect First Package')}</Button>}
        />
      ) : viewMode === 'by_trip' ? (
        <div className="space-y-4">
          {tripGroups.map((group) => {
            const isCollapsed = !!collapsedTrips[group.key];
            return (
              <Card key={group.key} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleTripCollapse(group.key)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-dash-divider bg-dash-surface/70 px-4 py-3.5 text-left transition-colors hover:bg-dash-surfaceAlt/60 sm:px-5"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-dash-muted" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-dash-muted" />
                    )}
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#3A36DB]/15 text-dash-primaryText">
                      <Plane className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-dash-text">
                          {group.tripCode
                            ? `${group.tripCode}${group.tripName ? ` — ${group.tripName}` : ''}`
                            : t('General / No Trip')}
                        </span>
                        {group.status && <StatusBadge status={group.status} />}
                      </div>
                      {group.departureDate && (
                        <div className="text-xs text-dash-muted tabular-nums">
                          {formatDate(group.departureDate)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    <span className="rounded-full border border-dash-border bg-dash-card px-2.5 py-1 font-semibold text-dash-text">
                      {group.items.length} {t(group.items.length === 1 ? 'package' : 'packages')}
                    </span>
                    <span className="rounded-full border border-dash-border bg-dash-card px-2.5 py-1 font-medium text-dash-muted">
                      {group.deliveredCount}/{group.items.length} {t('deliv.')}
                    </span>
                    <span className="rounded-full border border-dash-border bg-dash-card px-2.5 py-1 font-medium text-dash-muted">
                      {group.totalWeightKg.toFixed(1)} kg
                    </span>
                    <span className="rounded-full border border-[#3A36DB]/30 bg-[#3A36DB]/10 px-2.5 py-1 font-semibold text-dash-primaryText">
                      {formatMoney(group.totalRevenueETB)}
                    </span>
                  </div>
                </button>
                {!isCollapsed && renderPackagesTable(group.items, true)}
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden">{renderPackagesTable(packages, false)}</Card>
      )}

      {/* Create Package Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('Collect New Package(s)')}
        maxWidth="max-w-3xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip *')}</label>
              <select
                required
                value={pkgForm.trip_id}
                onChange={(e) => setPkgForm({ ...pkgForm, trip_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Select Trip...')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code} — {tItem.trip.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Collection Date *')}</label>
              <input
                type="date"
                required
                value={pkgForm.collection_date}
                onChange={(e) => setPkgForm({ ...pkgForm, collection_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Existing vs Inline Customer with Sender Autocomplete */}
          <div className="rounded-xl border border-dash-border bg-dash-input p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase text-dash-muted">
                {t('Customer / Sender (applies to all products below)')}
              </span>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${customerMode === 'existing' ? 'bg-[#3A36DB] text-white' : 'bg-dash-input text-dash-muted'}`}
                >
                  {t('Select Existing')}
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode('new')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${customerMode === 'new' ? 'bg-[#3A36DB] text-white' : 'bg-dash-input text-dash-muted'}`}
                >
                  {t('+ Create New')}
                </button>
              </div>
            </div>

            {/* Live Sender / Customer Autocomplete */}
            <div className="relative mb-2.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
              <input
                type="text"
                value={senderQuery}
                onFocus={() => setSuggestionsOpen(true)}
                onBlur={() => window.setTimeout(() => setSuggestionsOpen(false), 180)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSenderQuery(val);
                  setSuggestionsOpen(true);
                  if (!val.trim()) {
                    setLinkedSenderLabel('');
                  }
                }}
                placeholder={t('Type sender name, @username, phone, or email to see suggestions...')}
                className="w-full rounded-xl border border-dash-border bg-dash-input py-2 pl-9 pr-3 text-sm text-dash-text"
              />

              {suggestionsOpen &&
                (senderSuggestions.length > 0 || matchingSavedCustomers.length > 0) && (
                  <div className="dash-glass absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-dash-border p-1.5 shadow-glass">
                    {senderSuggestions.length > 0 && (
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-dash-primaryText">
                        {t('Registered Senders')}
                      </div>
                    )}
                    {senderSuggestions.map((s) => (
                      <button
                        key={`sender-${s.id}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectRegisteredSender(s);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[#3A36DB]/20"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold text-dash-text">
                            {s.full_name}{' '}
                            <span className="font-normal text-dash-muted">@{s.username}</span>
                          </div>
                          <div className="truncate text-[11px] text-dash-muted">
                            {[s.phone_number, s.email].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#3A36DB]/15 px-2 py-0.5 text-[10px] font-bold text-dash-primaryText">
                          {t('Sender Account')}
                        </span>
                      </button>
                    ))}

                    {matchingSavedCustomers.length > 0 && (
                      <div className="mt-1 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-dash-muted">
                        {t('Saved Customers')}
                      </div>
                    )}
                    {matchingSavedCustomers.slice(0, 6).map((c) => (
                      <button
                        key={`cust-${c.id}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectSavedCustomer(c);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition dash-row-hover"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold text-dash-text">{c.full_name}</div>
                          <div className="truncate text-[11px] text-dash-muted">
                            {[c.phone_number, c.email, c.location].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-dash-surfaceAlt px-2 py-0.5 text-[10px] font-bold text-dash-muted">
                          {t('Customer')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
            </div>

            {linkedSenderLabel && (
              <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#14CA74]/30 bg-[#05C168]/15 px-3 py-1.5 text-xs font-semibold text-dash-success">
                <span className="flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-dash-success" />
                  {t('Linked to')} {linkedSenderLabel}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLinkedSenderLabel('');
                    setPkgForm((prev) => ({ ...prev, sender_account_id: '' }));
                  }}
                  className="text-[11px] font-bold underline"
                >
                  {t('Clear')}
                </button>
              </div>
            )}

            {customerMode === 'existing' ? (
              <select
                required
                value={pkgForm.customer_id}
                onChange={(e) => {
                  const cid = e.target.value;
                  const c = customers.find((x) => x.id === cid);
                  setPkgForm({
                    ...pkgForm,
                    customer_id: cid,
                    sender_account_id: c?.sender_account_id || '',
                  });
                }}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              >
                <option value="">{t('Select customer...')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name} ({c.phone_number})</option>
                ))}
              </select>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  required
                  placeholder={`${t('Full Name')} *`}
                  value={pkgForm.new_customer.full_name}
                  onFocus={() => setSuggestionsOpen(true)}
                  onBlur={() => window.setTimeout(() => setSuggestionsOpen(false), 180)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSenderQuery(val);
                    setSuggestionsOpen(true);
                    setPkgForm({
                      ...pkgForm,
                      new_customer: { ...pkgForm.new_customer, full_name: val },
                    });
                  }}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder={`${t('Phone Number')} *`}
                  value={pkgForm.new_customer.phone_number}
                  onChange={(e) => setPkgForm({ ...pkgForm, new_customer: { ...pkgForm.new_customer, phone_number: e.target.value } })}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <input
                  placeholder={t('Email (optional, links sender portal)')}
                  type="email"
                  value={pkgForm.new_customer.email}
                  onChange={(e) => setPkgForm({ ...pkgForm, new_customer: { ...pkgForm.new_customer, email: e.target.value } })}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <input
                  placeholder={t('Delivery Address')}
                  value={pkgForm.new_customer.delivery_address}
                  onChange={(e) => setPkgForm({ ...pkgForm, new_customer: { ...pkgForm.new_customer, delivery_address: e.target.value } })}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <input
                  placeholder={t('City / Location')}
                  value={pkgForm.new_customer.location}
                  onChange={(e) => setPkgForm({ ...pkgForm, new_customer: { ...pkgForm.new_customer, location: e.target.value } })}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm sm:col-span-2"
                />
              </div>
            )}
            <div className="mt-2.5">
              <input
                placeholder={t('Sender Account ID / Username / Email (optional override — phone & email auto-match)')}
                value={pkgForm.sender_account_id}
                onChange={(e) => setPkgForm({ ...pkgForm, sender_account_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-xs text-dash-text"
              />
            </div>
          </div>

          {/* Shared Currency & Route Details */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Currency')}</label>
              <select
                value={pkgForm.currency}
                onChange={(e) => setPkgForm({ ...pkgForm, currency: e.target.value as Currency })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            {pkgForm.currency !== 'ETB' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB')}</label>
                <input
                  type="number"
                  step="0.0001"
                  placeholder={t('Uses trip/default rate if blank')}
                  value={pkgForm.exchange_rate}
                  onChange={(e) => setPkgForm({ ...pkgForm, exchange_rate: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Expected Delivery Date')}</label>
                <input
                  type="date"
                  value={pkgForm.expected_delivery_date}
                  onChange={(e) => setPkgForm({ ...pkgForm, expected_delivery_date: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            )}
            <input
              placeholder={t('Collection Location in Dubai')}
              value={pkgForm.collection_location_dubai}
              onChange={(e) => setPkgForm({ ...pkgForm, collection_location_dubai: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
            <input
              placeholder={t('Delivery Location in Ethiopia')}
              value={pkgForm.delivery_location_ethiopia}
              onChange={(e) => setPkgForm({ ...pkgForm, delivery_location_ethiopia: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
            {pkgForm.currency !== 'ETB' && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Expected Delivery Date')}</label>
                <input
                  type="date"
                  value={pkgForm.expected_delivery_date}
                  onChange={(e) => setPkgForm({ ...pkgForm, expected_delivery_date: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>

          {/* Multiple Product Details List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-dash-text">
                  {t('Product Details')} ({pkgForm.items.length})
                </h3>
                <p className="text-[11px] text-dash-muted">
                  {t('Add one or more products collected from this customer')}
                </p>
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={addProductItem}>
                <Plus className="h-3.5 w-3.5 text-dash-primaryText" /> {t('Add Another Product')}
              </Button>
            </div>

            {pkgForm.items.map((item, idx) => (
              <div
                key={idx}
                className="space-y-3 rounded-xl border border-dash-border bg-dash-input p-3.5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-dash-border pb-2">
                  <span className="text-xs font-extrabold text-dash-text">
                    {t('Product')} #{idx + 1}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-xs font-bold text-dash-primaryText">
                      {formatMoney(calcItemTotal(item).toFixed(2), pkgForm.currency)}
                    </span>
                    {pkgForm.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeProductItem(idx)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-dash-danger hover:bg-[#FF5A65]/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {t('Remove')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-dash-muted">
                      {t('Product / Item Name *')}
                    </label>
                    <input
                      required
                      value={item.item_name}
                      onChange={(e) => updateProductItem(idx, { item_name: e.target.value })}
                      placeholder={t('e.g. iPhone / Clothing Box')}
                      className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Weight (kg)')}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={item.weight_kg}
                      onChange={(e) => updateProductItem(idx, { weight_kg: e.target.value })}
                      className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Pricing Method *')}</label>
                    <select
                      value={item.pricing_method}
                      onChange={(e) =>
                        updateProductItem(idx, {
                          pricing_method: e.target.value as 'per_kg' | 'fixed',
                        })
                      }
                      className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                    >
                      <option value="per_kg">{t('Per Kilogram (Weight × Rate)')}</option>
                      <option value="fixed">{t('Fixed Price')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-dash-muted">
                      {item.pricing_method === 'per_kg' ? t('Price per kg *') : t('Agreed Fixed Price *')}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={item.pricing_method === 'per_kg' ? item.price_per_kg : item.fixed_price}
                      onChange={(e) =>
                        item.pricing_method === 'per_kg'
                          ? updateProductItem(idx, { price_per_kg: e.target.value })
                          : updateProductItem(idx, { fixed_price: e.target.value })
                      }
                      className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                    />
                  </div>
                  <input
                    placeholder={t('Item notes (optional)')}
                    value={item.notes}
                    onChange={(e) => updateProductItem(idx, { notes: e.target.value })}
                    className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm sm:col-span-2"
                  />
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={addProductItem}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#6C72FF]/50 bg-[#3A36DB]/10 py-2.5 text-xs font-bold text-dash-primaryText transition hover:bg-[#3A36DB]/20"
            >
              <Plus className="h-4 w-4" /> {t('Add Another Product for This Customer')}
            </button>
          </div>

          <ImageUploader
            category="packages"
            multiple
            urls={pkgForm.photos}
            onChange={(urls) => setPkgForm({ ...pkgForm, photos: urls })}
            label={t('Customer Package Photographs (uploaded once for this collection, multiple supported)')}
          />

          <textarea
            rows={2}
            placeholder={t('Shared collection notes (optional)')}
            value={pkgForm.notes}
            onChange={(e) => setPkgForm({ ...pkgForm, notes: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF5A65]/35 bg-[#3A36DB]/15 px-4 py-2.5 text-sm font-bold text-dash-primaryText">
            <span>
              {t('{count} Product(s) · {weight} kg total', { count: pkgForm.items.length, weight: totalWeightKg.toFixed(2) })}
            </span>
            <span>
              {t('Combined Agreed Total')}: {formatMoney(combinedPreviewTotal.toFixed(2), pkgForm.currency)}
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>
              {saving
                ? t('Saving...')
                : pkgForm.items.length > 1
                ? t('Save {count} Packages', { count: pkgForm.items.length })
                : t('Save Package')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Deliver Modal */}
      <Modal
        open={deliverOpen}
        onClose={() => setDeliverOpen(false)}
        title={t('Deliver {count} Package(s)', { count: selectedIds.length })}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleDeliver} className="space-y-4">
          <div className="rounded-xl border border-[#FF5A65]/35 bg-[#3A36DB]/15 p-3 text-sm text-dash-primaryText space-y-1">
            <div>
              {t('Total Package Charges to Recognize as Earned Revenue')}: <strong>{formatMoney(selectedTotalETB)}</strong>
            </div>
            {deliverAdvanceETB > 0 && (
              <div className="text-xs text-dash-warning">
                {t('Customer Advance Deposit Available')}: <strong>{formatMoney(deliverAdvanceETB)}</strong> · {t('Remaining Due')}:{' '}
                <strong>{formatMoney(Math.max(0, selectedTotalETB - deliverAdvanceETB))}</strong>
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Delivery Date *')}</label>
              <input
                type="date"
                required
                value={deliverForm.delivery_date}
                onChange={(e) => setDeliverForm({ ...deliverForm, delivery_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Received By *')}</label>
              <input
                required
                value={deliverForm.received_by}
                onChange={(e) => setDeliverForm({ ...deliverForm, received_by: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Amount Received Now')}</label>
              <input
                type="number"
                step="0.01"
                value={deliverForm.amount_received}
                onChange={(e) => setDeliverForm({ ...deliverForm, amount_received: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Currency')}</label>
              <select
                value={deliverForm.currency}
                onChange={(e) => {
                  const cur = e.target.value as Currency;
                  const pref = findPreferredAccount(cur, deliverForm.payment_method, cashes, banks);
                  setDeliverForm({
                    ...deliverForm,
                    currency: cur,
                    account_type: pref.account_type,
                    account_id: pref.account_id,
                  });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            {deliverForm.currency !== 'ETB' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB')}</label>
                <input
                  type="number"
                  step="0.0001"
                  placeholder={t('Uses trip/default rate if blank')}
                  value={deliverForm.exchange_rate}
                  onChange={(e) => setDeliverForm({ ...deliverForm, exchange_rate: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Method')}</label>
              <select
                value={deliverForm.payment_method}
                onChange={(e) => {
                  const pm = e.target.value;
                  const pref = findPreferredAccount(deliverForm.currency, pm, cashes, banks);
                  setDeliverForm({
                    ...deliverForm,
                    payment_method: pm,
                    account_type: pref.account_type,
                    account_id: pref.account_id,
                  });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="Cash">{t('Cash')}</option>
                <option value="Bank Transfer">{t('Bank Transfer')}</option>
                <option value="Telebirr">{t('Telebirr')}</option>
                <option value="Other">{t('Other')}</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Deposit To Wallet / Bank (optional)')}</label>
            <select
              value={deliverForm.account_id ? `${deliverForm.account_type}:${deliverForm.account_id}` : ''}
              onChange={(e) => {
                if (!e.target.value) {
                  setDeliverForm({ ...deliverForm, account_type: '', account_id: '' });
                  return;
                }
                const [acctType, id] = e.target.value.split(':');
                setDeliverForm({ ...deliverForm, account_type: acctType, account_id: id });
              }}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('Do not adjust wallet')}</option>
              {accountOptions.map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </select>
          </div>
          <input
            placeholder={t('Delivery confirmation notes')}
            value={deliverForm.confirmation_note}
            onChange={(e) => setDeliverForm({ ...deliverForm, confirmation_note: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeliverOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Confirming...') : t('Complete Delivery')}</Button>
          </div>
        </form>
      </Modal>
      {/* Package Detail Modal */}
      <Modal
        open={Boolean(detailPkg)}
        onClose={() => setDetailPkg(null)}
        title={detailPkg ? `${detailPkg.package_code} — ${detailPkg.item_name}` : ''}
        maxWidth="max-w-2xl"
      >
        {detailPkg && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Customer')}</div>
                <div className="font-semibold">{detailPkg.customer_name}</div>
                <div className="text-xs text-dash-muted">{detailPkg.customer_phone}</div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Agreed Charge')}</div>
                <div className="font-semibold text-dash-primaryText">{formatMoney(detailPkg.agreed_total_etb)}</div>
                <div className="text-xs text-dash-muted">
                  {t('Orig')}: {formatMoney(detailPkg.agreed_total_original, detailPkg.currency)} · {t('Rate')}: {detailPkg.exchange_rate}
                </div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Dubai Collection')}</div>
                <div className="font-medium">{detailPkg.collection_location_dubai || '—'}</div>
                <div className="text-xs text-dash-muted">{formatDate(detailPkg.collection_date)}</div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Ethiopia Delivery')}</div>
                <div className="font-medium">{detailPkg.delivery_location_ethiopia || '—'}</div>
                <div className="text-xs text-dash-muted">
                  {detailPkg.expected_delivery_date ? `${t('Expected')}: ${formatDate(detailPkg.expected_delivery_date)}` : ''}
                </div>
              </div>
            </div>
            {detailPkg.description && (
              <div>
                <div className="text-xs font-semibold text-dash-muted">{t('Description')}</div>
                <p className="text-dash-muted">{detailPkg.description}</p>
              </div>
            )}
            {detailPkg.delivery_info && (
              <div className="rounded-xl border border-[#14CA74]/30 bg-[#05C168]/15 p-3 text-xs text-dash-success">
                {t('Delivered on')} <strong>{formatDate(detailPkg.delivery_info.delivery_date)}</strong> {t('to')}{' '}
                <strong>{detailPkg.delivery_info.received_by}</strong> · {t('Received')}:{' '}
                <strong>{formatMoney(detailPkg.delivery_info.amount_received)}</strong> ({ts(detailPkg.delivery_info.payment_method)})
                {detailPkg.delivery_info.confirmation_note && <div>{t('Note')}: {detailPkg.delivery_info.confirmation_note}</div>}
              </div>
            )}
            {detailPkg.photos?.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold text-dash-muted">{t('Package Photos')}</div>
                <div className="flex flex-wrap gap-2">
                  {detailPkg.photos.map((src, i) => (
                    <a key={i} href={resolveAssetUrl(src)} target="_blank" rel="noreferrer">
                      <img src={resolveAssetUrl(src)} alt={detailPkg.item_name} className="h-24 w-24 rounded-xl border object-cover" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit Package Modal */}
      <Modal
        open={Boolean(editingPkg)}
        onClose={() => setEditingPkg(null)}
        title={editingPkg ? `${t('Edit Package')} — ${editingPkg.package_code}` : t('Edit Package')}
        maxWidth="max-w-2xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleUpdatePackage} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip *')}</label>
              <select
                required
                value={editForm.trip_id}
                onChange={(e) => setEditForm({ ...editForm, trip_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Select Trip...')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>
                    {tItem.trip.trip_code} — {tItem.trip.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Customer *')}</label>
              <select
                required
                value={editForm.customer_id}
                onChange={(e) => setEditForm({ ...editForm, customer_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Select customer...')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.phone_number})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Package Code')}</label>
              <input
                value={editForm.package_code}
                onChange={(e) => setEditForm({ ...editForm, package_code: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Product / Item Name *')}</label>
              <input
                required
                value={editForm.item_name}
                onChange={(e) => setEditForm({ ...editForm, item_name: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Collection Date *')}</label>
              <input
                type="date"
                required
                value={editForm.collection_date}
                onChange={(e) => setEditForm({ ...editForm, collection_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Expected Delivery Date')}</label>
              <input
                type="date"
                value={editForm.expected_delivery_date}
                onChange={(e) => setEditForm({ ...editForm, expected_delivery_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Pricing Method *')}</label>
              <select
                value={editForm.pricing_method}
                onChange={(e) =>
                  setEditForm({ ...editForm, pricing_method: e.target.value as 'per_kg' | 'fixed' })
                }
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="per_kg">{t('Per Kilogram (Weight × Rate)')}</option>
                <option value="fixed">{t('Fixed Price')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Weight (kg)')}</label>
              <input
                type="number"
                step="0.01"
                value={editForm.weight_kg}
                onChange={(e) => setEditForm({ ...editForm, weight_kg: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {editForm.pricing_method === 'per_kg' ? t('Price per kg *') : t('Agreed Fixed Price *')}
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={editForm.pricing_method === 'per_kg' ? editForm.price_per_kg : editForm.fixed_price}
                onChange={(e) =>
                  editForm.pricing_method === 'per_kg'
                    ? setEditForm({ ...editForm, price_per_kg: e.target.value })
                    : setEditForm({ ...editForm, fixed_price: e.target.value })
                }
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Pricing Currency')}</label>
              <select
                value={editForm.currency}
                onChange={(e) => setEditForm({ ...editForm, currency: e.target.value as Currency })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            {editForm.currency !== 'ETB' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB')}</label>
                <input
                  type="number"
                  step="0.0001"
                  placeholder={t('Uses trip/default rate if blank')}
                  value={editForm.exchange_rate}
                  onChange={(e) => setEditForm({ ...editForm, exchange_rate: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            )}
            <input
              placeholder={t('Dubai collection location')}
              value={editForm.collection_location_dubai}
              onChange={(e) => setEditForm({ ...editForm, collection_location_dubai: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
            <input
              placeholder={t('Ethiopia delivery address')}
              value={editForm.delivery_location_ethiopia}
              onChange={(e) => setEditForm({ ...editForm, delivery_location_ethiopia: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>

          <textarea
            rows={2}
            placeholder={t('Description')}
            value={editForm.description}
            onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />

          <textarea
            rows={2}
            placeholder={t('Notes (optional)')}
            value={editForm.notes}
            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />

          <ImageUploader
            category="packages"
            multiple
            urls={editForm.photos}
            onChange={(urls) => setEditForm({ ...editForm, photos: urls })}
            label={t('Package Photos')}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#6C72FF]/35 bg-[#3A36DB]/15 px-4 py-2.5 text-sm font-bold text-dash-primaryText">
            <span>{editForm.weight_kg || '0'} kg</span>
            <span>
              {t('Agreed Charge')}:{' '}
              {formatMoney(
                (editForm.pricing_method === 'per_kg'
                  ? Number(editForm.weight_kg || 0) * Number(editForm.price_per_kg || 0)
                  : Number(editForm.fixed_price || 0)
                ).toFixed(2),
                editForm.currency
              )}
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditingPkg(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t('Saving...') : t('Save Changes')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Package Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Delete Package')}
        message={
          deleteTarget
            ? t(
                'Delete package {code} ({item})? Any delivered revenue entry for this package will be reversed. Packages with active payments cannot be deleted until the payment is reversed.',
                { code: deleteTarget.package_code, item: deleteTarget.item_name }
              )
            : ''
        }
        confirmLabel={t('Delete')}
        onConfirm={handleDeletePackage}
        onCancel={() => setDeleteTarget(null)}
        loading={saving}
      />
    </div>
  );
};
