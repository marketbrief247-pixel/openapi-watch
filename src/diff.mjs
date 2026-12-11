const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);

/**
 * Resolve local JSON pointer refs (#/components/schemas/...) safely with cycle protection.
 */
function resolveSchema(schema, rootSpec, visited = new Set()) {
  if (!schema || typeof schema !== "object") return schema;
  if (!schema.$ref || typeof schema.$ref !== "string") return schema;
  if (!schema.$ref.startsWith("#/")) return schema;
  if (visited.has(schema.$ref)) return schema;

  visited.add(schema.$ref);
  const parts = schema.$ref
    .slice(2)
    .split("/")
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  let cur = rootSpec;
  for (const part of parts) {
    if (!cur || typeof cur !== "object" || !(part in cur)) {
      return schema;
    }
    cur = cur[part];
  }
  return resolveSchema(cur, rootSpec, visited);
}

function getOperations(spec) {
  const ops = new Map();
  const paths = spec && typeof spec.paths === "object" ? spec.paths : {};
  for (const [pathKey, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    const pathParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    for (const [method, op] of Object.entries(pathItem)) {
      const m = method.toLowerCase();
      if (!HTTP_METHODS.has(m) || !op || typeof op !== "object") continue;
      const mergedParams = new Map();
      for (const p of [...pathParams, ...(Array.isArray(op.parameters) ? op.parameters : [])]) {
        const resolved = resolveSchema(p, spec);
        if (resolved && resolved.name && resolved.in) {
          mergedParams.set(`${resolved.in}:${resolved.name}`, resolved);
        }
      }
      ops.set(`${m.toUpperCase()} ${pathKey}`, {
        method: m.toUpperCase(),
        path: pathKey,
        op,
        params: mergedParams
      });
    }
  }
  return ops;
}

function extractRequestBodySchema(op, spec) {
  if (op.requestBody) {
    const rb = resolveSchema(op.requestBody, spec);
    const content = rb && rb.content ? rb.content : {};
    const jsonLike = content["application/json"] || Object.values(content)[0];
    if (jsonLike && jsonLike.schema) {
      return resolveSchema(jsonLike.schema, spec);
    }
  }
  if (Array.isArray(op.parameters)) {
    const bodyParam = op.parameters.map((p) => resolveSchema(p, spec)).find((p) => p && p.in === "body" && p.schema);
    if (bodyParam) return resolveSchema(bodyParam.schema, spec);
  }
  return null;
}

function extractSuccessResponseSchema(op, spec) {
  const responses = op.responses && typeof op.responses === "object" ? op.responses : {};
  const codes = Object.keys(responses).filter((c) => c.startsWith("2"));
  const result = new Map();
  for (const code of codes) {
    const resp = resolveSchema(responses[code], spec);
    if (!resp) continue;
    if (resp.content && typeof resp.content === "object") {
      const jsonLike = resp.content["application/json"] || Object.values(resp.content)[0];
      result.set(code, jsonLike && jsonLike.schema ? resolveSchema(jsonLike.schema, spec) : null);
    } else if (resp.schema) {
      result.set(code, resolveSchema(resp.schema, spec));
    } else {
      result.set(code, null);
    }
  }
  return result;
}

function normalizeSchemaType(type) {
  if (Array.isArray(type)) {
    return [...new Set(type.map((t) => String(t)))].sort().join(",");
  }
  return type ? String(type) : "";
}

function diffSchemaObject(prevSchema, nextSchema, prevRoot, nextRoot, location, changes, mode) {
  const a = resolveSchema(prevSchema, prevRoot);
  const b = resolveSchema(nextSchema, nextRoot);
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return;

  const prevType = normalizeSchemaType(a.type);
  const nextType = normalizeSchemaType(b.type);
  if (prevType && nextType && prevType !== nextType) {
    changes.push({
      severity: "BREAKING",
      kind: "SCHEMA_TYPE_CHANGED",
      location,
      detail: `Type changed from '${prevType}' to '${nextType}'.`
    });
    return;
  }

  if (Array.isArray(a.enum) && Array.isArray(b.enum)) {
    const nextSet = new Set(b.enum.map((v) => JSON.stringify(v)));
    const removedValues = a.enum.filter((v) => !nextSet.has(JSON.stringify(v)));
    if (removedValues.length > 0) {
      changes.push({
        severity: "BREAKING",
        kind: "ENUM_NARROWED",
        location,
        detail: `Enum value(s) removed: ${removedValues.join(", ")}.`
      });
    }
  }

  const prevProps = a.properties && typeof a.properties === "object" ? a.properties : {};
  const nextProps = b.properties && typeof b.properties === "object" ? b.properties : {};
  const prevReq = new Set(Array.isArray(a.required) ? a.required : []);
  const nextReq = new Set(Array.isArray(b.required) ? b.required : []);

  for (const propName of Object.keys(prevProps)) {
    if (!(propName in nextProps)) {
      changes.push({
        severity: "BREAKING",
        kind: mode === "request" ? "REQUEST_PROPERTY_REMOVED" : "RESPONSE_PROPERTY_REMOVED",
        location: `${location}.${propName}`,
        detail: `Property '${propName}' was removed from ${mode} schema.`
      });
    } else {
      diffSchemaObject(
        prevProps[propName],
        nextProps[propName],
        prevRoot,
        nextRoot,
        `${location}.${propName}`,
        changes,
        mode
      );
    }
  }

  for (const propName of Object.keys(nextProps)) {
    if (!(propName in prevProps)) {
      const isReq = nextReq.has(propName);
      if (mode === "request" && isReq) {
        changes.push({
          severity: "BREAKING",
          kind: "NEW_REQUIRED_REQUEST_PROPERTY",
          location: `${location}.${propName}`,
          detail: `New required request property '${propName}' added.`
        });
      } else {
        changes.push({
          severity: "NON_BREAKING",
          kind: mode === "request" ? "OPTIONAL_REQUEST_PROPERTY_ADDED" : "RESPONSE_PROPERTY_ADDED",
          location: `${location}.${propName}`,
          detail: `Optional/new ${mode} property '${propName}' added.`
        });
      }
    } else if (mode === "request" && !prevReq.has(propName) && nextReq.has(propName)) {
      changes.push({
        severity: "BREAKING",
        kind: "REQUEST_PROPERTY_MADE_REQUIRED",
        location: `${location}.${propName}`,
        detail: `Existing request property '${propName}' became required.`
      });
    }
  }
}

/**
 * Compare two parsed OpenAPI/Swagger documents and return categorized breaking and non-breaking changes.
 */
export function diffOpenApiSpecs(prevSpec, nextSpec) {
  const prevOps = getOperations(prevSpec);
  const nextOps = getOperations(nextSpec);
  const changes = [];

  for (const [opKey] of prevOps.entries()) {
    if (!nextOps.has(opKey)) {
      changes.push({
        severity: "BREAKING",
        kind: "OPERATION_REMOVED",
        location: opKey,
        detail: `Endpoint operation '${opKey}' was removed.`
      });
    }
  }

  for (const [opKey, nextEntry] of nextOps.entries()) {
    const prevEntry = prevOps.get(opKey);
    if (!prevEntry) {
      changes.push({
        severity: "NON_BREAKING",
        kind: "OPERATION_ADDED",
        location: opKey,
        detail: `New endpoint operation '${opKey}' added.`
      });
      continue;
    }

    for (const [paramKey, prevParam] of prevEntry.params.entries()) {
      const nextParam = nextEntry.params.get(paramKey);
      if (!nextParam) {
        changes.push({
          severity: "BREAKING",
          kind: "PARAMETER_REMOVED",
          location: `${opKey} (${paramKey})`,
          detail: `Parameter '${prevParam.name}' (${prevParam.in}) was removed.`
        });
      } else if (!prevParam.required && nextParam.required) {
        changes.push({
          severity: "BREAKING",
          kind: "PARAMETER_MADE_REQUIRED",
          location: `${opKey} (${paramKey})`,
          detail: `Parameter '${nextParam.name}' (${nextParam.in}) became required.`
        });
      }
    }

    for (const [paramKey, nextParam] of nextEntry.params.entries()) {
      if (!prevEntry.params.has(paramKey)) {
        changes.push({
          severity: nextParam.required ? "BREAKING" : "NON_BREAKING",
          kind: nextParam.required ? "NEW_REQUIRED_PARAMETER" : "OPTIONAL_PARAMETER_ADDED",
          location: `${opKey} (${paramKey})`,
          detail: `${nextParam.required ? "Required" : "Optional"} parameter '${nextParam.name}' (${nextParam.in}) added.`
        });
      }
    }

    const prevReqBody = extractRequestBodySchema(prevEntry.op, prevSpec);
    const nextReqBody = extractRequestBodySchema(nextEntry.op, nextSpec);
    if (prevReqBody && nextReqBody) {
      diffSchemaObject(prevReqBody, nextReqBody, prevSpec, nextSpec, `${opKey} requestBody`, changes, "request");
    }

    const prevResps = extractSuccessResponseSchema(prevEntry.op, prevSpec);
    const nextResps = extractSuccessResponseSchema(nextEntry.op, nextSpec);
    for (const [code, prevRespSchema] of prevResps.entries()) {
      if (!nextResps.has(code)) {
        changes.push({
          severity: "BREAKING",
          kind: "SUCCESS_RESPONSE_REMOVED",
          location: `${opKey} response:${code}`,
          detail: `Success response '${code}' was removed.`
        });
      } else if (prevRespSchema && nextResps.get(code)) {
        diffSchemaObject(
          prevRespSchema,
          nextResps.get(code),
          prevSpec,
          nextSpec,
          `${opKey} response:${code}`,
          changes,
          "response"
        );
      }
    }
  }

  const breaking = changes.filter((c) => c.severity === "BREAKING");
  const nonBreaking = changes.filter((c) => c.severity === "NON_BREAKING");

  return {
    prevVersion: prevSpec?.info?.version || "unknown",
    nextVersion: nextSpec?.info?.version || "unknown",
    breakingCount: breaking.length,
    nonBreakingCount: nonBreaking.length,
    breaking,
    nonBreaking,
    changes
  };
}
