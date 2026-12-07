import React, { useState } from "react";
import { ShieldCheck, Phone, Loader2, AlertCircle } from "lucide-react";
import { loginPurchasePortal } from "../utils/portalAuth";

export default function PortalPhoneGate({ portalType, title, onSuccess }) {
  const [phoneInput, setPhoneInput] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const last10 = (phoneInput || "").replace(/\D/g, "").slice(-10);
    if (last10.length < 10) {
      setError("Please enter a valid 10-digit registered mobile number.");
      return;
    }

    try {
      setSubmitting(true);
      await loginPurchasePortal({ phone: last10, portalType });
      if (onSuccess) await onSuccess();
    } catch (err) {
      setError(err?.message || "Unauthorized: phone number not registered.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <ShieldCheck size={22} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{title}</h1>
            <p className="text-xs text-slate-500">DRINQKART B2B Purchase Management System</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 mt-6">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Registered Mobile Number *
            </label>
            <div className="relative">
              <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Enter 10-digit mobile number"
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                autoFocus
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
            <span>{submitting ? "Verifying..." : "Verify & Access Orders"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
