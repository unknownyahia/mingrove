// Developer aid: prints each OpenAPI operation's parameters, body and responses compactly.
import YAML from "yaml"; import fs from "fs";
const doc = YAML.parse(fs.readFileSync("design/api/openapi.yaml", "utf8"));
const P = doc.components.parameters || {};
const R = doc.components.responses || {};
function t(s) {
  if (!s) return "?";
  if (s.$ref) return s.$ref.split("/").pop();
  if (s.oneOf) return s.oneOf.map(t).join("|");
  if (s.anyOf) return s.anyOf.map(t).join("|");
  if (s.allOf) return s.allOf.map(t).join("&");
  if (s.enum) return s.enum.map(v => JSON.stringify(v)).join("|");
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (Array.isArray(s.type)) return s.type.join("|");
  if (s.type === "array") return `${t(s.items)}[]${s.maxItems ? `<=${s.maxItems}` : ""}${s.minItems ? `>=${s.minItems}` : ""}`;
  if (s.type === "object") {
    if (!s.properties) return s.additionalProperties ? `map<${t(s.additionalProperties)}>` : "object";
    const req = new Set(s.required || []);
    return "{" + Object.entries(s.properties).map(([k, v]) => `${k}${req.has(k) ? "" : "?"}:${t(v)}`).join(", ") + "}";
  }
  const c = [];
  if (s.minLength !== undefined) c.push(`min${s.minLength}`);
  if (s.maxLength !== undefined) c.push(`max${s.maxLength}`);
  if (s.minimum !== undefined) c.push(`>=${s.minimum}`);
  if (s.maximum !== undefined) c.push(`<=${s.maximum}`);
  if (s.format) c.push(s.format);
  if (s.pattern) c.push(`/${s.pattern}/`);
  if (s.default !== undefined) c.push(`=${JSON.stringify(s.default)}`);
  return c.length ? `${s.type || "any"}(${c.join(",")})` : (s.type || "any");
}
const filter = process.argv[2] ? new RegExp(process.argv[2]) : null;
for (const [path, item] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!op.operationId) continue;
    if (filter && !filter.test(op.operationId) && !filter.test(path)) continue;
    const params = [...(item.parameters || []), ...(op.parameters || [])].map(p => p.$ref ? P[p.$ref.split("/").pop()] : p)
      .filter(p => p.in !== "header" || p.name !== "X-CSRF-Token")
      .map(p => `${p.in}:${p.name}${p.required ? "" : "?"}=${t(p.schema)}`);
    const body = op.requestBody?.content ? Object.entries(op.requestBody.content).map(([ct, c]) => `${ct} ${t(c.schema)}`).join(" ; ") : "";
    const responses = Object.entries(op.responses || {}).filter(([code]) => /^2|^3/.test(code)).map(([code, r]) => {
      const rr = r.$ref ? R[r.$ref.split("/").pop()] : r;
      const content = rr.content ? Object.entries(rr.content).map(([ct, c]) => `${ct === "application/json" ? "" : ct + " "}${t(c.schema)}`).join(" ; ") : "";
      return `${code} ${content}`;
    });
    console.log(`${op.operationId} ${method.toUpperCase()} ${path}\n  params: ${params.join(" ") || "-"}\n  body: ${body || "-"}\n  ok: ${responses.join(" || ")}${op.description ? `\n  note: ${op.description.replace(/\s+/g, " ").slice(0, 400)}` : ""}`);
  }
}
