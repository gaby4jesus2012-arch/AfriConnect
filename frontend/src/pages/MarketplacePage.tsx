import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Building2, Plus, Search, ShoppingBag, Store, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

const CATEGORIES = [
  'All', 'Fashion', 'Electronics', 'Phones', 'Computers', 'Beauty', 'Art',
  'Handmade products', 'Food', 'Agriculture', 'Services', 'Digital products', 'Books', 'Local products',
];

interface Listing {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  category: string;
  condition: string;
  country_code: string;
  city: string;
  delivery_info: string;
  seller_username: string;
  seller_name: string;
  seller_verification: string;
  seller_owner_badge: number;
  business_name?: string;
  is_saved: boolean;
}

interface Business {
  id: string;
  name: string;
  category: string;
  description: string;
  country_code: string;
  city: string;
  website: string;
  is_verified: number;
  owner_name: string;
}

export const MarketplacePage: React.FC = () => {
  const { user, countries, getCountry, t } = useApp();
  const [tab, setTab] = useState<'listings' | 'businesses'>('listings');
  const [listings, setListings] = useState<Listing[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [category, setCategory] = useState('All');
  const [countryFilter, setCountryFilter] = useState('');
  const [q, setQ] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [newCat, setNewCat] = useState('Fashion');
  const [countryCode, setCountryCode] = useState('NG');

  const loadListings = async () => {
    const params = new URLSearchParams();
    if (category !== 'All') params.set('category', category);
    if (q.trim()) params.set('q', q.trim());
    if (countryFilter) params.set('country', countryFilter);
    const res = await apiFetch<{ listings: Listing[] }>(`/api/ecosystem/marketplace?${params.toString()}`);
    setListings(res.listings);
  };

  const loadBusinesses = async () => {
    const res = await apiFetch<{ businesses: Business[] }>('/api/ecosystem/businesses');
    setBusinesses(res.businesses);
  };

  useEffect(() => { loadListings(); loadBusinesses(); }, [category, countryFilter]);

  const toggleSave = async (id: string) => {
    await apiFetch(`/api/ecosystem/marketplace/${id}/save`, { method: 'POST' });
    loadListings();
  };

  const createListing = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/ecosystem/marketplace', {
      method: 'POST',
      body: JSON.stringify({ title, description, price: Number(price), category: newCat, countryCode }),
    });
    setTitle('');
    setDescription('');
    setPrice('');
    setShowCreate(false);
    loadListings();
  };

  const deleteListing = async (id: string) => {
    if (!window.confirm(t('Delete this marketplace listing?'))) return;
    await apiFetch(`/api/ecosystem/marketplace/${id}`, { method: 'DELETE' });
    await loadListings();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold flex items-center gap-2"><ShoppingBag className="w-5 h-5 text-orange-600" /> {t('AfriConnect Marketplace & Business')}</h1>
          <p className="text-xs text-slate-500">{t('Discover authentic products, services, and verified African businesses')}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('listings')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold ${tab === 'listings' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}
          >
            {t('Marketplace')}
          </button>
          <button
            type="button"
            onClick={() => setTab('businesses')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold ${tab === 'businesses' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}
          >
            {t('Businesses')} ({businesses.length})
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> {t('Sell Item')}
          </button>
        </div>
      </div>

      {tab === 'listings' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-52 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadListings()}
                placeholder={t('Search products...')}
                className="flex-1 bg-transparent text-sm outline-none"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium"
              aria-label={t('Filter marketplace category')}
            >
              {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
            </select>
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium max-w-52"
              aria-label={t('Filter marketplace by country')}
            >
              <option value="">🌍 {t('All Africa')}</option>
              {countries.filter((c) => c.code !== 'GLOBAL').map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {listings.map((item) => {
              const c = getCountry(item.country_code);
              return (
                <div key={item.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950 text-orange-700 dark:text-orange-300 font-semibold">{item.category}</span>
                      <span>{c?.flag} {item.city || c?.name}</span>
                    </div>
                    <h3 className="font-bold text-base mt-2">{item.title}</h3>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{item.description}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                        {item.currency} {item.price.toLocaleString()}
                      </span>
                      <button type="button" onClick={() => toggleSave(item.id)} className={item.is_saved ? 'text-emerald-600' : 'text-slate-400'}>
                        <Bookmark className={`w-4 h-4 ${item.is_saved ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        {item.business_name || item.seller_name}
                        <VerificationBadges verificationType={item.seller_verification} ownerBadge={item.seller_owner_badge} />
                      </span>
                      <Link to={`/u/${item.seller_username}`} className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">{t('View Seller')}</Link>
                    </div>
                    {user?.id === item.seller_id && (
                      <button type="button" onClick={() => deleteListing(item.id)} className="w-full py-1.5 rounded-lg border border-red-200 text-red-600 text-[11px] font-semibold hover:bg-red-50 dark:hover:bg-red-950/20">
                        {t('Delete Listing')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {listings.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-50" />
              {t('No listings match these filters yet. Try another country/category or clear your search.')}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>{t('Commerce & Payments:')}</strong> {t('AfriConnect supports country-appropriate payment providers (Mobile Money, Card, Bank Transfer) when configured. Direct checkout is disabled until a compliant provider is connected.')}
            </span>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {businesses.map((b) => (
            <div key={b.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-emerald-600" />
                  {b.name}
                  {Boolean(b.is_verified) && <VerificationBadges verificationType="business" />}
                </h3>
                <span className="text-xs text-slate-500">{getCountry(b.country_code)?.flag} {b.city}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{b.description}</p>
              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{b.category}</div>
            </div>
          ))}
          {businesses.length === 0 && <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">{t('No businesses have been listed yet. You can create a marketplace listing while business profiles are being added.')}</div>}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={createListing} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-3 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Create Marketplace Listing')}</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5" /></button>
            </div>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('Product or service name')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <textarea required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('Describe condition, specs, and delivery...')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={t('Price')} className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              <div className="flex items-center px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm bg-slate-50 dark:bg-slate-800/50">
                {countries.find((c) => c.code === countryCode)?.currency || t('Currency')} · {t('auto')}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={newCat} onChange={(e) => setNewCat(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs">
                {CATEGORIES.filter((c) => c !== 'All').map((c) => <option key={c} value={c}>{t(c)}</option>)}
              </select>
              <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs">
                {countries.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
              </select>
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold">{t('Publish Listing')}</button>
          </form>
        </div>
      )}
    </div>
  );
};
