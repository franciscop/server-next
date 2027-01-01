import { UploadedFile } from "../body/upload";
import type { Context } from "../types";

// An upload is sent as a file, but returned as its JSON description
const FILE = { type: "string", format: "binary" };
const FILE_INFO = {
  type: "object",
  properties: {
    name: { type: "string" },
    path: { type: "string" },
    type: { type: "string" },
    size: { type: "number" },
  },
  required: ["name", "path", "type", "size"],
};

const getConfig = (options: any = {}): any => {
  const config = { ...options };
  if (config.tags) {
    if (typeof config.tags === "string") {
      config.tags = config.tags.split(/\s*,\s*/g);
    }
    if (!Array.isArray(config.tags)) {
      throw new Error("invalid tags");
    }
    config.tags = config.tags.map((t: string) => t.trim());
  }
  return config;
};

// A JSON Schema draft marker doesn't belong inside an OpenAPI document
const clean = (schema: any) => {
  const { $schema: _, ...rest } = schema;
  return rest;
};

// Any Standard Schema becomes JSON Schema through its own vendor: arktype
// exposes it on the instance, zod and valibot on their modules, imported
// dynamically so the framework stays dependency-free and reuses the library
// the app built the schema with. Valibot needs its `@valibot/to-json-schema`
// companion installed. Anything else (or a schema the vendor can't express)
// is simply omitted from the spec rather than guessed at.
// No library can express a class, so each gets told what an `UploadedFile` is.
async function toJsonSchema(schema: any, file: any = FILE): Promise<any> {
  try {
    if (typeof schema?.toJsonSchema === "function") {
      const fallback = (one: any) => {
        if (one.proto === UploadedFile) return file;
        throw new Error(`No JSON Schema for "${one.code}"`);
      };
      return clean(schema.toJsonSchema({ fallback }));
    }
    const vendor = schema?.["~standard"]?.vendor;
    if (vendor === "zod") {
      const mod: any = await import("zod");
      const convert = mod.toJSONSchema ?? mod.z.toJSONSchema;
      let found = false;
      const override = ({ zodSchema, jsonSchema }: any) => {
        if (zodSchema._zod.bag?.Class !== UploadedFile) return;
        found = true;
        Object.assign(jsonSchema, file);
      };
      const result = convert(schema, { unrepresentable: "any", override });
      return clean(found ? result : convert(schema));
    }
    if (vendor === "valibot") {
      const mod: any = await import("@valibot/to-json-schema");
      const overrideSchema = ({ valibotSchema: one }: any) =>
        one.type === "instance" && one.class === UploadedFile
          ? file
          : undefined;
      return clean(mod.toJsonSchema(schema, { overrideSchema }));
    }
  } catch {
    // an unconvertible schema is left out of the spec
  }
  return undefined;
}

// A file alone is the whole body, and next to other fields it needs a form
const bodyType = (schema: any): string => {
  if (schema.format === "binary") return "application/octet-stream";
  const hasFile = JSON.stringify(schema).includes('"format":"binary"');
  return hasFile ? "multipart/form-data" : "application/json";
};

// Read once, on the first spec request, not at import time: the module loads
// with the framework whether or not openapi is enabled, and `fs` is imported
// only then, so a runtime without one (Workers) can still load the bundle.
let pkgProm: Promise<Record<string, any>> | undefined;
const getPkg = () =>
  (pkgProm ??= import("node:fs/promises")
    .then((fsp) => fsp.readFile("package.json", "utf-8"))
    .then((data) => JSON.parse(data))
    .catch(() => ({})));

const generateOpenApiPaths = async (
  handlers: Record<string, any[]>,
  specPath: string,
): Promise<Record<string, any>> => {
  const paths: Record<string, any> = {};

  for (const [method, routes] of Object.entries(handlers)) {
    // OpenAPI has no way to describe them
    if (method === "socket") continue;
    for (const route of routes) {
      const path = route.path;
      // Validation schemas live in the route options; `openapi` is spec metadata
      const meta = route.options ?? {};
      const config = getConfig(route.options?.openapi);

      // The spec doesn't document itself, and `openapi: false` opts a route out
      if (typeof path !== "string" || path === "*" || path === specPath) {
        continue;
      }
      if (route.options?.openapi === false) continue;

      // Normalize path (convert ":id" to "{id}" for OpenAPI)
      const normalizedPath = path
        .replace(/\(\w+\)/gi, "")
        .replace(/:([a-zA-Z0-9_]+)/g, "{$1}");

      if (!paths[normalizedPath]) {
        paths[normalizedPath] = {};
      }

      let requestBody: { content: Record<string, { schema: any }> } | undefined;
      if (meta?.body) {
        const schema = await toJsonSchema(meta.body);
        if (schema) {
          requestBody = { content: { [bodyType(schema)]: { schema } } };
        }
      }

      let responses:
        | {
            200: {
              description: string;
              content: { "application/json": { schema: any } };
            };
          }
        | undefined;
      if (meta?.response) {
        const schema = await toJsonSchema(meta.response, FILE_INFO);
        if (schema) {
          responses = {
            200: {
              description: "OK",
              content: { "application/json": { schema } },
            },
          };
        }
      }

      const parameters: any[] = [];

      // Extract the query parameters
      const matched = Array.from(path.matchAll(/:[\w()]+/gi));
      matched.forEach((match: RegExpMatchArray) => {
        const [name, type = "string"] = match[0]
          .slice(1)
          .replace(/\)/, "")
          .split("(");
        parameters.push({
          name,
          in: "path",
          required: true,
          schema: { type },
        });
      });

      // A `query` schema's properties become the query parameters
      if (meta?.query) {
        const schema = await toJsonSchema(meta.query);
        for (const [name, prop] of Object.entries(schema?.properties ?? {})) {
          parameters.push({
            name,
            in: "query",
            required: schema.required?.includes(name) ?? false,
            schema: prop,
          });
        }
      }

      // Everything reader-facing comes from the route's `openapi` metadata;
      // handler names and comments never leak into the spec. No default
      // summary: viewers already show the method + path for untitled routes
      paths[normalizedPath][method] = {
        tags: config.tags,
        summary: config.title,
        description: config.description,
        requestBody,
        parameters,
        responses,
      };
    }
  }

  return paths;
};

// The spec itself, as JSON. There's no built-in viewer: every docs UI is a
// static shell pointing at this route, so it stays a copy-paste in the docs.
export default async (ctx: Context): Promise<Record<string, any>> => {
  const pkg = await getPkg();
  // The root option wins; the app's own package.json fills the rest
  const { title, description, version } = ctx.options.openapi ?? {};
  const domain = pkg.homepage || ctx.url.origin;
  return {
    openapi: "3.0.0",
    info: {
      title: title || pkg.name || "API Documentation",
      version: version || pkg.version || "1.0.0",
      description: description ?? (pkg.description || ""),
    },
    servers: domain ? [{ url: domain }] : [],
    paths: await generateOpenApiPaths(
      ctx.app.handlers,
      ctx.options.openapi?.path ?? "",
    ),
  };
};
