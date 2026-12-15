"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { synchronizeCalendarHistoryUser } from "@/lib/calendar-operation-history";
import {
  apiRequest,
  ApiRequestError,
  clearToken,
  getToken,
} from "@/lib/owner-api";
import {
  getStoredOwnerPropertyId,
  getRememberedWorkspace,
  onSessionRevoked,
  type StoredWorkspace,
} from "@/lib/auth-session";

export type AuthWorkspace = StoredWorkspace;
export type PlatformRole = "SuperAdmin" | "AdminAssistant" | "Client";
export type PropertyRole =
  | "PropertyOwner"
  | "Manager"
  | "Reception"
  | "Accounting"
  | "Housekeeping"
  | "Custom";
export type PropertyMembershipStatus =
  | "Pending"
  | "Active"
  | "Suspended"
  | "Inactive";

export interface PropertyPermissionActions {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  export: boolean;
}

export type PropertyPermissionMatrix = Record<
  string,
  PropertyPermissionActions
>;

export interface AuthPropertyMembership {
  propertyId: number;
  propertyName: string;
  propertyRole: PropertyRole;
  membershipStatus: PropertyMembershipStatus;
  isActive: boolean;
  effectivePermissions: PropertyPermissionMatrix;
}

export interface AuthSessionUser {
  userId: number;
  firstName: string;
  lastName: string;
  guestId: number | null;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  linkedGuest?: AuthLinkedGuest | null;
  isActive: boolean;
}

export interface AuthLinkedGuest {
  firstName: string;
  lastName: string;
  mobile: string | null;
  email: string | null;
  nationalCode: string | null;
}

export interface AuthSession {
  user: AuthSessionUser;
  platformRole: PlatformRole;
  platformPermissions: string[];
  workspaces: AuthWorkspace[];
  propertyMemberships: AuthPropertyMembership[];
  defaultWorkspace: AuthWorkspace | null;
  defaultPropertyId: number | null;
}

export type WorkspaceRoutingSession = Pick<
  AuthSession,
  | "workspaces"
  | "propertyMemberships"
  | "defaultWorkspace"
  | "defaultPropertyId"
> & {
  user?: Pick<AuthSessionUser, "userId"> | null;
};

interface CurrentUserResponse extends Omit<AuthSessionUser, "isActive" | "linkedGuest"> {
  linkedGuest?: AuthLinkedGuest | null;
  platformRole: PlatformRole;
  platformPermissions?: string[];
  isActive: boolean;
  workspaces: AuthWorkspace[];
  propertyMemberships: AuthPropertyMembership[];
  defaultWorkspace: AuthWorkspace | null;
  defaultPropertyId: number | null;
}

export interface RefreshSessionOptions {
  redirectOnUnauthorized?: boolean;
}

