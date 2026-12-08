import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

export function load(file, modules) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => modules[name] ?? {}, setTimeout });
  return exports;
}
export function socialTables(tables) {
  const queries = [], failures = new Map();
  const db = { auth: { getSession: async () => ({ data: { session: { user: { id: "owner" } } }, error: null }) }, from(table) {
    let rows = [...(tables[table] ?? [])], start = 0, end = Infinity;
    const orders = [], state = { table, filters: [] }; queries.push(state);
    const q = {
      select: () => q,
      eq(key, value) { state.filters.push(["eq", key, value]); rows = rows.filter((row) => row[key] === value); return q; },
      neq(key, value) { state.filters.push(["neq", key, value]); rows = rows.filter((row) => row[key] !== value); return q; },
      lte(key, value) { state.filters.push(["lte", key, value]); rows = rows.filter((row) => row[key] <= value); return q; },
      in(key, values) { rows = rows.filter((row) => values.includes(row[key])); return q; },
      order(key, { ascending = true } = {}) { orders.push([key, ascending]); return q; },
      range(a, b) { start = a; end = b; state.range = [a, b]; return q; },
      limit(n) { end = n - 1; return q; }, abortSignal: () => q,
      then(resolve, reject) {
        rows.sort((a, b) => { for (const [key, asc] of orders) { const d = String(a[key]).localeCompare(String(b[key])); if (d) return asc ? d : -d; } return 0; });
        return Promise.resolve({ data: rows.slice(start, end + 1), error: failures.get(table) ?? null }).then(resolve, reject);
      },
    };
    return q;
  } };
  return { db, queries, failures };
}
