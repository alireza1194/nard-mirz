export function api(
  request: Request,
  env: {
    DB: {
      prepare(sql: string): {
        bind(...values: (string | number)[]): {
          first(): Promise<{ state: string; version: number } | null>;
          run(): Promise<{ meta: { changes: number } }>;
        };
      };
    };
  },
): Promise<Response>;
