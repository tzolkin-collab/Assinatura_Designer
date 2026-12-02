export type BrandRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';

export type BrandKind = 'BASE' | 'INTERNAL' | 'PARTNERSHIP';

export interface BrandMemberSummary {
  role: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

export type Brand = {
  id: string;
  slug: string;
  name?: string;
  color?: string | null;
  kind?: BrandKind;
  parentBrandId?: string | null;
  myRole?: BrandRole;
  members?: BrandMemberSummary[];
} & Record<string, unknown>;

export interface BrandDiscovery {
  id: string;
  slug: string;
  name: string;
  color: string | null;
  pendingRequest: boolean;
  user?: {
    name: string;
    email: string;
  };
  _count: {
    posts: number;
  };
}

export type BrandConfig = Record<string, unknown>;

export interface BrandMember {
  id: string;
  role: string;
  userId: string;
  user: {
    name: string;
    email: string;
  };
}

export interface BrandInviteResponse {
  member: BrandMember | null;
  invite: {
    email: string;
    role: string;
    url: string;
    expiresAt: string;
  } | null;
}
