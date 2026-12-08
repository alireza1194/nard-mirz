export function sqliteAdapter(db) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => db.prepare(sql).get(...values) || null,
            run: async () => ({
              meta: { changes: Number(db.prepare(sql).run(...values).changes) },
            }),
          };
        },
      };
    },
  };
}
