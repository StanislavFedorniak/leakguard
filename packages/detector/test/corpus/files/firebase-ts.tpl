import { initializeApp } from 'firebase/app';

export const app = initializeApp({
  apiKey: '<<secret:google-api-key:medium>>',
  authDomain: 'shop-mobile.firebaseapp.com',
  projectId: 'shop-mobile',
  appId: '1:123456789012:web:<<value:hex32>>',
});