export interface AuthSessionContextValue {
  loading: boolean;
  authenticated: boolean;
  user: AuthSessionUser | null;
  platformRole: PlatformRole | null;
  platformPermissions: string[];
  workspaces: AuthWorkspace[];
  propertyMemberships: AuthPropertyMembership[];
  defaultWorkspace: AuthWorkspace | null;
  defaultPropertyId: number | null;
  refreshSession: (
    options?: RefreshSessionOptions,
  ) => Promise<AuthSession | null>;
  clearSession: () => void;
  registerInlineSessionRecovery?: (handler: () => void) => () => void;
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

function toSession(response: CurrentUserResponse): AuthSession {
  return {
    user: {
      userId: response.userId,
      firstName: response.firstName,
      lastName: response.lastName,
      guestId: response.guestId,
      fullName: response.fullName,
      email: response.email,
      phoneNumber: response.phoneNumber,
      linkedGuest: response.linkedGuest ?? null,
      isActive: response.isActive,
    },
    platformRole: response.platformRole,
    platformPermissions: response.platformPermissions ?? [],
    workspaces: response.workspaces,
    propertyMemberships: response.propertyMemberships,
    defaultWorkspace: response.defaultWorkspace,
    defaultPropertyId: response.defaultPropertyId,
  };
}

export function resolveSessionDestination(
  session: WorkspaceRoutingSession,
  requestedWorkspace?: AuthWorkspace | null,
) {
  const requestedAuthorizedWorkspace =
    requestedWorkspace && session.workspaces.includes(requestedWorkspace)
      ? requestedWorkspace
      : null;
  const workspace =
    requestedAuthorizedWorkspace ??
    (session.workspaces.length === 1
      ? session.workspaces[0]
      : session.user
        ? getRememberedWorkspace(session.user.userId, session.workspaces)
        : null);

  if (!workspace) {
    return session.workspaces.length > 1 ? "/choose-workspace" : "/login";
  }

  if (workspace === "admin") return "/admin";

  if (workspace === "owner") {
    const activeMemberships = session.propertyMemberships.filter(
      (membership) =>
        membership.isActive && membership.membershipStatus === "Active",
    );
    const activePropertyIds = activeMemberships.map(
      (membership) => membership.propertyId,
    );
    const propertyId =
      getStoredOwnerPropertyId(activePropertyIds) ?? activePropertyIds[0] ?? null;

    return propertyId
      ? `/owner/properties/${propertyId}`
      : "/owner/select-property";
  }

  return "/account";
}

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const requestIdRef = useRef(0);
  const inlineRecoveryHandlers = useRef(new Set<() => void>());
  const registerInlineSessionRecovery = useCallback((handler: () => void) => {
    inlineRecoveryHandlers.current.add(handler);
    return () => { inlineRecoveryHandlers.current.delete(handler); };
  }, []);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    requestIdRef.current += 1;
    clearToken();
    setSession(null);
    setLoading(false);
  }, []);

  const refreshSession = useCallback(
    async (
      options: RefreshSessionOptions = {},
    ): Promise<AuthSession | null> => {
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setLoading(true);

      try {
        const response = await apiRequest<CurrentUserResponse>("/auth/me");
        const nextSession = toSession(response);
        getRememberedWorkspace(
          nextSession.user.userId,
          nextSession.workspaces,
        );
        getStoredOwnerPropertyId(
          nextSession.propertyMemberships
            .filter(
              (membership) =>
                membership.isActive && membership.membershipStatus === "Active",
            )
            .map((membership) => membership.propertyId),
        );

        if (requestId === requestIdRef.current) {
          synchronizeCalendarHistoryUser(nextSession.user.userId);
          setSession(nextSession);
          setLoading(false);
        }

        return nextSession;
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return null;
        }

        if (error instanceof ApiRequestError && error.status === 401) {
          if (!error.sessionRevoked) {
            clearSession();
            if (options.redirectOnUnauthorized) {
              toast.error(error.message);
              router.replace("/login");
            }
          }
          return null;
        }

        setLoading(false);
        throw error;
      }
    },
    [clearSession, router],
  );

  useEffect(
    () =>
      onSessionRevoked(({ message }) => {
        requestIdRef.current += 1;
        setSession(null);
        setLoading(false);
        toast.error(message);
        if (inlineRecoveryHandlers.current.size > 0) {
          for (const recover of inlineRecoveryHandlers.current) recover();
        } else {
          router.replace("/login");
        }
      }),
    [router],
  );
  useEffect(() => {
    if (!getToken()) {
      synchronizeCalendarHistoryUser(null);
      setSession(null);
      setLoading(false);
      return;
    }

    void refreshSession().catch(() => undefined);
  }, [refreshSession]);

  const value = useMemo<AuthSessionContextValue>(
    () => ({
      loading,
      authenticated: session !== null,
      user: session?.user ?? null,
      platformRole: session?.platformRole ?? null,
      platformPermissions: session?.platformPermissions ?? [],
      workspaces: session?.workspaces ?? [],
      propertyMemberships: session?.propertyMemberships ?? [],
      defaultWorkspace: session?.defaultWorkspace ?? null,
      defaultPropertyId: session?.defaultPropertyId ?? null,
      refreshSession,
      clearSession,
      registerInlineSessionRecovery,
    }),
    [clearSession, loading, refreshSession, registerInlineSessionRecovery, session],
  );

  return (
    <AuthSessionContext.Provider value={value}>
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useAuthSession() {
  const context = useContext(AuthSessionContext);
  if (!context) {
    throw new Error("useAuthSession must be used within AuthSessionProvider.");
  }

  return context;
}

