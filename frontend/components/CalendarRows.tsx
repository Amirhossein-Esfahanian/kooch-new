import { Children, isValidElement, type ReactNode } from "react";

/** Semantic rows/cells without changing the existing CSS-grid layout or button actions. */
export function CalendarRows({ children, columns }: { children: ReactNode; columns: number }) {
  const cells = Children.toArray(children);
  const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, index) => cells.slice(index * columns, (index + 1) * columns));
  return rows.map((row, index) => <div role="row" className="contents" key={index}>
    {row.map((cell, column) => {
      const props = isValidElement<{ "data-calendar-selected"?: boolean; "data-calendar-disabled"?: boolean; disabled?: boolean }>(cell) ? cell.props : {};
      return <div role="gridcell" key={column} className="min-w-0 [&>button]:w-full"
        aria-selected={props["data-calendar-selected"]} aria-disabled={props["data-calendar-disabled"] ?? props.disabled}>{cell}</div>;
    })}
  </div>);
}
