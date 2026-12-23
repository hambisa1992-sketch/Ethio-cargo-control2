import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

if (!getApps().length) {
  // Revocation checks need a service account outside Google Cloud.
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
  initializeApp({
    projectId: firebaseConfig.projectId,
    ...(serviceAccount ? { credential: cert(JSON.parse(serviceAccount)) } : {}),
  });
}

export const adminAuth = getAuth();
