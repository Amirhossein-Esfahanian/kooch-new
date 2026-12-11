"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import { normalizeIranianNationalCode, validateIranianNationalCode } from "@/lib/iran-national-code";
import { toLatinDigits } from "@/lib/persian-digits";
import { apiRequest } from "@/lib/owner-api";
import type { GuestResponse } from "./GuestManagement";

const initialForm = {
  identityMode: "Iranian" as "Iranian" | "Foreign", firstName: "", lastName: "", mobile: "", email: "",
  nationalCode: "", passportNumber: "", nationality: "ایران", birthDate: "", gender: "", address: "", notes: "",
};
type Field = keyof typeof initialForm;

export function GuestCreateDialog({ open, onOpenChange, onCreated }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  onCreated: (guest: GuestResponse) => void | Promise<void>;
}) {
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => { if (!open) { setForm(initialForm); setErrors({}); } }, [open]);
  const iranian = form.identityMode === "Iranian";
  function update(field: Field, value: string) {
    setForm(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const next: Partial<Record<Field, string>> = {};
    if (!form.firstName.trim()) next.firstName = "نام مهمان الزامی است.";
    if (!form.lastName.trim()) next.lastName = "نام خانوادگی مهمان الزامی است.";
    if (iranian) {
      const error = validateIranianNationalCode(form.nationalCode);
      if (error) next.nationalCode = error;
      if (!form.mobile.trim()) next.mobile = "شماره موبایل مهمان ایرانی الزامی است.";
    } else {
      if (!form.nationality.trim() || ["ایران", "Iran", "IR"].includes(form.nationality.trim())) next.nationality = "کشور تابعیت مهمان خارجی را وارد کنید.";
      if (!form.passportNumber.trim()) next.passportNumber = "شماره پاسپورت مهمان خارجی الزامی است.";
      if (!form.mobile.trim() && !form.email.trim()) next.mobile = "شماره موبایل یا ایمیل مهمان الزامی است.";
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const guest = await apiRequest<GuestResponse>("/admin/guests", { method: "POST", body: JSON.stringify({
        firstName: form.firstName.trim(), lastName: form.lastName.trim(),
        mobile: toLatinDigits(form.mobile).trim() || null, email: form.email.trim().toLowerCase() || null,
        nationalCode: iranian ? normalizeIranianNationalCode(form.nationalCode) : null,
        passportNumber: iranian ? null : form.passportNumber.trim(), nationality: iranian ? "ایران" : form.nationality.trim(),
        birthDate: form.birthDate || null, gender: form.gender || null, address: form.address.trim() || null, notes: form.notes.trim() || null,
      }) });
      onOpenChange(false);
      toast.success("مهمان اضافه شد.");
      await onCreated(guest);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "مهمان ذخیره نشد.");
    } finally { inFlight.current = false; setSaving(false); }
  }
  return <KoochDialog open={open} onOpenChange={next => { if (!saving) onOpenChange(next); }} closeDisabled={saving} title="افزودن مهمان"
    footer={<><KoochButton type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>انصراف</KoochButton>
      <KoochButton type="submit" form="guest-create-form" loading={saving}>ذخیره مهمان</KoochButton></>}>
    <form id="guest-create-form" className="grid gap-4" onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4 md:grid-cols-2">
        <KoochField label="نام" required error={errors.firstName}><KoochInput required maxLength={100} value={form.firstName} onChange={event => update("firstName", event.target.value)} /></KoochField>
        <KoochField label="نام خانوادگی" required error={errors.lastName}><KoochInput required maxLength={100} value={form.lastName} onChange={event => update("lastName", event.target.value)} /></KoochField>
        <KoochField label="موبایل" required={iranian} error={errors.mobile}><KoochInput required={iranian} inputMode="tel" maxLength={30} value={form.mobile} onChange={event => update("mobile", event.target.value)} /></KoochField>
        <KoochField label="ایمیل"><KoochInput dir="ltr" type="email" maxLength={320} value={form.email} onChange={event => update("email", event.target.value)} /></KoochField>
        <KoochField label="نوع هویت" required><KoochSelect value={form.identityMode} onChange={event => {
          const mode = event.target.value as typeof form.identityMode;
          setForm(current => ({ ...current, identityMode: mode, nationalCode: "", passportNumber: "", nationality: mode === "Iranian" ? "ایران" : "" }));
          setErrors({});
        }}><option value="Iranian">ایرانی</option><option value="Foreign">خارجی</option></KoochSelect></KoochField>
        {iranian ? <KoochField label="کد ملی" required error={errors.nationalCode}><KoochInput required inputMode="numeric" maxLength={20} value={form.nationalCode} onChange={event => update("nationalCode", event.target.value)} /></KoochField>
          : <><KoochField label="کشور تابعیت" required error={errors.nationality}><KoochInput required maxLength={100} value={form.nationality} onChange={event => update("nationality", event.target.value)} /></KoochField>
            <KoochField label="شماره پاسپورت" required error={errors.passportNumber}><KoochInput required dir="ltr" maxLength={50} value={form.passportNumber} onChange={event => update("passportNumber", event.target.value)} /></KoochField></>}
        <KoochField label="تاریخ تولد"><KoochInput type="date" value={form.birthDate} onChange={event => update("birthDate", event.target.value)} /></KoochField>
        <KoochField label="جنسیت"><KoochSelect value={form.gender} onChange={event => update("gender", event.target.value)}><option value="">انتخاب نشده</option><option value="Female">زن</option><option value="Male">مرد</option><option value="Other">سایر</option></KoochSelect></KoochField>
      </fieldset>
      <KoochField label="آدرس"><KoochTextarea rows={3} disabled={saving} maxLength={1000} value={form.address} onChange={event => update("address", event.target.value)} /></KoochField>
      <KoochField label="یادداشت"><KoochTextarea rows={3} disabled={saving} maxLength={2000} value={form.notes} onChange={event => update("notes", event.target.value)} /></KoochField>
    </form>
  </KoochDialog>;
}
