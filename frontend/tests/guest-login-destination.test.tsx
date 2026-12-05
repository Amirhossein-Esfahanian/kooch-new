import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ push: vi.fn(), request: vi.fn(), refresh: vi.fn(), destination: "/account" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({ refreshSession: mocks.refresh }),
  resolveSessionDestination: () => mocks.destination,
}));
vi.mock("@/lib/owner-api", () => ({ apiRequest: mocks.request, setToken: vi.fn() }));
import LoginPage from "@/app/login/page";
import OwnerLoginPage from "@/app/owner/login/page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.destination = "/account";
  mocks.request.mockResolvedValue({ token: "synthetic-token" });
  mocks.refresh.mockResolvedValue({ workspaces: ["account"] });
});

it.each([
  [undefined, "/account", "/"],
  ["/booking/checkout?session=x", "/account", "/booking/checkout?session=x"],
  ["/account/profile", "/account", "/account/profile"],
  ["https://outside.test", "/account", "/"],
  ["//outside.test", "/account", "/"],
  [undefined, "/admin", "/admin"],
  [undefined, "/owner/properties/3", "/owner/properties/3"],
])("preserves safe returns and management destinations: %s %s", async (returnTo, destination, expected) => {
  mocks.destination = destination;
  render(await LoginPage({ searchParams: Promise.resolve({ returnTo }) }));
  fireEvent.change(screen.getByLabelText(/ایمیل یا شماره موبایل/), { target: { value: "guest@example.test" } });
  fireEvent.change(screen.getByLabelText(/^رمز عبور/), { target: { value: "password1" } });
  fireEvent.submit(screen.getByLabelText(/^رمز عبور/).closest("form")!);
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expected));
});

it("keeps the Owner login account fallback unchanged", async () => {
  render(<OwnerLoginPage />);
  fireEvent.change(screen.getByLabelText(/ایمیل یا شماره موبایل/), { target: { value: "owner@example.test" } });
  fireEvent.change(screen.getByLabelText(/^رمز عبور/), { target: { value: "password1" } });
  fireEvent.submit(screen.getByLabelText(/^رمز عبور/).closest("form")!);
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/account"));
});
