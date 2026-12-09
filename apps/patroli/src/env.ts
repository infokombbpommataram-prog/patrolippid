export interface Env {
  SNAPSHOT: KVNamespace;
  STATE: KVNamespace;
  GOOGLE_SERVICE_ACCOUNT_JSON: string;
  SHEET_ID: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  PUBLIC_BASE_URL?: string;
  PATROLI_BASE_URL?: string;
  PATROL_BATCH_SIZE?: string;
  ENVIRONMENT?: string;
  DEV_AUTH_EMAIL?: string;
}

export interface AppVariables {
  user: {
    email: string;
    role: 'admin' | 'operator' | 'pic' | 'viewer';
    exp: number;
    nama?: string;
  };
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
