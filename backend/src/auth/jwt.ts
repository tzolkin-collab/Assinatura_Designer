import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export interface AuthJwtPayload {
  userId: string;
  role: string;
}

export function signAuthToken(payload: AuthJwtPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '7d' });
}

export function verifyAuthToken(token: string): AuthJwtPayload {
  return jwt.verify(token, config.jwtSecret) as AuthJwtPayload;
}
