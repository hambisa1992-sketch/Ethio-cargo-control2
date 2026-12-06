import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Printer, RotateCcw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEtb, formatEthiopianDateHint } from '../i18n/translations';
import { ActorProfile, CargoMovementRow, ReferenceCatalog } from '../types/ecc';

interface FeeScheduleRow {
  id: number;
  code: string;
  title: string;
  feeType: string;
  calculationMethod: string;
  rateEtb: string;
  categoryName: string;
  regionName: string;
  approvalReference: string;
  authorizedInstitution: string;
  legalBasisNote: string;
  effectiveFrom: string;
  approvalStatus: string;
  isDemo: boolean;
}

interface ReceiptRow {
  id: number;
  receiptNumber: string;
  cargoMovementCode: string;
  cargoOwnerName: string;
  amountEtb: string;
  feeDescription: string;
  qrVerificationCode: string;
  isDemo: boolean;
  isReversed?: boolean;
  issuedAt: string;
}

interface PaymentRow {
  id: number;
  paymentReference: string;
  cargoMovementId: number;
  cargoMovementCode: string;
  cargoOwnerName: string;
  amountEtb: string;
  paymentMethod: string;
  paymentProvider: string;
  environmentMode: string;
  status: string;
  verificationReference: string | null;
  isDemo: boolean;
  createdAt: string;
  receipt: ReceiptRow | null;
}

