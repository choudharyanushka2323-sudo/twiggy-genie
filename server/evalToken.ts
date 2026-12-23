import { createUser } from './users.ts';
/** POST /api/eval/token: a fresh credential-less user for automated tests. */
export const createEvalUser = (db: any, p: any) => createUser(db, p);
