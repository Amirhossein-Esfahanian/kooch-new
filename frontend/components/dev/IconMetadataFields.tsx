import { KoochCheckbox, KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import type { IconEditChoice } from "@/scripts/icon-import-server.mjs";
import { categoryLabels } from "./icon-gallery-options";

export function IconMetadataFields({ value, suffix, onChange, disabled, nameError }: {
  value: IconEditChoice; suffix: string; onChange: (change: Partial<IconEditChoice>) => void; disabled?: boolean; nameError?: string;
}) {
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      <KoochField label={`نام معنایی ${suffix}`} required error={nameError}>
        <KoochInput dir="ltr" value={value.name} maxLength={64} disabled={disabled} onChange={event => onChange({ name: event.target.value })} />
      </KoochField>
      <KoochField label={`دسته‌بندی ${suffix}`}><KoochSelect value={value.category} disabled={disabled} onChange={event => onChange({ category: event.target.value as IconEditChoice["category"] })}>
        {Object.entries(categoryLabels).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
      </KoochSelect></KoochField>
      <KoochField label={`کاربرد ${suffix}`} required><KoochTextarea rows={2} maxLength={500} value={value.usage} disabled={disabled} onChange={event => onChange({ usage: event.target.value })} /></KoochField>
      <KoochField label={`بررسی مجوز ${suffix}`} required helperText="منبع، نوع مجوز و نتیجهٔ بررسی مجازبودن استفاده را ثبت کنید."><KoochTextarea rows={2} maxLength={2000} value={value.licenseReview} disabled={disabled} onChange={event => onChange({ licenseReview: event.target.value })} /></KoochField>
    </div>
    <KoochCheckbox label={`آینه‌سازی در RTL — ${suffix}`} checked={value.mirrorInRtl} disabled={disabled} onChange={event => onChange({ mirrorInRtl: event.target.checked })} />
  </>;
}
