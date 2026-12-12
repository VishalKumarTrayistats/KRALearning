declare module 'cors' {
  import type { RequestHandler } from 'express';

  interface CorsOptions {
    origin?:
      | boolean
      | string
      | RegExp
      | Array<string | RegExp>
      | ((
          requestOrigin: string | undefined,
          callback: (err: Error | null, allow?: boolean) => void,
        ) => void);
    credentials?: boolean;
    methods?: string | string[];
    allowedHeaders?: string | string[];
  }

  export default function cors(options?: CorsOptions): RequestHandler;
}
