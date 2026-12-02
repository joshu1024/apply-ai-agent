import { Request } from "express";

export type AuthRequest<P = Record<string, string>> = Request<P> &{
  user?: {
    id: string;
    email: string;
    role: string;
  };
}

export interface JwtPayload {
  id: string;
  email: string;
  role: string;
}


