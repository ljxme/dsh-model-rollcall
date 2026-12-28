import { sanitizeDetail } from "./probe.js";
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
function admittedRow(id, extra) {
  const row = { id };
  const name = extra?.name;
  if (typeof name !== "string") return row;
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 160 || trimmed === id || hasControlCharacters(trimmed)) return row;
  row.name = trimmed;
  return row;
}
function getPath(root, path) {
  let current = root;
  for (const key of path) {
    if (current === null || typeof current !== "object" || Array.isArray(current)) return void 0;
    if (!Object.hasOwn(current, key)) return void 0;
    current = current[key];
  }
  return current;
}
function directoryEntry(entry) {
  if (entry === null || typeof entry !== "object") return void 0;
  const candidate = entry;
  if (typeof candidate.provider !== "string" || candidate.provider.length === 0) return void 0;
  if (typeof candidate.settingsNs !== "string" || candidate.settingsNs.length === 0) return void 0;
  if (!Array.isArray(candidate.settingsPath) || !candidate.settingsPath.every((part) => typeof part === "string"))
    return void 0;
  return candidate;
}
function projectEditableProvider(entry, descriptors) {
  const descriptor = descriptors.find(
    (candidate) => candidate !== null && typeof candidate === "object" && candidate.ns === entry.settingsNs
  );
  if (descriptor === void 0) return void 0;
  const settingsPath = [...entry.settingsPath];
  const modelsPath = [...settingsPath, "models"];
  if (!Array.isArray(getPath(descriptor.value, modelsPath))) return void 0;
  return { entry, descriptor, settingsPath, modelsPath };
}
function locateEditableProvider(providerId, llm, settings) {
  if (typeof llm.listConfigurableProviders !== "function") return void 0;
  const listed = llm.listConfigurableProviders();
  if (!Array.isArray(listed)) return void 0;
  const address = directoryEntry(
    listed.find((candidate) => candidate !== null && typeof candidate === "object" && candidate.provider === providerId)
  );
  if (address === void 0) return void 0;
  const descriptors = settings.describe({ redactSecrets: true });
  if (!Array.isArray(descriptors)) return void 0;
  return projectEditableProvider(address, descriptors);
}
function editableProviderNamespaces(llm, settings) {
  if (settings === void 0 || llm === null || typeof llm !== "object" || typeof llm.listConfigurableProviders !== "function")
    return /* @__PURE__ */ new Map();
  try {
    const listed = llm.listConfigurableProviders();
    if (!Array.isArray(listed)) return /* @__PURE__ */ new Map();
    const descriptors = settings.describe({ redactSecrets: true });
    if (!Array.isArray(descriptors)) return /* @__PURE__ */ new Map();
    const namespaces = /* @__PURE__ */ new Map();
    for (const entry of listed) {
      const address = directoryEntry(entry);
      if (address !== void 0 && projectEditableProvider(address, descriptors) !== void 0)
        namespaces.set(address.provider, address.settingsNs);
    }
    return namespaces;
  } catch {
    return /* @__PURE__ */ new Map();
  }
}
function editableProviderIds(llm, settings) {
  return new Set(editableProviderNamespaces(llm, settings).keys());
}
async function planModelListSave({
  llm,
  settings,
  providerId,
  modelIds,
  admitMissing
}) {
  if (settings === void 0)
    return {
      ok: false,
      code: "SETTINGS_UNAVAILABLE",
      message: "The DSH settings service is unavailable in this profile."
    };
  let target;
  try {
    target = locateEditableProvider(providerId, llm, settings);
  } catch {
    return { ok: false, code: "SETTINGS_UNAVAILABLE", message: "The DSH settings service could not be read." };
  }
  if (target === void 0)
    return {
      ok: false,
      code: "MODEL_LIST_UNSUPPORTED",
      message: "This provider does not expose an editable model list through DSH settings."
    };
  let catalog;
  try {
    catalog = await llm.listModels(providerId);
  } catch {
    return { ok: false, code: "CATALOG_UNAVAILABLE", message: "The current model catalog could not be read." };
  }
  const catalogIds = [];
  const known = /* @__PURE__ */ new Set();
  for (const model of catalog) {
    if (model !== null && typeof model === "object" && typeof model.id === "string" && model.id.length > 0 && !known.has(model.id)) {
      known.add(model.id);
      catalogIds.push(model.id);
    }
  }
  const selected = new Set(modelIds);
  if (selected.size === 0)
    return {
      ok: false,
      code: "EMPTY_SELECTION",
      message: "DSH cannot save an empty model list for this provider; check at least one model."
    };
  const missing = [];
  for (const id of selected) {
    if (!known.has(id)) missing.push(id);
  }
  const admitted = /* @__PURE__ */ new Map();
  if (missing.length > 0) {
    if (admitMissing === void 0)
      return {
        ok: false,
        code: "MODEL_NOT_AVAILABLE",
        message: "A selected model is not in the current catalog for this provider."
      };
    let admittedResult;
    try {
      admittedResult = await admitMissing(missing);
    } catch {
      return {
        ok: false,
        code: "MODEL_NOT_AVAILABLE",
        message: "A selected model could not be confirmed with the provider catalog."
      };
    }
    if (!admittedResult.ok) return admittedResult;
    for (const model of admittedResult.models) {
      if (typeof model.id === "string" && model.id.length > 0 && !admitted.has(model.id)) admitted.set(model.id, model);
    }
    for (const id of missing) {
      if (!admitted.has(id))
        return {
          ok: false,
          code: "MODEL_NOT_AVAILABLE",
          message: "A selected model is not in the current catalog for this provider."
        };
    }
  }
  const ordered = [...catalogIds.filter((id) => selected.has(id)), ...missing.filter((id) => admitted.has(id))];
  const rawModels = getPath(target.descriptor.value, target.modelsPath);
  const existing = /* @__PURE__ */ new Map();
  for (const row of rawModels) {
    if (isRecord(row) && typeof row.id === "string" && row.id.length > 0 && !existing.has(row.id))
      existing.set(row.id, row);
  }
  const profile = getPath(target.descriptor.value, target.settingsPath);
  const rawOverrides = isRecord(profile) && isRecord(profile.modelOverrides) ? profile.modelOverrides : {};
  const rows = ordered.map((id) => {
    const previous2 = existing.get(id);
    if (previous2 !== void 0) return structuredClone(previous2);
    const override = rawOverrides[id];
    if (isRecord(override)) return { ...structuredClone(override), id };
    return admittedRow(id, admitted.get(id));
  });
  const previous = {
    models: structuredClone(rawModels),
    ...Object.keys(rawOverrides).length > 0 ? { modelOverrides: structuredClone(rawOverrides) } : {}
  };
  const operations = [{ op: "set", path: target.modelsPath, value: rows }];
  if (Object.keys(rawOverrides).length > 0)
    operations.push({ op: "unset", path: [...target.settingsPath, "modelOverrides"] });
  return {
    ok: true,
    namespace: target.entry.settingsNs,
    revision: target.descriptor.revision,
    operations,
    modelIds: ordered,
    previous
  };
}
async function saveProviderModels(input) {
  const settings = input.settings;
  if (settings === void 0) {
    return {
      ok: false,
      code: "SETTINGS_UNAVAILABLE",
      message: "The DSH settings service is unavailable in this profile."
    };
  }
  const plan = await planModelListSave(input);
  if (!plan.ok) return plan;
  try {
    await settings.mutate(plan.namespace, plan.operations, plan.revision);
  } catch (error) {
    const failure = error ?? {};
    if (failure.code === "SETTINGS_CONFLICT" || failure.name === "SettingsConflictError") {
      return {
        ok: false,
        code: "SETTINGS_CONFLICT",
        message: "The provider settings changed after they were read. Refresh the catalog and try again."
      };
    }
    const detail = sanitizeDetail(typeof failure.message === "string" ? failure.message : String(error), 400);
    return { ok: false, code: "SAVE_REJECTED", message: detail || "DSH refused the model list update." };
  }
  return {
    ok: true,
    provider: input.providerId,
    namespace: plan.namespace,
    models: plan.modelIds,
    count: plan.modelIds.length,
    ...input.includePrevious === true ? { previous: plan.previous } : {}
  };
}
async function restoreProviderModels({
  llm,
  settings,
  providerId,
  snapshot
}) {
  if (settings === void 0) {
    return {
      ok: false,
      code: "SETTINGS_UNAVAILABLE",
      message: "The DSH settings service is unavailable in this profile."
    };
  }
  let target;
  try {
    target = locateEditableProvider(providerId, llm, settings);
  } catch {
    return { ok: false, code: "SETTINGS_UNAVAILABLE", message: "The DSH settings service could not be read." };
  }
  if (target === void 0) {
    return {
      ok: false,
      code: "MODEL_LIST_UNSUPPORTED",
      message: "This provider does not expose an editable model list through DSH settings."
    };
  }
  const models = structuredClone(snapshot.models);
  const operations = [{ op: "set", path: target.modelsPath, value: models }];
  if (snapshot.modelOverrides !== void 0) {
    operations.push({
      op: "set",
      path: [...target.settingsPath, "modelOverrides"],
      value: structuredClone(snapshot.modelOverrides)
    });
  }
  try {
    await settings.mutate(target.entry.settingsNs, operations, target.descriptor.revision);
  } catch (error) {
    const failure = error ?? {};
    if (failure.code === "SETTINGS_CONFLICT" || failure.name === "SettingsConflictError") {
      return {
        ok: false,
        code: "SETTINGS_CONFLICT",
        message: "The provider settings changed after they were read. Refresh the catalog and try again."
      };
    }
    const detail = sanitizeDetail(typeof failure.message === "string" ? failure.message : String(error), 400);
    return { ok: false, code: "SAVE_REJECTED", message: detail || "DSH refused the model list update." };
  }
  const ids = [];
  const seen = /* @__PURE__ */ new Set();
  for (const row of models) {
    if (isRecord(row) && typeof row.id === "string" && row.id.length > 0 && !seen.has(row.id)) {
      seen.add(row.id);
      ids.push(row.id);
    }
  }
  return { ok: true, provider: providerId, namespace: target.entry.settingsNs, models: ids, count: ids.length };
}
export {
  editableProviderIds,
  editableProviderNamespaces,
  locateEditableProvider,
  planModelListSave,
  restoreProviderModels,
  saveProviderModels
};
