export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
  status: "active";
};

export type AuthResponse = {
  success: true;
  user: AuthUser;
  token?: string;
};

export type CurrentUserResponse = {
  success: true;
  user: AuthUser;
};
