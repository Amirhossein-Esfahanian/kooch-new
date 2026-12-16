"use client";

export type CalendarDisplayMode = "default" | "table" | "calendar";

const options = [
  { value: "default", label: "نمایش پیش‌فرض", asset: "default.svg" },
  { value: "table", label: "نمایش جدول", asset: "table-2.svg" },
  { value: "calendar", label: "نمایش تقویم", asset: "calendar-2.svg" },
] as const;

export function CalendarDisplayModeSelector({ value, onChange, disabled, label }: {
  value: CalendarDisplayMode;
  onChange: (mode: CalendarDisplayMode) => void;
  disabled?: boolean;
  label: string;
}) {
  return <div aria-label={label} className="inline-flex rounded-lg border border-border bg-muted p-1" role="group">
    {options.map(option => <button key={option.value} aria-label={option.label} disabled={disabled}
      aria-pressed={value === option.value}
      className={`grid size-9 place-items-center rounded-lg transition-colors duration-150 ease-out ${value === option.value
        ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-background hover:text-foreground"}`}
      title={option.label} type="button" onClick={() => { if (value !== option.value) onChange(option.value); }}>
      <span aria-hidden="true" className="size-5 bg-current" style={{
        WebkitMaskImage: `url("/svgs/${option.asset}")`, WebkitMaskPosition: "center", WebkitMaskRepeat: "no-repeat", WebkitMaskSize: "contain",
        maskImage: `url("/svgs/${option.asset}")`, maskPosition: "center", maskRepeat: "no-repeat", maskSize: "contain",
      }} />
    </button>)}
  </div>;
}
