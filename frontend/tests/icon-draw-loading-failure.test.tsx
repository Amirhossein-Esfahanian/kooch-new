import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const loading = vi.hoisted(() => ({ imports: vi.fn() }));
vi.mock("@/components/KoochDrawIcon", async () => {
  loading.imports();
  throw new Error("Animation chunk unavailable");
});
import { KoochIcon } from "@/components/KoochIcon";

it("keeps the original accessible static icon after load failure without retrying on hover or remount", async () => {
  const view = render(<button data-kooch-icon-draw-trigger><KoochIcon name="navLightGuests" animation="draw"
    size="lg" aria-label="مهمانان" /></button>);
  const original = screen.getByRole("img", { name: "مهمانان" });
  const html = view.container.innerHTML;
  expect(original.style.mask).toContain("user-group-simple.svg");
  expect(original.style.getPropertyValue("--kooch-icon-size")).toBe("1.5rem");
  await waitFor(() => expect(loading.imports).toHaveBeenCalledTimes(1));
  expect(view.container.innerHTML).toBe(html);
  fireEvent.mouseEnter(view.container.firstElementChild!);
  fireEvent.mouseLeave(view.container.firstElementChild!);
  view.rerender(<KoochIcon name="navLightDashboard" animation="draw" aria-label="داشبورد" />);
  await waitFor(() => expect(screen.getByRole("img", { name: "داشبورد" }).style.mask).toContain("gauge-high.svg"));
  expect(view.container.querySelector("svg")).toBeNull();
  expect(loading.imports).toHaveBeenCalledTimes(1);
});
