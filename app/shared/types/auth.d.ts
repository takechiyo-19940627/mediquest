declare module '#auth-utils' {
  interface User {
    id: number;
    role: 'admin' | 'learner';
    loginId: string;
  }
  interface SecureSessionData {
    token?: string;
  }
}
export {};
