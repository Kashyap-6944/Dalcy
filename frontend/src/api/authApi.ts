import axios from "axios";
import { deploymentClient } from "@/api/deploymentApi";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  createdAt: string;
};

export type AuthResponse = {
  success: true;
  user: AuthUser;
  token?: string;
};

export async function signupUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthUser> {
  const { data } = await deploymentClient.post<AuthResponse>(
    "/auth/signup",
    input,
  );
  return data.user;
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const { data } = await deploymentClient.post<AuthResponse>(
    "/auth/login",
    input,
  );
  return data.user;
}

export async function logoutUser(): Promise<void> {
  await deploymentClient.post("/auth/logout");
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const { data } = await deploymentClient.get<{
      success: true;
      user: AuthUser;
    }>("/auth/me");
    return data.user;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      return null;
    }
    throw error;
  }
}
