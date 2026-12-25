import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ push: vi.fn(), query: "roomTypeId=4" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }), useParams: () => ({ id: "3" }),
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock("@/components/admin/AdminPropertyPanel", () => ({
  AdminPropertyPanel: ({ children }: { children: ReactNode | ((property: { defaultMealPlanName: null }) => ReactNode) }) =>
    <>{typeof children === "function" ? children({ defaultMealPlanName: null }) : children}</>,
}));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({ OwnerLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: false, loading: false, workspaces: [] }) }));
vi.mock("@/components/owner/RoomManagement", () => ({
  RoomManagement: ({ propertyId, onManageRates, settingsNavigation }: { propertyId: number; onManageRates?: (id: number) => void; settingsNavigation?: { workspace: string; targetId: string | null; roomTypeId: string | null; field: string | null } }) =>
    <button data-testid="room-management" data-workspace={settingsNavigation?.workspace} data-target={settingsNavigation?.targetId} data-room={settingsNavigation?.roomTypeId} data-field={settingsNavigation?.field} onClick={() => onManageRates?.(4)}>تقویم اقامتگاه {propertyId}</button>,
}));
vi.mock("@/components/owner/OwnerPricingGrid", () => ({
  OwnerPricingGrid: ({ propertyId, initialRoomTypeId, context, settingsTarget }: { propertyId: number; initialRoomTypeId?: number; context: string; settingsTarget?: string }) =>
    <div data-testid="calendar" data-property={propertyId} data-room={initialRoomTypeId} data-context={context} data-settings-target={settingsTarget} />,
}));

import RoomsPage from "@/app/admin/properties/[id]/rooms/page";
import PricingPage from "@/app/admin/properties/[id]/pricing/page";
import OwnerPricingPage from "@/app/owner/properties/[id]/pricing/page";
import OwnerRoomsPage from "@/app/owner/properties/[id]/rooms/page";

beforeEach(() => { mocks.push.mockReset(); mocks.query = "roomTypeId=4"; });

it("links the selected room to the existing calendar in the same property", () => {
  render(<RoomsPage />);
  fireEvent.click(screen.getByRole("button", { name: "تقویم اقامتگاه 3" }));
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/3/pricing?roomTypeId=4");
});

it.each(["admin", "owner"] as const)("forwards room-setting navigation to the existing editor without remounting (%s)", workspace => {
  mocks.query = `setting=${workspace}.child-capacity&roomTypeId=4&field=maxChildren`;
  const Page = workspace === "admin" ? RoomsPage : OwnerRoomsPage;
  const view = render(<Page />);
  const editor = screen.getByTestId("room-management");
  expect(editor.dataset).toMatchObject({ workspace, target: `${workspace}.child-capacity`, room: "4", field: "maxChildren" });
  mocks.query = `setting=${workspace}.room-extra-guests&roomTypeId=4&field=allowExtraGuest`;
  view.rerender(<Page />);
  expect(screen.getByTestId("room-management")).toBe(editor);
  expect(editor.dataset.target).toBe(`${workspace}.room-extra-guests`);
});

it("restores the room preselection on direct entry or reload", () => {
  const view = render(<PricingPage />);
  expect(screen.getByTestId("calendar").dataset).toMatchObject({ property: "3", room: "4", context: "admin" });
  view.unmount();
  render(<PricingPage />);
  expect(screen.getByTestId("calendar").dataset.room).toBe("4");
});

it("forwards only allowlisted Admin guest-rules targets without changing room scope", () => {
  mocks.query = "roomTypeId=4&setting=admin.guest-pricing-rules";
  const view = render(<PricingPage />);
  expect(screen.getByTestId("calendar").dataset.settingsTarget).toBe("admin.guest-pricing-rules");
  expect(screen.getByTestId("calendar").dataset.room).toBe("4");
  mocks.query = "roomTypeId=4&setting=owner.guest-pricing-rules";
  view.rerender(<PricingPage />);
  expect(screen.getByTestId("calendar").dataset.settingsTarget).toBeUndefined();
});

it("forwards only allowlisted Owner guest-rules targets without remounting the calendar", () => {
  mocks.query = "setting=owner.guest-pricing-rules";
  const view = render(<OwnerPricingPage />);
  const calendar = screen.getByTestId("calendar");
  expect(calendar.dataset.settingsTarget).toBe("owner.guest-pricing-rules");
  mocks.query = "setting=admin.guest-pricing-rules";
  view.rerender(<OwnerPricingPage />);
  expect(screen.getByTestId("calendar")).toBe(calendar);
  expect(calendar.dataset.settingsTarget).toBeUndefined();
});

it.each(["", "roomTypeId=0", "roomTypeId=-4", "roomTypeId=4.5", "roomTypeId=invalid"])("does not invent a room preselection for invalid input: %s", query => {
  mocks.query = query;
  render(<PricingPage />);
  expect(screen.getByTestId("calendar").dataset.room).toBeUndefined();
  expect(screen.getByTestId("calendar").dataset.property).toBe("3");
});
