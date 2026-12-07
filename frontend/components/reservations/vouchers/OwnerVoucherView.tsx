"use client";

import { useCallback } from "react";
import { useSiteCurrencyLabel } from "@/lib/currency";
import { getOwnerVoucher, type OwnerVoucher } from "@/lib/owner-voucher";
import { formatNumber } from "@/lib/account-reservations";
import { VoucherDocument, VoucherField, voucherMoney } from "./VoucherDocument";
import { VoucherQueryState } from "./VoucherQueryState";
import { useVoucher } from "./useVoucher";

export function OwnerVoucherView({ propertyId, reservationId }: { propertyId: number; reservationId: number }) {
  const load = useCallback((signal: AbortSignal) => getOwnerVoucher(propertyId, reservationId, signal), [propertyId, reservationId]);
  return <FinancialVoucherView load={load} />;
}

export function FinancialVoucherView({ load }: { load: (signal: AbortSignal) => Promise<OwnerVoucher> }) {
  const { state, retry } = useVoucher(load);
  const currencyLabel = useSiteCurrencyLabel(state.status === "ready" ? state.data.currencyLabel : null);
  if (state.status !== "ready") return <VoucherQueryState {...state} retry={retry} />;
  const voucher = state.data;
  return (
    <VoucherDocument voucher={voucher} audience="financial" currencyLabel={currencyLabel}>
      <VoucherField label="مبلغ پرداخت‌شده مهمان">{voucherMoney(voucher.grossAmount, currencyLabel)}</VoucherField>
      <VoucherField label="نرخ کمیسیون Kooch">{formatNumber(voucher.commissionRate)}٪</VoucherField>
      <VoucherField label="کمیسیون Kooch">{voucherMoney(voucher.commissionAmount, currencyLabel)}</VoucherField>
      <VoucherField label="مبلغ قابل تسویه به اقامتگاه" prominent>{voucherMoney(voucher.propertyPayableAmount, currencyLabel)}</VoucherField>
    </VoucherDocument>
  );
}
