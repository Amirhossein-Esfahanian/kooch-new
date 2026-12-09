import { KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import { KoochIcon } from "@/components/KoochIcon";
import { toPersianDigits } from "@/lib/persian-digits";

export type UnitOccupancyDraft = {
  adults: string; approveOverride: boolean; reason: string; coordinated: boolean; safe: boolean;
};
export type OccupancyEvaluation = {
  status: "Normal" | "Exceptional" | "Invalid";
  canOverrideOccupancy?: boolean;
  overrideContributingRoomTypeIds?: number[];
  allocations?: ExplicitGuestAllocation[];
  units: Array<{ selectedRoomIndex: number; roomTypeId: number; status: "Normal" | "Exceptional" | "Invalid";
    maxAdults: number; maxChildren: number; allowExtraGuest: boolean; maxExtraGuests: number;
    adultCapacity: number; childCapacity: number; freeChildren: number; childRateChildren: number; adultEquivalentChildren: number;
    additionalAdultEquivalentGuests?: number }>;
  errors: string[];
};
export type ExplicitGuestAllocation = { selectedRoomIndex: number; roomTypeId: number; adults: number; childAges: number[];
  approveOverride: boolean; reason: string; ownerGuestSafetyConfirmed: boolean };

export function ManualOccupancyEditor({ names, values, childAges, childRooms, evaluation, review, disabled, onUnitChange, onChildChange,
  unitIndexes, readOnlyAllocation = false }: {
  names: Array<string | undefined>; values: UnitOccupancyDraft[]; childAges: string[]; childRooms: string[];
  evaluation: OccupancyEvaluation | null; review: boolean; disabled: boolean;
  onUnitChange: (index: number, patch: Partial<UnitOccupancyDraft>) => void;
  onChildChange: (index: number, room: string) => void;
  unitIndexes?: number[]; readOnlyAllocation?: boolean;
}) {
  return <section aria-label="تخصیص واقعی مهمانان" className="grid gap-3">
    {!unitIndexes && <h3 className="text-sm font-bold">تخصیص واقعی مهمانان</h3>}
    {!review && !readOnlyAllocation && (!unitIndexes || unitIndexes.includes(0)) && <p className="text-xs text-muted-foreground">تعداد واقعی بزرگسالان و اتاق هر کودک را مشخص کنید؛ ظرفیت هر واحد در سرور بررسی می‌شود.</p>}
    {!review && !readOnlyAllocation && (!unitIndexes || unitIndexes.includes(0)) && childAges.map((age, index) => <KoochField key={index} label={`اتاق کودک ${toPersianDigits(index + 1)} (${toPersianDigits(age)} سال)`} required>
      <KoochSelect value={childRooms[index] ?? ""} disabled={disabled} onChange={event => onChildChange(index, event.target.value)}>
        <option value="">انتخاب اتاق</option>
        {names.map((name, unit) => <option key={unit} value={unit}>{name ?? `واحد ${toPersianDigits(unit + 1)}`}</option>)}
      </KoochSelect>
    </KoochField>)}
    {names.map((name, index) => {
      if (unitIndexes && !unitIndexes.includes(index)) return null;
      const value = values[index];
      const unit = evaluation?.units.find(unit => unit.selectedRoomIndex === index);
      const exceptional = unit?.status === "Exceptional";
      const ages = childAges.filter((_, child) => childRooms[child] === String(index));
      return <div key={index} className={`grid gap-2 rounded-lg border p-3 ${exceptional ? "border-warning" : unit?.status === "Invalid" ? "border-destructive" : "border-border"}`}>
        {!unitIndexes && <h4 className="text-sm font-semibold">{name ?? `واحد ${toPersianDigits(index + 1)}`}</h4>}
        {review || readOnlyAllocation ? <p className="text-sm">تخصیص واقعی: {toPersianDigits(value.adults)} بزرگسال، {toPersianDigits(ages.length)} کودک{ages.length > 0 ? ` (سن: ${ages.map(toPersianDigits).join("، ")})` : ""}</p>
          : <KoochField label={`بزرگسالان واحد ${toPersianDigits(index + 1)}`} required>
            <KoochInput type="number" min={1} max={100} value={value.adults} disabled={disabled}
              onChange={event => onUnitChange(index, { adults: event.target.value, approveOverride: false, coordinated: false, safe: false })} />
          </KoochField>}
        {unit && <>
          {unit.status === "Normal" && <p className="text-xs text-muted-foreground">تخصیص عادی</p>}
          <p className="text-xs text-muted-foreground">حدود عادی: {toPersianDigits(unit.maxAdults)} بزرگسال پایه، {toPersianDigits(unit.allowExtraGuest ? unit.maxExtraGuests : 0)} نفر اضافه؛ ظرفیت مستقل کودک: {toPersianDigits(unit.childCapacity)}</p>
          <p className="text-xs text-muted-foreground">کودک رایگان: {toPersianDigits(unit.freeChildren)}؛ با نرخ کودک: {toPersianDigits(unit.childRateChildren)}؛ معادل بزرگسال: {toPersianDigits(unit.adultEquivalentChildren)}</p>
        </>}
        {exceptional && <>
          <p className="flex items-start gap-2 text-sm text-warning"><KoochIcon name="warning" className="!h-4 !w-4" />یک مهمان معادل بزرگسال بیش از ظرفیت عادی؛ نیازمند تأیید استثنا</p>
          {!review ? <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={value.approveOverride} disabled={disabled}
            onChange={event => onUnitChange(index, { approveOverride: event.target.checked, coordinated: false, safe: false })} />انتخاب استثنایی واحد {toPersianDigits(index + 1)}</label>
            : <>
              <p className="text-xs text-warning">قیمت مرجع این واحد، نرخ پایهٔ اقامت با هزینه‌های مهمان و تخفیف‌های قابل اعمال است؛ هزینهٔ استثنا طبق تعرفهٔ نفر اضافهٔ اقامتگاه محاسبه می‌شود. نرخ توافقی اختیاری است.</p>
              <KoochField label={`دلیل استثنای واحد ${toPersianDigits(index + 1)}`} required>
                <KoochTextarea rows={2} maxLength={100} value={value.reason} disabled={disabled}
                  onChange={event => onUnitChange(index, { reason: event.target.value })} />
              </KoochField>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={value.coordinated} disabled={disabled}
                onChange={event => onUnitChange(index, { coordinated: event.target.checked })} />هماهنگی مالک و مهمان برای واحد {toPersianDigits(index + 1)} انجام شده است.</label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={value.safe} disabled={disabled}
                onChange={event => onUnitChange(index, { safe: event.target.checked })} />قانونی و ایمن بودن اقامت در واحد {toPersianDigits(index + 1)} را تأیید می‌کنم.</label>
            </>}
        </>}
        {unit?.status === "Invalid" && <p role="alert" className="text-sm text-destructive">این تخصیص مجاز نیست؛ تعداد یا توزیع مهمانان را اصلاح کنید. استثنا بدون مجوز یا افزایش ظرفیت مستقل کودک مجاز نیست.</p>}
      </div>;
    })}
    {evaluation?.status === "Invalid" && (!unitIndexes || unitIndexes.includes(0)) && <p role="alert" className="text-sm text-destructive">تخصیص معتبر نیست؛ مجموع بزرگسالان، سن و اتاق همهٔ کودکان و ظرفیت هر واحد باید با اطلاعات اقامت سازگار باشد.</p>}
  </section>;
}
