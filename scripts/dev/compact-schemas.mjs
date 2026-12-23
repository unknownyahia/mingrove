import YAML from "yaml"; import fs from "fs";
const doc = YAML.parse(fs.readFileSync("design/api/openapi.yaml", "utf8"));
const S = doc.components.schemas;
function t(s, depth = 0) {
  if (!s) return "?";
  if (s.$ref) return s.$ref.split("/").pop();
  if (s.oneOf) return s.oneOf.map(x => t(x, depth)).join("|");
  if (s.anyOf) return s.anyOf.map(x => t(x, depth)).join("|");
  if (s.allOf) return s.allOf.map(x => t(x, depth)).join("&");
  if (s.enum) return s.enum.map(v => JSON.stringify(v)).join("|");
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (Array.isArray(s.type)) return s.type.join("|");
  if (s.type === "array") return `${t(s.items, depth)}[]${s.maxItems ? `<=${s.maxItems}` : ""}`;
  if (s.type === "object") {
    if (!s.properties) return s.additionalProperties ? `map<${t(s.additionalProperties)}>` : "object";
    const req = new Set(s.required || []);
    return "{" + Object.entries(s.properties).map(([k, v]) => `${k}${req.has(k) ? "" : "?"}:${t(v, depth + 1)}`).join(", ") + "}";
  }
  let x = s.type || "any";
  const c = [];
  if (s.minLength !== undefined) c.push(`min${s.minLength}`);
  if (s.maxLength !== undefined) c.push(`max${s.maxLength}`);
  if (s.minimum !== undefined) c.push(`>=${s.minimum}`);
  if (s.maximum !== undefined) c.push(`<=${s.maximum}`);
  if (s.format) c.push(s.format);
  if (s.pattern) c.push(`/${s.pattern}/`);
  return c.length ? `${x}(${c.join(",")})` : x;
}
for (const [k, v] of Object.entries(S)) console.log(`${k} = ${t(v)}${v.description ? `  // ${v.description}` : ""}`);
