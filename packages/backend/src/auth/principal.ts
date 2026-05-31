export type PrincipalType = 'freelancer' | 'client';

export interface Principal {
  type: PrincipalType;
  id: string;
}

declare module 'express' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface Request {
    principal?: Principal;
  }
}
