import { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';
import { ensureBootstrapData } from '../db/seed.ts';

export interface AuthenticatedActor {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleCode: string;
  scopeLevel: string;
  permissions: string[];
  assignedRegionId: number | null;
  assignedZoneId: number | null;
  assignedWoredaId: number | null;
  assignedStationId: number | null;
  institutionName: string | null;
  status: string;
}

export interface AuthRequest extends Request {
  actor?: AuthenticatedActor;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await ensureBootstrapData();

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required: missing Bearer token.' });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length < 20) {
      return res.status(401).json({ error: 'Unauthorized: malformed authentication token.' });
    }

    // Verify signature, expiration, audience, and revocation status against Firebase Auth
    const decoded = await adminAuth.verifyIdToken(token, true);
    const email = (decoded.email || `${decoded.uid}@authenticated.local`).toLowerCase();
    const displayName = decoded.name || email.split('@')[0];

    const [existingUser] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);

    let dbUser = existingUser;
    if (!dbUser) {
      // Least-privilege provisioning: every new account always starts as CARGO_OWNER.
      // Initial Federal Super Admin requires explicit atomic one-time bootstrap (/api/admin/bootstrap).
      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          fullName: displayName,
          roleCode: 'CARGO_OWNER',
          institutionName: null,
          status: 'ACTIVE',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, updatedAt: new Date() },
        })
        .returning();

      dbUser = inserted[0];
    }

    if (dbUser.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is suspended. Contact your administrator.' });
    }

    const [roleRecord] = await db.select().from(roles).where(eq(roles.code, dbUser.roleCode)).limit(1);

    req.actor = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      phone: dbUser.phone,
      roleCode: dbUser.roleCode,
      scopeLevel: roleRecord?.scopeLevel ?? 'EXTERNAL',
      permissions: roleRecord?.permissions ?? ['VIEW'],
      assignedRegionId: dbUser.assignedRegionId,
      assignedZoneId: dbUser.assignedZoneId,
      assignedWoredaId: dbUser.assignedWoredaId,
      assignedStationId: dbUser.assignedStationId,
      institutionName: dbUser.institutionName,
      status: dbUser.status,
    };

    next();
  } catch (err) {
    console.error('Authentication error:', err instanceof Error ? err.message : 'Token verification failed');
    return res.status(401).json({ error: 'Unauthorized: invalid, revoked, or expired session token.' });
  }
};

export function requirePermissions(...needed: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const actor = req.actor;
    if (!actor) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const hasAll = needed.every((p) => actor.permissions.includes(p));
    if (!hasAll) {
      return res.status(403).json({
        error: `Forbidden: role ${actor.roleCode} lacks required permission (${needed.join(', ')}).`,
      });
    }
    next();
  };
}

export function requireRoles(...allowedRoles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const actor = req.actor;
    if (!actor) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(actor.roleCode)) {
      return res.status(403).json({
        error: `Forbidden: role ${actor.roleCode} is not authorized for this operation.`,
      });
    }
    next();
  };
}
