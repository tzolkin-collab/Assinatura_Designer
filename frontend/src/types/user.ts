export type UserConnection = {
  asana: boolean;
  drive: boolean;
};

export type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  connections?: UserConnection;
};

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'DESIGNER';
}

export interface InviteInfo {
  email: string;
  role: string;
  brand: {
    name: string;
    slug: string;
  };
  expiresAt: string;
}
