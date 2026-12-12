"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";
import { KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import disclosureStyles from "@/components/KoochDisclosure.module.css";
import { normalizeIranianNationalCode, validateIranianNationalCode } from "@/lib/iran-national-code";
import { toLatinDigits } from "@/lib/persian-digits";
import { apiRequest } from "@/lib/owner-api";
import type { GuestResponse } from "./GuestManagement";
import styles from "./GuestCreateDialog.module.css";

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
  const formRef = useRef<HTMLFormElement>(null);
  const optionalRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (!open) { setForm(initialForm); setErrors({}); } }, [open]);
  const iranian = form.identityMode === "Iranian";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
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
    if (Object.keys(next).length) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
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
    size="md" className={styles.dialog} bodyClassName={styles.body}
    footer={<><KoochButton type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>انصراف</KoochButton>
      <KoochButton type="submit" form="guest-create-form" loading={saving}>ذخیره مهمان</KoochButton></>}>
    <form ref={formRef} id="guest-create-form" className="grid gap-3" onSubmit={submit} onInvalidCapture={event => {
      if (optionalRef.current?.contains(event.target as Node)) optionalRef.current.open = true;
    }}>
      <fieldset disabled={saving} className={styles.fields}>
        <KoochField label="نام" required error={errors.firstName}><KoochInput required maxLength={100} value={form.firstName} onChange={event => update("firstName", event.target.value)} /></KoochField>
        <KoochField label="نام خانوادگی" required error={errors.lastName}><KoochInput required maxLength={100} value={form.lastName} onChange={event => update("lastName", event.target.value)} /></KoochField>
        <div className={`${styles.identityFields} ${iranian ? "" : styles.foreignIdentity}`}>
        <KoochField label="نوع هویت" required><KoochSelect value={form.identityMode} onChange={event => {
          const mode = event.target.value as typeof form.identityMode;
          setForm(current => ({ ...current, identityMode: mode, nationalCode: "", passportNumber: "", nationality: mode === "Iranian" ? "ایران" : "" }));
          setErrors({});
        }}><option value="Iranian">ایرانی</option><option value="Foreign">خارجی</option></KoochSelect></KoochField>
        {iranian ? <KoochField label="کد ملی" required error={errors.nationalCode}><KoochInput required inputMode="numeric" maxLength={10} value={form.nationalCode}
          onChange={event => update("nationalCode", normalizeIranianNationalCode(event.target.value).replace(/\D/g, "").slice(0, 10))}
          onPaste={event => {
            event.preventDefault();
            const input = event.currentTarget;
            const digits = normalizeIranianNationalCode(event.clipboardData.getData("text")).replace(/\D/g, "");
            update("nationalCode", (form.nationalCode.slice(0, input.selectionStart ?? 0) + digits + form.nationalCode.slice(input.selectionEnd ?? 0)).slice(0, 10));
          }} /></KoochField>
          : <><KoochField label="کشور تابعیت" required error={errors.nationality}><KoochInput required maxLength={100} value={form.nationality} onChange={event => update("nationality", event.target.value)} /></KoochField>
            <KoochField label="شماره پاسپورت" required error={errors.passportNumber}><KoochInput required dir="ltr" maxLength={50} value={form.passportNumber} onChange={event => update("passportNumber", event.target.value)} /></KoochField></>}
        </div>
        <KoochField label="موبایل" required={iranian} error={errors.mobile}><KoochInput required={iranian} inputMode="tel" maxLength={30} value={form.mobile} onChange={event => update("mobile", event.target.value)} /></KoochField>
        <KoochField label="ایمیل"><KoochInput dir="ltr" type="email" maxLength={320} value={form.email} onChange={event => update("email", event.target.value)} /></KoochField>
      </fieldset>
      <details ref={optionalRef} className={`${disclosureStyles.animated} border-t border-border pt-1`}>
        <summary className="cursor-pointer rounded-lg py-3 text-sm font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">اطلاعات تکمیلی (اختیاری)</summary>
        <fieldset disabled={saving} className={styles.fields}>
          <div role="group" aria-labelledby="guest-create-birth-date-label" className="grid gap-2">
            <span id="guest-create-birth-date-label" className="text-sm font-semibold text-foreground">تاریخ تولد</span>
            <KoochDatePicker mode="single" label={null} placeholder="انتخاب تاریخ تولد" portal="dialog"
                autoConfirmOnSelect showMonthYearSelectors="inline" yearRange={{ past: 90, future: 0 }} maxDate={today}
                manualInput clearable loadHolidayData={false} highlightHolidays={false} showOccasions={false}
              triggerIcon={<KoochSvgIcon src="/svgs/calendar-2.svg" className="text-muted-foreground" />}
              controlClassName="h-10 w-full px-3 py-2 text-start text-sm"
              value={form.birthDate || null} onChange={value => update("birthDate", value ?? "")} />
          </div>
          <KoochField label="جنسیت"><KoochSelect value={form.gender} onChange={event => update("gender", event.target.value)}><option value="">انتخاب نشده</option><option value="Female">زن</option><option value="Male">مرد</option><option value="Other">سایر</option></KoochSelect></KoochField>
          <KoochField label="آدرس" className={styles.fullWidth}><KoochTextarea className={styles.textarea} rows={2} maxLength={1000} value={form.address} onChange={event => update("address", event.target.value)} /></KoochField>
          <KoochField label="یادداشت" className={styles.fullWidth}><KoochTextarea className={styles.textarea} rows={2} maxLength={2000} value={form.notes} onChange={event => update("notes", event.target.value)} /></KoochField>
        </fieldset>
      </details>
    </form>
  </KoochDialog>;
}