export const RevenueModule: React.FC<{
  subView: 'fees' | 'payments' | 'reconciliation';
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  onNavigateSubView?: (route: string) => void;
}> = ({ subView: initialSubView, actor, catalog, onNavigateSubView }) => {
  const [subView, setSubView] = useState(initialSubView);
  const [schedules, setSchedules] = useState<FeeScheduleRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [cargos, setCargos] = useState<CargoMovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  // Tariff form
  const [tTitle, setTTitle] = useState('');
  const [tMethod, setTMethod] = useState('PER_QUINTAL');
  const [tRate, setTRate] = useState('10');
  const [tRef, setTRef] = useState('');
  const [tInst, setTInst] = useState('Demonstration Environment (Illustrative Only)');
  const [tLegal, setTLegal] = useState('Illustrative demonstration tariff pending competent institutional approval.');
  const [tCatId, setTCatId] = useState('');
  const [tRegId, setTRegId] = useState('');

  // Payment submission form
  const [pCargoId, setPCargoId] = useState('');
  const [pMethod, setPMethod] = useState('BANK_TRANSFER');
  const [pProvider, setPProvider] = useState('DEMO_BANK_SANDBOX');
  const [pRef, setPRef] = useState('');

  // Receipt & verification modals
  const [receiptModal, setReceiptModal] = useState<{ receipt: ReceiptRow; qrDataUrl: string } | null>(null);
  const [verifyModal, setVerifyModal] = useState<{
    paymentId: number;
    paymentRef: string;
    verificationReference: string;
    outcome: 'VERIFIED' | 'FAILED';
  } | null>(null);
  const [reverseModal, setReverseModal] = useState<{ paymentId: number; paymentRef: string; reason: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [feeRes, payRes, cargoRes] = await Promise.all([
        apiFetch<{ feeSchedules: FeeScheduleRow[] }>('/api/fees', { requireAuth: true }),
        apiFetch<{ payments: PaymentRow[] }>('/api/payments', { requireAuth: true }),
        apiFetch<{ cargos: CargoMovementRow[] }>('/api/cargo', { requireAuth: true }),
      ]);
      setSchedules(feeRes.feeSchedules);
      setPayments(payRes.payments);
      setCargos(cargoRes.cargos);
      const unpaid = cargoRes.cargos.find((c) => c.paymentStatus === 'PENDING');
      if (!pCargoId && unpaid) setPCargoId(String(unpaid.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load revenue data.');
    } finally {
      setLoading(false);
    }
  }, [pCargoId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleProposeTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/fees', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          title: tTitle,
          calculationMethod: tMethod,
          rateEtb: Number(tRate),
          approvalReference: tRef,
          authorizedInstitution: tInst,
          legalBasisNote: tLegal,
          cargoCategoryId: tCatId ? Number(tCatId) : null,
          regionId: tRegId ? Number(tRegId) : null,
          isDemo: true,
        }),
      });
      setSuccessMsg('Tariff proposed and routed to Maker-Checker Approvals (a second administrator must approve it).');
      setTTitle('');
      setTRef('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to propose tariff.');
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          cargoMovementId: Number(pCargoId),
          paymentMethod: pMethod,
          paymentProvider: pProvider,
          verificationReference: pRef,
        }),
      });
      setSuccessMsg('Payment submitted in SUBMITTED state. Reconciliation officer verification is required before receipt issuance.');
      setPRef('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment submission failed.');
    }
  };

  const handleVerifyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyModal) return;
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/payments/${verifyModal.paymentId}/verify`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          verificationReference: verifyModal.verificationReference.trim(),
          outcome: verifyModal.outcome,
        }),
      });
      setSuccessMsg(
        verifyModal.outcome === 'VERIFIED'
          ? 'Payment verified and digital receipt generated.'
          : 'Payment marked as FAILED and logged in audit trail.'
      );
      setVerifyModal(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment verification failed.');
    }
  };

  const handleRequestReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseModal) return;
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/payments/${reverseModal.paymentId}/reverse-request`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ reason: reverseModal.reason.trim() }),
      });
      setSuccessMsg('Payment reversal request submitted to Maker-Checker approvals.');
      setReverseModal(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reversal.');
    }
  };

  const openReceipt = async (receipt: ReceiptRow) => {
    try {
      const res = await apiFetch<{ dataUrl: string }>(`/api/qr?value=${encodeURIComponent(receipt.cargoMovementCode)}`);
      setReceiptModal({ receipt, qrDataUrl: res.dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to render receipt QR.');
    }
  };

  const canProposeTariff = actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN';
  const canVerifyPayment = ['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'PAYMENT_RECONCILIATION_OFFICER'].includes(actor.roleCode);

  const revenueTabs: Array<{ id: 'fees' | 'payments' | 'reconciliation'; label: string; route: string; hidden?: boolean }> = [
    { id: 'fees', label: 'Government Revenue & Fee Schedules', route: 'fee-config' },
    { id: 'payments', label: 'Payments & Receipts', route: 'payments' },
    {
      id: 'reconciliation',
      label: 'Reconciliation Ledger',
      route: 'reconciliation',
      hidden: ['CARGO_OWNER', 'DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
        {revenueTabs
          .filter((t) => !t.hidden)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubView(t.id);
                onNavigateSubView?.(t.route);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                subView === t.id
                  ? 'bg-[#0B192C] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {error && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>}
      {successMsg && <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">{successMsg}</div>}

      {subView === 'fees' && (
        <>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900">
            <strong>Legal & Tariff Governance Safeguard:</strong> Illustrative demonstration rates are not enacted Ethiopian government taxes. New tariffs require legal authorization reference and Maker-Checker dual approval. Station/registration officers cannot modify tariffs.
          </div>

          {canProposeTariff && (
            <form onSubmit={handleProposeTariff} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Propose Configurable Fee Schedule (Maker-Checker)</h1>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  required
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  placeholder="Schedule Title"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <select value={tMethod} onChange={(e) => setTMethod(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  <option value="PER_QUINTAL">Per Quintal (100 kg)</option>
                  <option value="PER_KG">Per Kilogram (kg)</option>
                  <option value="PER_TONNE">Per Metric Tonne</option>
                  <option value="PER_PACKAGE">Per Package</option>
                  <option value="FLAT_SHIPMENT">Flat per Shipment</option>
                  <option value="ZERO_FEE">Zero-Fee Exemption</option>
                </select>
                <input
                  required
                  type="number"
                  step="0.01"
                  value={tRate}
                  onChange={(e) => setTRate(e.target.value)}
                  placeholder="Rate (ETB)"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={tRef}
                  onChange={(e) => setTRef(e.target.value)}
                  placeholder="Authorization Reference"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={tInst}
                  onChange={(e) => setTInst(e.target.value)}
                  placeholder="Authorized Institution"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <select value={tCatId} onChange={(e) => setTCatId(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  <option value="">All Cargo Categories</option>
                  {catalog.cargoCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameEn}
                    </option>
                  ))}
                </select>
                <select value={tRegId} onChange={(e) => setTRegId(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  <option value="">National Scope</option>
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={tLegal}
                  onChange={(e) => setTLegal(e.target.value)}
                  placeholder="Legal basis / demonstration note"
                  className="md:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <button type="submit" className="px-5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Submit Tariff for Dual Approval
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">Configured Fee Schedules</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Code & Title</th>
                    <th className="text-left px-4 py-3 font-semibold">Scope</th>
                    <th className="text-right px-4 py-3 font-semibold">Rate</th>
                    <th className="text-left px-4 py-3 font-semibold">Authorization Reference</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schedules.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono-data font-semibold text-[#0B192C]">
                          {s.code} {s.isDemo ? '· DEMO' : ''}
                        </div>
                        <div className="text-slate-700">{s.title}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {s.regionName} · {s.categoryName}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-data font-semibold">
                        {formatEtb(s.rateEtb)} ({s.calculationMethod})
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>{s.approvalReference}</div>
                        <div className="text-[11px] text-slate-500">{s.authorizedInstitution}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-blue-800">{s.approvalStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {(subView === 'payments' || subView === 'reconciliation') && (
        <>
          <div className="bg-slate-900 text-slate-200 rounded-lg p-4 text-xs">
            <strong>Demonstration Payment Environment:</strong> External Telebirr and commercial bank gateways are not yet connected with production credentials. Payments are submitted with a transaction reference and verified by an authorized Reconciliation Officer—never auto-verified on button click.
          </div>

          {subView === 'payments' && (
            <form onSubmit={handleSubmitPayment} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Record Submitted Payment Reference</h1>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <select
                  required
                  value={pCargoId}
                  onChange={(e) => setPCargoId(e.target.value)}
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Select Cargo Movement...</option>
                  {cargos
                    .filter((c) => Number(c.applicableFeeEtb) > 0 && c.paymentStatus === 'PENDING')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.cargoMovementId} — {formatEtb(c.applicableFeeEtb)} ({c.ownerName})
                      </option>
                    ))}
                </select>
                <select value={pMethod} onChange={(e) => setPMethod(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="MOBILE_MONEY">Mobile Money (Sandbox)</option>
                  <option value="AUTHORIZED_PSP">Authorized Payment Service Provider</option>
                  <option value="GOV_PAYMENT_REF">Government Payment Reference</option>
                  <option value="CASH_PERMITTED">Cash (Where Officially Permitted)</option>
                </select>
                <input
                  required
                  value={pProvider}
                  onChange={(e) => setPProvider(e.target.value)}
                  placeholder="Provider (e.g. DEMO_BANK_SANDBOX)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={pRef}
                  onChange={(e) => setPRef(e.target.value)}
                  placeholder="Bank / Transaction Reference"
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <button type="submit" className="px-5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Submit Payment for Verification
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">
                {subView === 'reconciliation' ? 'Payment Reconciliation & Verification Ledger' : 'Payments & Digital Receipts'}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Payment Ref</th>
                    <th className="text-left px-4 py-3 font-semibold">Cargo & Owner</th>
                    <th className="text-left px-4 py-3 font-semibold">Method & Provider Ref</th>
                    <th className="text-right px-4 py-3 font-semibold">Amount</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                    <th className="text-right px-4 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Loading payments...
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-mono-data font-semibold text-[#0B192C]">{p.paymentReference}</div>
                          <div className="text-[11px] text-slate-500">{p.environmentMode}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono-data font-medium">{p.cargoMovementCode}</div>
                          <div className="text-[11px] text-slate-500">{p.cargoOwnerName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{p.paymentMethod} · {p.paymentProvider}</div>
                          <div className="font-mono-data text-[11px] text-slate-500">Ref: {p.verificationReference || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono-data font-semibold">{formatEtb(p.amountEtb)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold ${
                              p.status === 'VERIFIED'
                                ? 'text-emerald-700'
                                : p.status === 'REVERSED' || p.status === 'FAILED'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {p.status === 'SUBMITTED' && canVerifyPayment && (
                            <button
                              onClick={() =>
                                setVerifyModal({
                                  paymentId: p.id,
                                  paymentRef: p.paymentReference,
                                  verificationReference: p.verificationReference || '',
                                  outcome: 'VERIFIED',
                                })
                              }
                              className="px-2.5 py-1 bg-emerald-700 text-white rounded hover:bg-emerald-800 inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Verify
                            </button>
                          )}
                          {p.receipt && (
                            <button
                              onClick={() => void openReceipt(p.receipt!)}
                              className="px-2.5 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <FileText className="w-3 h-3" /> Receipt
                            </button>
                          )}
                          {p.status === 'VERIFIED' && canVerifyPayment && (
                            <button
                              onClick={() =>
                                setReverseModal({
                                  paymentId: p.id,
                                  paymentRef: p.paymentReference,
                                  reason: '',
                                })
                              }
                              className="px-2 py-1 text-red-700 hover:underline inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> Reverse
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Payment Verification Modal */}
      {verifyModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleVerifyPayment} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B192C]">Verify Payment ({verifyModal.paymentRef})</h3>
              <p className="text-xs text-slate-500 mt-1">
                Maker-Checker control prevents the submitter from verifying their own payment submission.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reconciliation Outcome *</label>
              <select
                value={verifyModal.outcome}
                onChange={(e) => setVerifyModal({ ...verifyModal, outcome: e.target.value as 'VERIFIED' | 'FAILED' })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="VERIFIED">VERIFIED — Issue Government Receipt</option>
                <option value="FAILED">FAILED — Reject Unmatched Settlement</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Verified Bank / PSP Settlement Reference *</label>
              <input
                required
                value={verifyModal.verificationReference}
                onChange={(e) => setVerifyModal({ ...verifyModal, verificationReference: e.target.value })}
                placeholder="Enter settled bank or PSP reference"
                className="w-full px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVerifyModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Confirm Verification Decision
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Reversal Request Modal */}
      {reverseModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleRequestReversal} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B192C]">Request Payment Reversal ({reverseModal.paymentRef})</h3>
              <p className="text-xs text-slate-500 mt-1">
                Original payment records remain preserved. Reversal requires Maker-Checker approval by a second authority.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mandatory Reversal Justification *</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={reverseModal.reason}
                onChange={(e) => setReverseModal({ ...reverseModal, reason: e.target.value })}
                placeholder="Explain bank chargeback, duplicate settlement, or approved refund basis..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReverseModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md">
                Submit Reversal Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Verifiable Digital Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-semibold text-[#0B192C]">ETHIO CARGO CONTROL</div>
                <div className="text-[11px] text-slate-500">Digital Verification Receipt</div>
                <div className="font-mono-data text-sm font-bold text-[#0B192C] mt-1">
                  {receiptModal.receipt.receiptNumber}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                {receiptModal.receipt.isDemo && (
                  <span className="text-[11px] font-bold text-amber-800 border border-amber-300 bg-amber-50 px-2 py-0.5 rounded">
                    DEMO RECEIPT
                  </span>
                )}
                {receiptModal.receipt.isReversed && (
                  <span className="text-[11px] font-bold text-red-800 border border-red-300 bg-red-50 px-2 py-0.5 rounded">
                    PAYMENT REVERSED
                  </span>
                )}
              </div>
            </div>

            <div className="py-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Cargo Movement ID</span>
                <span className="font-mono-data font-semibold">{receiptModal.receipt.cargoMovementCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Cargo Owner</span>
                <span className="font-medium">{receiptModal.receipt.cargoOwnerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount Recorded</span>
                <span className="font-mono-data font-bold text-emerald-800">{formatEtb(receiptModal.receipt.amountEtb)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Fee Basis</span>
                <span className="text-right max-w-[220px]">{receiptModal.receipt.feeDescription}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Issued Date</span>
                <span className="font-mono-data">{formatEthiopianDateHint(receiptModal.receipt.issuedAt)}</span>
              </div>
            </div>

            <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 rounded p-3">
              <img src={receiptModal.qrDataUrl} alt="Digital receipt QR code" className="w-20 h-20" />
              <div className="text-[11px] text-slate-600">
                <div className="font-semibold text-slate-900">Verification Code</div>
                <div className="font-mono-data mt-0.5">{receiptModal.receipt.qrVerificationCode}</div>
                <div className="mt-1">Verify anytime on the Public Cargo Tracking portal.</div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-3 no-print">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </button>
              <button
                onClick={() => setReceiptModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
